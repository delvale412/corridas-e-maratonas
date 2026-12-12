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
from datetime import date, datetime, timedelta, timezone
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

BRASILIA = timezone(timedelta(hours=-3))  # o Brasil não tem mais horário de verão


def hoje_brasil():
    """Data de hoje em Brasília (o robô do GitHub roda em UTC)."""
    return datetime.now(BRASILIA).date()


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


def baixar(url, codificacao=None, max_bytes=3_000_000):
    if not permitido(url):
        raise PermissionError(f"robots.txt não permite: {url}")
    host = urllib.parse.urlsplit(url).netloc
    esperar(host)
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=40) as r:
        if not permitido(r.geturl()):  # redirecionou para um lugar proibido
            raise PermissionError(f"robots.txt não permite: {r.geturl()}")
        tipo = r.headers.get_content_type()
        if tipo not in ("text/html", "application/xhtml+xml", "text/plain", "text/csv"):
            raise ValueError(f"conteúdo {tipo} ignorado")
        bruto = r.read(max_bytes)
        cod = codificacao or r.headers.get_content_charset()
    if not cod:
        m = re.search(rb"<meta[^>]+charset=[\"']?([\w-]+)", bruto[:4000], re.I)
        cod = m.group(1).decode() if m else "utf-8"
    try:
        return bruto.decode(cod, "replace")
    except LookupError:
        return bruto.decode("utf-8", "replace")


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


CACHE_DETALHES = SAIDA.parent / "detalhes.json"
DIAS_VALIDADE = 10  # rebusca os detalhes de uma prova depois de tantos dias
RE_CAMPO = re.compile(
    r"<span class=\"tipo4\">\s*([^<:]{3,30}):\s*</span>\s*</td>\s*<td[^>]*>\s*<span class=\"tipo4\">(.*?)</span>",
    re.S,
)
RE_SITE = re.compile(r"function paraonde\(\)\s*\{\s*window\.open\('[^']*?siteevento\.asp\?c=([^']+)'")


def limpar(texto, limite=120):
    t = html.unescape(re.sub(r"<[^>]+>", " ", texto))
    t = re.sub(r"\s+", " ", t).strip()
    return t[:limite]


def analisar_detalhe(texto):
    """Só fatos curtos: local da largada, horário, organizador e o site do evento."""
    det = {}
    for rotulo, valor in RE_CAMPO.findall(texto):
        r = sem_acento(rotulo)
        v = limpar(valor)
        if not v:
            continue
        if r.startswith("largada"):
            det["largada"] = v
        elif r.startswith("organiza"):
            det["organizador"] = v
        elif r.startswith("horario"):
            det["horario"] = v
    m = RE_SITE.search(texto)
    if m:
        site = html.unescape(m.group(1)).strip()
        partes = urllib.parse.urlsplit(site)
        if partes.scheme in ("http", "https") and partes.netloc and "corridasbr" not in partes.netloc:
            det["site"] = site
    return det


def carregar_cache():
    try:
        return json.loads(CACHE_DETALHES.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def gravar_cache(cache):
    CACHE_DETALHES.write_text(json.dumps(cache, ensure_ascii=False, indent=0, sort_keys=True),
                              encoding="utf-8")


def completar_detalhes(provas, limite=None):
    """Abre a página de cada prova (só as novas ou antigas no cache), com intervalo."""
    cache = carregar_cache()
    hoje = hoje_brasil()
    ids = {p["id"] for p in provas}
    cache = {k: v for k, v in cache.items() if k in ids}  # esquece provas que saíram
    faltam = []
    for p in provas:
        c = cache.get(p["id"])
        if not c or (hoje - date.fromisoformat(c.get("visto", "2000-01-01"))).days >= DIAS_VALIDADE:
            faltam.append(p)
    if limite is not None:
        faltam = faltam[:limite]
    print(f"Detalhes: {len(faltam)} páginas para abrir (~{len(faltam) * INTERVALO / 60:.0f} min).")
    for i, p in enumerate(faltam, 1):
        try:
            det = analisar_detalhe(baixar(p["link"], "cp1252"))
        except Exception as e:
            print(f"  {p['id']}: falhou ({e})")
            continue
        det["visto"] = hoje.isoformat()
        cache[p["id"]] = det
        if i % 50 == 0:
            gravar_cache(cache)
            print(f"  {i}/{len(faltam)}")
    gravar_cache(cache)
    for p in provas:
        for campo in ("largada", "horario", "organizador", "site"):
            v = cache.get(p["id"], {}).get(campo)
            if v:
                p[campo] = v


# ---------- página de inscrição (site do organizador) ----------
CACHE_INSCRICOES = SAIDA.parent / "inscricoes.json"
DIAS_VALIDADE_INSCRICAO = 7  # valores mudam por lote
ITENS_KIT = [  # (rótulo mostrado, padrão procurado no texto, sem acento)
    ("Camiseta", r"camiset|camisa (?:oficial|da prova|tecnica)|regata"),
    ("Medalha", r"medalha"),
    ("Número de peito", r"numero de peito|numeral|numero do atleta"),
    ("Chip", r"\bchip\b|cronometragem eletronica"),
    ("Sacola/mochila", r"sacola|mochila|gym ?sac|ecobag"),
    ("Boné/viseira", r"\bbone\b|viseira"),
    ("Squeeze/garrafa", r"squeeze|garrafinha|garrafa (?:termica|oficial)"),
    ("Hidratação", r"hidratac|posto[s]? de agua|isotonico"),
    ("Frutas/lanche", r"fruta|lanche|cafe da manha|kit pos.prova"),
    ("Seguro", r"seguro atleta|seguro de vida|seguro pessoal|seguro contra acidente"),
]
RE_REAIS = re.compile(r"R\$\s?(\d{1,3}(?:\.\d{3})*(?:,\d{2})?|\d+(?:,\d{2})?)")
RE_CONTEXTO_PRECO = re.compile(r"inscri|lote|valor|taxa|categoria|ingresso|pacote|kit|investimento|r\$")
RE_CONTEXTO_RUIM = re.compile(r"premia|premio|bonus|recompensa|meta|arrecad|doac|multa|reembols|desconto de|acrescimo|adicional|frete")


def _texto_pagina(t):
    t = re.sub(r"<(script|style|noscript)\b.*?</\1>", " ", t, flags=re.S | re.I)
    t = re.sub(r"<br\s*/?>|</p>|</li>|</div>|</h\d>", "\n", t, flags=re.I)
    t = html.unescape(re.sub(r"<[^>]+>", " ", t))
    return re.sub(r"[ \t\r\f\v ]+", " ", t)


def _precos_jsonld(t):
    valores = []
    for bloco in re.findall(r"<script[^>]+application/ld\+json[^>]*>(.*?)</script>", t, re.S | re.I):
        try:
            dados = json.loads(bloco.strip())
        except ValueError:
            continue
        pilha = [dados]
        while pilha:
            d = pilha.pop()
            if isinstance(d, list):
                pilha.extend(d)
            elif isinstance(d, dict):
                for k in ("price", "lowPrice", "highPrice"):
                    try:
                        v = float(str(d.get(k, "")).replace(",", "."))
                        if 1 <= v <= 3000:
                            valores.append(v)
                    except ValueError:
                        pass
                pilha.extend(v for v in d.values() if isinstance(v, (dict, list)))
    return valores


def _precos_texto(texto):
    valores = []
    plano = sem_acento(texto)
    for m in RE_REAIS.finditer(texto):
        antes = plano[max(0, m.start() - 90):m.start()]
        depois = plano[m.end():m.end() + 40]
        if RE_CONTEXTO_RUIM.search(antes[-60:] + " " + depois):
            continue
        if not RE_CONTEXTO_PRECO.search(antes + depois):
            continue
        v = float(m.group(1).replace(".", "").replace(",", "."))
        if 5 <= v <= 3000:
            valores.append(v)
    return valores


def _foto_medalha(t, base):
    """Endereço de uma imagem que o próprio site apresenta como medalha (não é copiada).

    1) a imagem tem "medalha" no nome do arquivo, no alt ou no title;
    2) ou o texto logo antes dela (legenda/título) fala em medalha.
    """
    candidatas = []
    for m in re.finditer(r"<img\b[^>]*>", t, re.I):
        tag = m.group(0)
        attrs = dict((k.lower(), html.unescape(v)) for k, _, v in
                     re.findall(r"([\w-]+)\s*=\s*([\"'])(.*?)\2", tag, re.S))
        src = attrs.get("data-src") or attrs.get("src") or ""
        if not src or src.startswith("data:"):
            continue
        rotulo = sem_acento(" ".join([src.rsplit("/", 1)[-1], attrs.get("alt", ""), attrs.get("title", "")]))
        if re.search(r"logo|icon|sprite|patrocin|apoio|banner-site|percurso|mapa|trajeto|altimetria", rotulo):
            continue
        antes = sem_acento(_texto_pagina(t[max(0, m.start() - 600):m.start()])).strip()[-90:]
        if "medal" in rotulo:
            nota = 2
        elif "medalha" in antes and not re.search(r"patrocin|apoio|realizac|percurso|mapa", antes):
            nota = 1
        else:
            continue
        url = urllib.parse.urljoin(base, src)
        if url.startswith("https://") and not re.search(r"\.svg(\?|$)", url, re.I):
            candidatas.append((nota, -m.start(), url))
    return max(candidatas)[2] if candidatas else None


def _html_embutido(t):
    """Descrição do evento que algumas plataformas (ex.: Sympla) mandam dentro de um JSON."""
    extra, fechado = [], False
    m = re.search(r"<script[^>]+id=[\"']__NEXT_DATA__[\"'][^>]*>(.*?)</script>", t, re.S | re.I)
    if m:
        try:
            pilha = [json.loads(m.group(1))]
        except ValueError:
            pilha = []
        while pilha:
            d = pilha.pop()
            if isinstance(d, dict):
                for k, v in d.items():
                    if k in ("detail", "description", "descricao") and isinstance(v, str) and len(v) > 80:
                        extra.append(v)
                    elif k == "isClosed" and v is True and "name" in d:
                        fechado = True
                    elif isinstance(v, (dict, list)):
                        pilha.append(v)
            elif isinstance(d, list):
                pilha.extend(d)
    return "\n".join(extra), fechado


def analisar_inscricao(t, url):
    extra, fechado = _html_embutido(t)
    pagina = t + "\n" + extra
    texto = _texto_pagina(pagina)
    plano = sem_acento(texto)
    info = {}
    valores = _precos_jsonld(t) or _precos_texto(texto)
    if valores:
        info["preco_min"] = min(valores)
        info["preco_max"] = max(valores)
    esgotado_schema = re.search(r'availability\\?"\s*:\s*\\?"https?://schema\.org/(?:SoldOut|Discontinued)', t)
    if fechado or esgotado_schema or re.search(
            r"inscric\w* (?:estao |foram )?(?:encerrad|esgotad|finalizad)|evento esgotado|vagas esgotadas", plano):
        info["encerradas"] = True
    if not valores and re.search(r"inscric\w* (?:e |sao )?gratuit|evento gratuito|corrida gratuita|entrada gratuita|participacao gratuita", plano):
        info["gratuita"] = True
    kit = [rot for rot, pad in ITENS_KIT if re.search(pad, plano)]
    if kit:
        info["kit"] = kit
    foto = _foto_medalha(pagina, url)
    if foto:
        info["medalha_foto"] = foto
    return info


def completar_inscricoes(provas, limite=None):
    try:
        cache = json.loads(CACHE_INSCRICOES.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        cache = {}
    hoje = hoje_brasil()
    ids = {p["id"] for p in provas}
    cache = {k: v for k, v in cache.items() if k in ids}
    faltam = [p for p in provas if p.get("site") and (
        p["id"] not in cache or cache[p["id"]].get("site") != p["site"] or
        (hoje - date.fromisoformat(cache[p["id"]].get("visto", "2000-01-01"))).days >= DIAS_VALIDADE_INSCRICAO)]
    if limite is not None:
        faltam = faltam[:limite]
    print(f"Inscrições: {len(faltam)} páginas de organizadores para abrir.")
    bloqueados = 0
    for i, p in enumerate(faltam, 1):
        info = {"site": p["site"], "visto": hoje.isoformat()}
        try:
            info.update(analisar_inscricao(baixar(p["site"]), p["site"]))
        except PermissionError:
            bloqueados += 1
            info["bloqueado"] = True
        except Exception as e:
            info["erro"] = str(e)[:80]
        cache[p["id"]] = info
        if i % 50 == 0:
            CACHE_INSCRICOES.write_text(json.dumps(cache, ensure_ascii=False, indent=0, sort_keys=True), encoding="utf-8")
            print(f"  {i}/{len(faltam)}")
    CACHE_INSCRICOES.write_text(json.dumps(cache, ensure_ascii=False, indent=0, sort_keys=True), encoding="utf-8")
    if bloqueados:
        print(f"  {bloqueados} páginas não abertas porque o robots.txt do site não permite.")
    for p in provas:
        c = cache.get(p["id"], {})
        if c.get("site") != p.get("site"):
            continue
        for campo in ("preco_min", "preco_max", "gratuita", "encerradas", "kit", "medalha_foto"):
            if campo in c:
                p[campo] = c[campo]


def main():
    args = sys.argv[1:]
    sem_detalhes = "--sem-detalhes" in args
    limite = limite_insc = None
    for a in args:
        if a.startswith("--max-detalhes="):
            limite = int(a.split("=", 1)[1])
        if a.startswith("--max-inscricoes="):
            limite_insc = int(a.split("=", 1)[1])
    ufs = [a.upper() for a in args if not a.startswith("--")] or UFS
    hoje = hoje_brasil()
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
    if not sem_detalhes:
        completar_detalhes(todas, limite)
        if "--sem-inscricoes" not in args:
            completar_inscricoes(todas, limite_insc)

    # Tira do banco o que não serve mais: prova que já aconteceu e prova com
    # inscrições encerradas/esgotadas (se reabrir, volta na próxima conferência).
    antes = len(todas)
    passadas = [p for p in todas if p["data"] < hoje.isoformat()]
    encerradas = [p for p in todas if p["data"] >= hoje.isoformat() and p.get("encerradas")]
    todas = [p for p in todas if p["data"] >= hoje.isoformat() and not p.get("encerradas")]
    print(f"Retiradas: {len(passadas)} já aconteceram, {len(encerradas)} com inscrições encerradas.")

    # Trava de segurança: se o site mudou e a coleta veio muito menor, não publica.
    try:
        anterior = json.loads(SAIDA.read_text(encoding="utf-8")).get("total", 0)
    except (OSError, ValueError):
        anterior = 0
    if len(ufs) == len(UFS) and anterior and antes < anterior * 0.5:
        sys.exit(f"Coleta suspeita: {antes} provas contra {anterior} da última vez. Nada foi publicado.")

    saida = {
        "coletado_em": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "fonte": {"nome": "CorridasBR", "url": BASE + "/"},
        "total": len(todas),
        "retiradas": {"ja_aconteceram": len(passadas), "inscricoes_encerradas": len(encerradas)},
        "cobertura": {
            "com_link_inscricao": sum(1 for p in todas if p.get("site")),
            "com_valor": sum(1 for p in todas if p.get("preco_min") is not None or p.get("gratuita")),
            "com_kit": sum(1 for p in todas if p.get("kit")),
            "com_foto_medalha": sum(1 for p in todas if p.get("medalha_foto")),
        },
        "estados_com_erro": erros,
        "provas": todas,
    }
    SAIDA.parent.mkdir(exist_ok=True)
    SAIDA.write_text(json.dumps(saida, ensure_ascii=False, indent=1), encoding="utf-8")
    sem_coord = sum(1 for p in todas if p["lat"] is None)
    print(f"Gravado {SAIDA.name}: {len(todas)} provas ({sem_coord} sem coordenadas).")


if __name__ == "__main__":
    main()
