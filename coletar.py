#!/usr/bin/env python3
"""Coleta o calendário público de corridas de rua e grava dados/corridas.json.

Só biblioteca padrão. Guarda apenas fatos (nome, data, cidade/UF, distâncias e
o link da página da prova). Respeita o robots.txt e espera entre os acessos.

Uso:  python coletar.py            (coleta todos os estados)
      python coletar.py SP RJ      (só alguns estados, para teste)
"""
import csv
import html
import io
import json
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
import urllib.robotparser
from datetime import date, datetime, timezone
from pathlib import Path

BASE = "https://www.corridasbr.com.br"
USER_AGENT = "corridas-e-maratonas-coletor/1.0 (calendario pessoal; fatos publicos)"
INTERVALO = 3.0  # segundos entre acessos ao mesmo site
COORDS_URL = (
    "https://raw.githubusercontent.com/kelvins/municipios-brasileiros/main/csv/municipios.csv"
)
ESTADOS_URL = (
    "https://raw.githubusercontent.com/kelvins/municipios-brasileiros/main/csv/estados.csv"
)
UFS = ["AC", "AL", "AM", "AP", "BA", "CE", "DF", "ES", "GO", "MA", "MG", "MS", "MT",
       "PA", "PB", "PE", "PI", "PR", "RJ", "RN", "RO", "RR", "RS", "SC", "SE", "SP", "TO"]
SAIDA = Path(__file__).resolve().parent / "dados" / "corridas.json"

_ultimo_acesso = {}
_robots = {}


def esperar(host):
    agora = time.monotonic()
    falta = INTERVALO - (agora - _ultimo_acesso.get(host, -1e9))
    if falta > 0:
        time.sleep(falta)
    _ultimo_acesso[host] = time.monotonic()


def permitido(url):
    """Consulta o robots.txt do site (uma vez por site)."""
    partes = urllib.parse.urlsplit(url)
    raiz = f"{partes.scheme}://{partes.netloc}"
    if raiz not in _robots:
        rp = urllib.robotparser.RobotFileParser()
        try:
            esperar(partes.netloc)
            req = urllib.request.Request(raiz + "/robots.txt", headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=30) as r:
                rp.parse(r.read().decode("utf-8", "replace").splitlines())
        except urllib.error.HTTPError as e:
            if e.code in (404, 410):  # sem robots.txt = sem restrições (padrão do protocolo)
                rp.parse([])
            else:
                print(f"  aviso: robots.txt de {raiz} deu erro {e.code}; não vou coletar", file=sys.stderr)
                rp.parse(["User-agent: *", "Disallow: /"])
        except Exception as e:  # sem robots.txt legível: assume o mais cauteloso
            print(f"  aviso: não consegui ler {raiz}/robots.txt ({e}); não vou coletar", file=sys.stderr)
            rp.parse(["User-agent: *", "Disallow: /"])
        _robots[raiz] = rp
    return _robots[raiz].can_fetch(USER_AGENT, url)


def baixar(url, codificacao="utf-8"):
    if not permitido(url):
        raise PermissionError(f"robots.txt não permite: {url}")
    host = urllib.parse.urlsplit(url).netloc
    esperar(host)
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read().decode(codificacao, "replace")


def sem_acento(s):
    s = s.replace("\u00b4", "'").replace("`", "'").replace("\u2019", "'")
    s = unicodedata.normalize("NFKD", s)
    return "".join(c for c in s if not unicodedata.combining(c)).lower().strip()


def carregar_coordenadas():
    """Tabela (cidade sem acento, UF) -> (lat, lon). Dados públicos do IBGE via repositório MIT."""
    estados = {}
    txt = baixar(ESTADOS_URL).lstrip("﻿")
    for l in csv.DictReader(io.StringIO(txt)):
        estados[l["codigo_uf"]] = l["uf"]
    tabela = {}
    txt = baixar(COORDS_URL).lstrip("﻿")
    for l in csv.DictReader(io.StringIO(txt)):
        uf = estados.get(l["codigo_uf"])
        tabela[(sem_acento(l["nome"]), uf)] = (round(float(l["latitude"]), 4), round(float(l["longitude"]), 4))
    return tabela


MESES = ["janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho", "agosto",
         "setembro", "outubro", "novembro", "dezembro"]

RE_LINHA = re.compile(
    r"<td width=\"40\">(\d{2})\.(\d{2})</span></td>\s*"
    r"<td width=\"160\">(?:<a [^>]*>)?(.*?)(?:</a>)?</td>\s*"
    r"<td width=\"340\"><a href='mostracorrida\.asp\?escolha=(\d+)[^']*'[^>]*>(.*?)</a></td>\s*"
    r"<td width=\"120\">(.*?)</td>",
    re.S,
)


def faixas(km):
    f = []
    if any(3 <= x <= 6.5 for x in km):
        f.append("5K")
    if any(8 <= x <= 12 for x in km):
        f.append("10K")
    if any(20 <= x <= 22 for x in km):
        f.append("21K")
    if any(41 <= x <= 43 for x in km):
        f.append("42K")
    return f or ["outras"]


def analisar_distancias(texto):
    texto = html.unescape(re.sub(r"<[^>]+>", " ", texto)).strip()
    nums = []
    for n in re.findall(r"\d+(?:[.,]\d+)?", texto):
        v = float(n.replace(",", "."))
        if 0 < v < 400:
            nums.append(v)
    nums = sorted(set(nums), reverse=True)
    return texto, nums


def analisar_pagina(texto, uf, hoje):
    texto = re.sub(r"\s+", " ", texto)
    provas, ano, mes_ant = [], hoje.year, None
    for m in RE_LINHA.finditer(texto):
        dia, mes = int(m.group(1)), int(m.group(2))
        if mes_ant is None and mes < hoje.month:
            ano += 1  # a lista começa no mês atual; mês anterior ao de hoje = ano seguinte
        elif mes_ant is not None and mes < mes_ant:
            ano += 1
        mes_ant = mes
        try:
            data = date(ano, mes, dia)
        except ValueError:
            continue
        cidade = html.unescape(re.sub(r"<[^>]+>", "", m.group(3))).strip()
        nome = html.unescape(re.sub(r"<[^>]+>", "", m.group(5))).strip()
        dist_txt, km = analisar_distancias(m.group(6))
        provas.append({
            "id": f"{uf.lower()}-{m.group(4)}",
            "nome": nome,
            "data": data.isoformat(),
            "cidade": cidade,
            "uf": uf,
            "distancias": dist_txt,
            "km": km,
            "faixas": faixas(km),
            "link": f"{BASE}/{uf}/mostracorrida.asp?escolha={m.group(4)}",
        })
    return provas


def main():
    ufs = [u.upper() for u in sys.argv[1:]] or UFS
    hoje = date.today()
    print("Baixando coordenadas dos municípios...")
    coords = carregar_coordenadas()
    todas, erros, vistos = [], [], set()
    for uf in ufs:
        url = f"{BASE}/{uf.lower()}/Calendario.asp"
        try:
            texto = baixar(url, "cp1252")
        except Exception as e:
            print(f"{uf}: falhou ({e})")
            erros.append(f"{uf}: {e}")
            continue
        provas = analisar_pagina(texto, uf, hoje)
        print(f"{uf}: {len(provas)} provas")
        for p in provas:
            if p["id"] in vistos:
                continue
            vistos.add(p["id"])
            c = coords.get((sem_acento(p["cidade"]), uf))
            p["lat"], p["lon"] = c if c else (None, None)
            todas.append(p)
    if not todas:
        sys.exit("Nada coletado; mantendo o arquivo anterior.")
    todas.sort(key=lambda p: (p["data"], p["uf"], p["cidade"], p["nome"]))
    saida = {
        "coletado_em": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "fonte": {"nome": "CorridasBR", "url": BASE + "/"},
        "total": len(todas),
        "estados_com_erro": erros,
        "provas": todas,
    }
    SAIDA.parent.mkdir(exist_ok=True)
    SAIDA.write_text(json.dumps(saida, ensure_ascii=False, indent=1), encoding="utf-8")
    sem_coord = sum(1 for p in todas if p["lat"] is None)
    print(f"Gravado {SAIDA.name}: {len(todas)} provas ({sem_coord} sem coordenadas).")


if __name__ == "__main__":
    main()
