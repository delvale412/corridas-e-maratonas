#!/usr/bin/env python3
"""Escolhe as medalhas que ficam penduradas no topo da página e grava dados/vitrine.json.

Servem as fotos de medalha com fundo transparente ou branco em que a fita sai pelo
alto da imagem: assim a medalha parece pendurada de verdade. Só guarda o endereço da
foto e onde a medalha está dentro dela. Roda depois do crawler.py:

    python vitrine.py
"""
import json
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor

from PIL import ImageChops

import coletar as c
import crawler

SAIDA = c.SAIDA.parent / "vitrine.json"
MAXIMO = 12     # medalhas na vitrine
MINUTOS = 8     # tempo máximo procurando


def pendurada(im):
    """[esquerda, alto, direita, baixo, largura/altura, fundo branco (0 ou 1)] da medalha
    na foto, ou None se ela não parece pendurada pela fita."""
    im.thumbnail((400, 400))
    w, h = im.size
    if min(w, h) < 110:
        return None
    mascara = im.getchannel("A").point(lambda v: 255 if v > 60 else 0)
    branco = mascara.histogram()[255] > 0.98 * w * h
    if branco:  # sem transparência: vale o que não é branco
        r, g, b, _ = im.split()
        mascara = ImageChops.darker(ImageChops.darker(r, g), b).point(lambda v: 255 if v < 238 else 0)
    caixa = mascara.getbbox()
    if not caixa:
        return None
    x0, y0, x1, y1 = caixa

    def ocupa(area):
        return mascara.crop(area).histogram()[255] / ((area[2] - area[0]) * (area[3] - area[1]))
    if y0 > 0.02 * h or y1 - y0 < 0.6 * h or not 0.3 < (x1 - x0) / (y1 - y0) < 1.05 or ocupa((0, 0, w, h)) > 0.8:
        return None
    alto = mascara.crop((0, y0, w, y0 + max(2, h // 60))).getbbox()  # a fita, na borda de cima
    largura, meio = (alto[2] - alto[0]) / (x1 - x0), ((alto[0] + alto[2]) / 2 - x0) / (x1 - x0)
    if not 0.08 < largura < 0.88 or not 0.25 < meio < 0.75:
        return None
    # cortada na lateral ou embaixo não serve
    if max(ocupa((0, 0, 2, h)), ocupa((w - 2, 0, w, h)), ocupa((0, h - 2, w, h))) > 0.12:
        return None
    return [round(x0 / w, 4), round(y0 / h, 4), round(x1 / w, 4), round(y1 / h, 4), round(w / h, 4), int(branco)]


def raiz(nome):
    """Etapas do mesmo circuito contam como uma prova só."""
    return " ".join(re.sub(r"\d+\S*|edicao|etapa", " ", c.sem_acento(nome)).split()[:3])


def main():
    hoje = c.hoje_brasil().isoformat()
    provas = json.loads(c.SAIDA.read_text(encoding="utf-8"))["provas"]
    try:
        anterior = json.loads(SAIDA.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        anterior = {}
    vistas = anterior.get("vistas", {})
    try:
        notas = json.loads(c.CACHE_CRAWLER.read_text(encoding="utf-8"))["imagens"]
    except (OSError, ValueError, KeyError):
        notas = {}
    candidatas = []
    for p in provas:
        url = p.get("medalha_foto")
        if (not url or not url.startswith("https://") or p["data"] <= hoje or p.get("medalha_recorte")
                or p.get("cancelada") or p.get("encerradas") or p.get("realizada")):
            continue
        k = c.chave_imagem(url)
        if notas.get(k, [1])[0] >= crawler.NOTA_MINIMA:
            candidatas.append((k, url, p))

    fim = time.monotonic() + MINUTOS * 60

    def olhar(item):
        k, url = item
        if time.monotonic() > fim:
            return
        try:
            im = crawler.ler_imagem(url)
            vistas[k] = im and pendurada(im)
        except crawler.Falha:
            pass  # tenta de novo amanhã
    novas = {k: url for k, url, _ in candidatas if k not in vistas}
    with ThreadPoolExecutor(12) as ex:  # sites diferentes ao mesmo tempo; no mesmo site, um a cada 3 s
        list(ex.map(olhar, novas.items()))

    # evento de dois dias com a mesma foto: fica na prova de maior distância (medalha de 42K)
    maior = {}
    for k, _, p in candidatas:
        if k not in maior or max(p.get("km") or [0]) > max(maior[k].get("km") or [0]):
            maior[k] = p
    circuitos, escolhidas = set(), []
    for k, url, p in candidatas:
        if maior[k] is p and vistas.get(k) and raiz(p["nome"]) not in circuitos and len(escolhidas) < MAXIMO:
            circuitos.add(raiz(p["nome"]))
            escolhidas.append({"id": p["id"], "foto": url, "caixa": vistas[k]})
    # medalha que já estava na vitrine continua, mesmo se a foto dela sumiu da lista por uns dias
    futuras = {p["id"]: p for p in provas if p["data"] > hoje and not p.get("cancelada") and not p.get("encerradas")}
    for m in anterior.get("medalhas", []):
        p = futuras.get(m["id"])
        if (p and p.get("medalha_foto", m["foto"]) == m["foto"] and len(escolhidas) < MAXIMO
                and raiz(p["nome"]) not in circuitos and all(m["foto"] != e["foto"] for e in escolhidas)):
            circuitos.add(raiz(p["nome"]))
            escolhidas.append(m)
    escolhidas.sort(key=lambda m: futuras[m["id"]]["data"])
    usadas = {k: vistas[k] for k, _, _ in candidatas if k in vistas}
    SAIDA.write_text(json.dumps({"medalhas": escolhidas, "vistas": usadas}, ensure_ascii=False, indent=0), encoding="utf-8")
    print(f"Vitrine: {len(escolhidas)} medalhas ({len(novas)} fotos novas olhadas).")


if __name__ == "__main__":
    sys.exit(main())
