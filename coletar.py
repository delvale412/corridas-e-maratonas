#!/usr/bin/env python3
"""Coleta o calendário público de corridas de rua e grava dados/corridas.json.

Só biblioteca padrão. Guarda apenas fatos (nome, data, cidade/UF, distâncias e
o link da página da prova). Respeita o robots.txt e espera entre os acessos.

Uso:  python coletar.py            (coleta todos os estados)
      python coletar.py SP RJ      (só alguns estados, para teste)
"""
import csv
import hashlib
import html
import http.client
import io
import json
import os
import re
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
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
CACHE_CRAWLER = SAIDA.parent / "crawler.json"  # o que o crawler.py achou
DIAS_REALIZADAS = 60  # provas já realizadas ficam na lista (com aviso) por este tempo

BRASILIA = timezone(timedelta(hours=-3))  # o Brasil não tem mais horário de verão


def hoje_brasil():
    """Data de hoje em Brasília (o robô do GitHub roda em UTC)."""
    return datetime.now(BRASILIA).date()


_ultimo_acesso = {}
_robots = {}
_trava = threading.Lock()
_travas_robots = {}


def esperar(host):
    """Garante INTERVALO segundos entre o início de dois acessos ao mesmo site,
    mesmo com vários sites sendo lidos ao mesmo tempo."""
    with _trava:
        agora = time.monotonic()
        inicio = max(agora, _ultimo_acesso.get(host, -1e9) + INTERVALO)
        _ultimo_acesso[host] = inicio
    if inicio > agora:
        time.sleep(inicio - agora)


SEM_RESPOSTA = set()  # sites que não responderam nesta rodada (não é o mesmo que proibir)


def permitido(url):
    """Consulta o robots.txt do site (uma vez por site)."""
    partes = urllib.parse.urlsplit(url)
    raiz = f"{partes.scheme}://{partes.netloc}"
    with _trava:
        trava = _travas_robots.setdefault(raiz, threading.Lock())
    with trava:
        return _robots_de(raiz, partes).can_fetch(USER_AGENT, url)


def _robots_de(raiz, partes):
    if raiz not in _robots:
        rp = urllib.robotparser.RobotFileParser()
        try:
            req = urllib.request.Request(raiz + "/robots.txt", headers={"User-Agent": USER_AGENT})
            for tentativa in (1, 2):
                esperar(partes.netloc)
                try:
                    with urllib.request.urlopen(req, timeout=30) as r:
                        rp.parse(r.read().decode("utf-8", "replace").splitlines())
                    break
                except urllib.error.HTTPError:
                    raise
                except Exception:  # a conexão caiu: mais uma chance
                    if tentativa == 2:
                        raise
                    time.sleep(5)
        except urllib.error.HTTPError as e:
            # Amazon S3 e parecidos respondem 403 "AccessDenied" em XML quando o arquivo não existe
            deposito = e.code == 403 and b"<Code>AccessDenied</Code>" in e.read(2000)
            if e.code in (400, 404, 410) or deposito:  # sem robots.txt = sem restrições (padrão do protocolo, RFC 9309)
                rp.parse([])
            else:
                print(f"  aviso: robots.txt de {raiz} deu erro {e.code}; não vou coletar", file=sys.stderr)
                rp.parse(["User-agent: *", "Disallow: /"])
        except Exception as e:  # sem robots.txt legível: assume o mais cauteloso
            print(f"  aviso: não consegui ler {raiz}/robots.txt ({e}); não vou coletar", file=sys.stderr)
            SEM_RESPOSTA.add(raiz)
            rp.parse(["User-agent: *", "Disallow: /"])
        _robots[raiz] = rp
    return _robots[raiz]


URL_FINAL = {}  # endereço pedido -> endereço depois dos redirecionamentos


def baixar(url, codificacao=None, max_bytes=3_000_000):
    """Texto da página. Se a conexão cair no meio, tenta mais uma vez."""
    try:
        return _baixar(url, codificacao, max_bytes)
    except (ConnectionError, http.client.IncompleteRead):
        pass
    except urllib.error.URLError as e:
        if isinstance(e, urllib.error.HTTPError) or not isinstance(e.reason, ConnectionError):
            raise
    time.sleep(4)
    return _baixar(url, codificacao, max_bytes)


def _baixar(url, codificacao, max_bytes):
    if not permitido(url):
        raise PermissionError(f"robots.txt não permite: {url}")
    host = urllib.parse.urlsplit(url).netloc
    esperar(host)
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=40) as r:
        if not permitido(r.geturl()):  # redirecionou para um lugar proibido
            raise PermissionError(f"robots.txt não permite: {r.geturl()}")
        URL_FINAL[url] = r.geturl()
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


NOMES_CIDADES = {}  # (cidade sem acento, UF) -> nome escrito certo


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
        NOMES_CIDADES[(sem_acento(l["nome"]), uf)] = l["nome"]
        tabela[(sem_acento(l["nome"]), uf)] = (round(float(l["latitude"]), 4), round(float(l["longitude"]), 4))
    return tabela


CIDADES = Path(__file__).resolve().parent / "dados" / "cidades.json"


def gravar_cidades(tabela):
    """Lista de cidades para o campo de busca da página: [nome, UF, lat, lon]."""
    linhas = sorted([NOMES_CIDADES[c], c[1], round(lat, 2), round(lon, 2)] for c, (lat, lon) in tabela.items())
    if len(linhas) > 5000:  # tabela incompleta não substitui a boa
        CIDADES.parent.mkdir(exist_ok=True)
        CIDADES.write_text(json.dumps(linhas, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


MESES = ["janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho", "agosto",
         "setembro", "outubro", "novembro", "dezembro"]

RE_DIA = re.compile(r'<h2 class="data-corridas">\s*(\d{2})/(\d{2})/(\d{4})\s*</h2>')
RE_PROVA = re.compile(
    r'<div class="corrida-cidade">(.*?)</div>.*?'
    r'<a\s+href="corrida\.php\?codigo=(\d+)[^"]*"[^>]*>(.*?)</a>.*?'
    r'<div class="corrida-distancia">(.*?)</div>',
    re.S,
)
MAX_GRUPOS = 25  # páginas por estado (os estados grandes vêm divididos)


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


def analisar_pagina(texto, uf):
    """Provas de uma página do calendário: cada dia tem a data completa e a lista de provas."""
    texto = re.sub(r"<!--.*?-->", "", texto, flags=re.S)
    dias = list(RE_DIA.finditer(texto))
    provas = []
    for i, m in enumerate(dias):
        try:
            data = date(int(m.group(3)), int(m.group(2)), int(m.group(1)))
        except ValueError:
            continue
        trecho = texto[m.end():dias[i + 1].start() if i + 1 < len(dias) else len(texto)]
        for cidade, codigo, nome, distancia in RE_PROVA.findall(trecho):
            dist_txt, km = analisar_distancias(re.sub(r"\s+", " ", distancia))
            provas.append({
                "id": f"{uf.lower()}-{codigo}",
                "nome": limpar(nome, 200),
                "data": data.isoformat(),
                "cidade": limpar(cidade),
                "uf": uf,
                "distancias": dist_txt,
                "km": km,
                "faixas": faixas(km),
                "link": f"{BASE}/desktop/corrida.php?codigo={codigo}",
            })
    return provas


def ler_estado(uf):
    """Lê o calendário de um estado, seguindo o "Próximas corridas" até a última página."""
    provas, grupo = [], 1
    while grupo <= MAX_GRUPOS:
        url = f"{BASE}/desktop/porestado.php?uf={uf}" + (f"&grupo={grupo}" if grupo > 1 else "")
        texto = baixar(url)
        provas += analisar_pagina(texto, uf)
        grupo += 1
        if not re.search(rf"porestado\.php\?uf={uf}&(?:amp;)?grupo={grupo}\b", texto):
            break
    return provas


# O mesmo calendário em outro endereço, com os mesmos códigos de prova. Só é lido quando o
# CorridasBR está fora do ar.
RESERVA = "https://corridasbrasil.com.br/calendario/?c="
RE_LINHA_RESERVA = re.compile(
    r'<span class="tabela">(\d\d)/(\d\d)/(\d\d)</span></td>.*?<span class="tabela">(.*?)</span></td>.*?'
    r'mostra-prova/\?c=(\d+)[^>]*>(.*?)</a></td>.*?<span class="tabela">(.*?)</span>', re.S)


def ler_estado_reserva(uf):
    provas = []
    for dia, mes, ano, cidade, codigo, nome, distancia in RE_LINHA_RESERVA.findall(baixar(RESERVA + uf)):
        dist_txt, km = analisar_distancias(re.sub(r"\s+", " ", distancia))
        provas.append({"id": f"{uf.lower()}-{codigo}", "nome": limpar(nome, 200), "data": f"20{ano}-{mes}-{dia}",
                       "cidade": limpar(cidade), "uf": uf, "distancias": dist_txt, "km": km, "faixas": faixas(km),
                       "link": f"{BASE}/desktop/corrida.php?codigo={codigo}"})
    return provas


CACHE_DETALHES = SAIDA.parent / "detalhes.json"
DIAS_VALIDADE = 10  # rebusca os detalhes de uma prova depois de tantos dias
RE_CAMPO = re.compile(r'<div class="detalhe-corrida[^"]*">.*?<strong>\s*([^<:]{3,30}):\s*</strong>(.*?)</(?:div|span)>', re.S)
RE_SITE = re.compile(r'<a\s+href="([^"]+)"[^>]*class="botao-corrida"', re.S)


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
        if p.get("origem"):
            continue  # descoberta no site do organizador: não tem página no CorridasBR
        if not c or (hoje - date.fromisoformat(c.get("visto", "2000-01-01"))).days >= DIAS_VALIDADE:
            faltam.append(p)
    if limite is not None:
        faltam = faltam[:limite]
    print(f"Detalhes: {len(faltam)} páginas para abrir (~{len(faltam) * INTERVALO / 60:.0f} min).", flush=True)

    def um(p):
        return p, analisar_detalhe(baixar(p["link"]))
    # duas conexões ao mesmo site, mas sempre com INTERVALO segundos entre um pedido e outro
    with ThreadPoolExecutor(max_workers=2) as ex:
        futuros = [ex.submit(um, p) for p in faltam]
        for i, f in enumerate(as_completed(futuros), 1):
            try:
                p, det = f.result()
            except Exception as e:
                print(f"  detalhe falhou ({e})")
                continue
            det["visto"] = hoje.isoformat()
            cache[p["id"]] = det
            if i % 50 == 0:
                gravar_cache(cache)
                print(f"  detalhes {i}/{len(faltam)}", flush=True)
    gravar_cache(cache)
    for p in provas:
        for campo in ("largada", "horario", "organizador", "site"):
            v = cache.get(p["id"], {}).get(campo)
            if v:
                p[campo] = v


# ---------- página de inscrição (site do organizador) ----------
CACHE_INSCRICOES = SAIDA.parent / "inscricoes.json"
DIAS_VALIDADE_INSCRICAO = 7  # valores mudam por lote
VERSAO_INSCRICAO = 8  # aumente quando o leitor mudar, para reler todas as páginas
ITENS_KIT = [  # (rótulo mostrado, padrão procurado no texto, sem acento)
    ("Camiseta", r"camiset|camisa (?:oficial|da prova|tecnica)|regata"),
    ("Medalha", r"medalha"),
    ("Número de peito", r"numero de peito|numeral|numero do atleta"),
    ("Chip", r"\bchip\b|cronometragem eletronica"),
    ("Sacola/mochila", r"sacola|mochila|gym ?sac|ecobag"),
    ("Boné/viseira", r"\bbone\b|viseira"),
    ("Squeeze/garrafa", r"squeeze|garrafinha|garrafa (?:termica|oficial|personalizada|exclusiva|de agua|da prova)|coqueteleira"),
    ("Toalha", r"\btoalha"),
    ("Copo", r"\bcopo (?:termico|oficial|personalizado|exclusivo|da prova)|\bcaneca"),
    ("Meias", r"\bpar de meias|\bmeias? (?:esportiva|personalizada|exclusiva|oficial)s?\b"),
    ("Hidratação", r"hidratac|posto[s]? de agua|isotonico"),
    ("Frutas/lanche", r"fruta|lanche|cafe da manha|kit pos.prova"),
    ("Seguro", r"seguro atleta|seguro de vida|seguro pessoal|seguro contra acidente"),
]
RE_REAIS = re.compile(r"R\$\s?(\d{1,3}(?:\.\d{3})+(?:,\d{2})?|\d+(?:[.,]\d{2}(?!\d))?)")
RE_CONTEXTO_PRECO = re.compile(r"inscri|lote|valor|taxa|categoria|ingresso|pacote|kit|investimento|r\$")
RE_CONTEXTO_RUIM = re.compile(r"premia|premio|bonus|recompensa|meta|arrecad|doac|multa|reembols|desconto de|acrescimo|adicional|frete")
# antes do valor: prêmio por colocação, seguro ou taxa mínima, e não preço de inscrição
RE_NAO_PRECO = re.compile(r"\blugar\b|colocad|colocac|maior(?:es)? (?:equipe|grupo)|despesas|indeniz|cobertura|apolice|"
                          r"inferior a|totalizando|\btotal:? ?$|distribui\w*|\b\d{1,2}[oa°º]\W{0,3}$|\+ ?$|taxa (?:adm\w*|de servico|de conveniencia|do site|extra|operacional|bancaria):? ?(?:de )?$")


def _texto_pagina(t):
    t = re.sub(r"<(script|style|noscript)\b.*?</\1>", " ", t, flags=re.S | re.I)
    t = re.sub(r"<br\s*/?>|</p>|</li>|</div>|</h\d>", "\n", t, flags=re.I)
    t = html.unescape(re.sub(r"<[^>]+>", " ", t))
    return re.sub(r"[ \t\r\f\v ]+", " ", t)


def valor_reais(s):
    """"1.234,50", "69,90" ou "69.90" -> número."""
    if not re.search(r"\.\d{2}$", s):
        s = s.replace(".", "").replace(",", ".")
    return float(s)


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


def _lotes_texto(texto):
    """[(rótulo, valor)] dos preços citados no texto; o rótulo é o que vem antes na mesma linha."""
    lotes = []
    for m in RE_REAIS.finditer(texto):
        antes = sem_acento(texto[max(0, m.start() - 90):m.start()])
        depois = sem_acento(texto[m.end():m.end() + 40])
        if RE_CONTEXTO_RUIM.search(antes[-60:] + " " + depois):
            continue
        if RE_NAO_PRECO.search(re.sub(r"\s+", " ", antes[-60:])) or re.match(r"\s*(?:\(|de )?\s*taxa|\s*comprar|\s*\+ ?(?:trofeu|medalha)|\s*em dinheiro|\s*(?:para|ao) (?:o |a )?\d{1,2}[oa](?! lote)", depois):
            continue
        if not RE_CONTEXTO_PRECO.search(antes + depois):
            continue
        v = valor_reais(m.group(1))
        if not 5 <= v <= 3000:
            continue
        linha = texto[max(0, m.start() - 80):m.start()].split("\n")[-1]
        rotulo = re.sub(r"\s+", " ", re.split(r"[|•·]", linha)[-1]).strip(" :-–—=(")
        lotes.append((rotulo[-60:] if 2 <= len(rotulo) else "", v))
    return lotes


def _precos_texto(texto):
    return [v for _, v in _lotes_texto(texto)]


def _local(t):
    """Endereço e coordenadas do local da prova (Sympla e dados estruturados schema.org)."""
    m = re.search(r'"eventsAddress"\s*:\s*(\{.*?"geolocation"\s*:\s*\{[^}]*\}[^}]*\})', t)
    if m:
        try:
            a = json.loads(m.group(1))
            partes = [a.get("name"), " ".join(x for x in (a.get("address"), a.get("addressNum")) if x),
                      a.get("neighborhood"), " - ".join(x for x in (a.get("city"), a.get("state")) if x)]
            info = {"endereco": ", ".join(x.strip() for x in partes if x and x.strip())}
            g = a.get("geolocation") or {}
            if g.get("latitude") and g.get("longitude"):
                info["local_lat"], info["local_lon"] = round(float(g["latitude"]), 5), round(float(g["longitude"]), 5)
            return info
        except (ValueError, TypeError):
            pass
    for bloco in re.findall(r"<script[^>]+application/ld\+json[^>]*>(.*?)</script>", t, re.S | re.I):
        try:
            d = json.loads(bloco.strip())
        except ValueError:
            continue
        for item in d if isinstance(d, list) else [d]:
            loc = item.get("location") if isinstance(item, dict) else None
            if isinstance(loc, list):
                loc = loc[0] if loc else None
            if not isinstance(loc, dict):
                continue
            end = loc.get("address")
            if isinstance(end, dict):
                end = end.get("name") or ", ".join(str(end.get(k)) for k in (
                    "streetAddress", "addressLocality", "addressRegion") if end.get(k))
            nome_l, end_s = (loc.get("name") or "").strip(), (end if isinstance(end, str) else "").strip()
            if nome_l and end_s and (nome_l in end_s or end_s in nome_l):
                texto_end = max(nome_l, end_s, key=len)
            else:
                texto_end = ", ".join(x for x in (nome_l, end_s) if x)
            if texto_end and len(texto_end) > 8:
                info = {"endereco": html.unescape(texto_end)[:160]}
                geo = loc.get("geo") or {}
                try:
                    info["local_lat"], info["local_lon"] = float(geo["latitude"]), float(geo["longitude"])
                except (KeyError, TypeError, ValueError):
                    pass
                return info
    return {}


RE_URL_IMAGEM = re.compile(r"(?:https?:)?//[^\s\"'<>()\\]+?\.(?:jpe?g|png|webp)(?:\?[^\s\"'<>()\\]*)?", re.I)
RE_IMG_RUIM = re.compile(r"logo|icon|sprite|patrocin|apoio|banner-site|percurso|mapa|trajeto|altimetria|avatar|perfil|whatsapp-icon|selo")
RE_IMG_VAZIA = re.compile(r"^(?:nd|na|sem[-_ ]?(?:foto|imagem)|indisponivel|placeholder|default|blank|empty|no[-_]?image)\.")


# Nunca são foto da medalha/kit da prova: emoji, pixel de rastreio, banco de imagens e
# produtos de loja (porta-medalhas, faixa de cabelo...) anunciados na página.
RE_FOTO_LIXO = re.compile(
    r"x-amz-expires|/images/app/|tela-feed|emoji|facebook\.com/tr\b|dribbble\.com|tcdn\.com\.br/img/img_prod|porta[-_ %20]*medalh|"
    r"faixa[-_ ]de[-_ ]cabelo|testeira|headband|og-image|mapbox|staticmap|maps\.google")
RE_MEDALHA = re.compile(r"(?<!porta )(?<!porta-)(?<!porta_)medalha|(?<![a-z])medals?(?![a-z])|finisher")
RE_KIT = re.compile(r"(?<![a-z])kits?(?![a-z])")
# rótulo de uma foto que mostra outra coisa, mesmo citando a medalha
RE_NAO_MEDALHA = re.compile(r"camis|trofeu|premiac|corredor|atleta sorri|mostrando|retirada|quadro de|medalhista|medalhoes")


def _fotos(t, base):
    """Endereços das imagens que o próprio site apresenta como medalha e como kit
    (não são copiadas: a página mostra direto do site do organizador).

    Só vale o que o site identifica de verdade:
      3   "medalha"/"kit" no nome do arquivo, alt, title, id ou class da imagem;
      2.5 "medalha"/"kit" no endereço de uma imagem fora de <img> (galeria, fundo);
      2   "medalha"/"kit" no id/class da seção, ou no título logo antes da imagem;
      1   legenda logo depois da imagem (se não for o título da imagem seguinte).
    Foto com o kit completo (camiseta, medalha, sacola...) conta como kit. A imagem de
    compartilhamento da página (og:image) é o cartaz, nunca a medalha.
    """
    achadas = {"medalha": [], "kit": []}
    m = re.search(r"<base\b[^>]*href=[\"']([^\"']+)", t, re.I)
    if m:
        base = urllib.parse.urljoin(base, html.unescape(m.group(1)))
    cartazes = {urllib.parse.urlsplit(html.unescape(u)).path for u in re.findall(
        r"<meta[^>]+(?:og:image|twitter:image)[^>]*content=[\"'](https?://[^\"']+)", t, re.I)}
    t = re.sub(r"<!--.*?-->|<meta\b[^>]*>|<(?:script|style)\b(?![^>]*ld\+json)[^>]*>.*?</(?:script|style)>",
               " ", t, flags=re.S | re.I).replace("\\/", "/")
    ignorar = {urllib.parse.urlsplit(u).path for u in re.findall(r'"logoUrl"\s*:\s*"([^"]+)', t)}

    def serve(url, nome):
        return (url.startswith("https://") and not re.search(r"\.svg(\?|$)", url, re.I)
                and not RE_IMG_RUIM.search(nome) and not RE_FOTO_LIXO.search(sem_acento(url))
                and urllib.parse.urlsplit(url).path not in ignorar)

    def tipo_de(rotulo):
        if RE_KIT.search(rotulo):
            return None if re.search(r"retirada|retire|entrega d[eo]s? kit", rotulo) else "kit"
        if RE_MEDALHA.search(rotulo):
            return None if RE_NAO_MEDALHA.search(rotulo) else "medalha"
        return None

    imagens = list(re.finditer(r"<img\b[^>]*>", t, re.I))
    for i, m in enumerate(imagens):
        attrs = dict((k.lower(), html.unescape(v)) for k, _, v in
                     re.findall(r"([\w-]+)\s*=\s*([\"'])(.*?)\2", m.group(0), re.S))
        src = attrs.get("data-src") or attrs.get("data-lazy-src") or attrs.get("src") or ""
        if not src or src.startswith("data:"):
            continue
        url = urllib.parse.urljoin(base, src.strip())
        caminho = sem_acento(urllib.parse.unquote(urllib.parse.urlsplit(url).path))
        arquivo = caminho.rsplit("/", 1)[-1]
        rotulo = " ".join([arquivo] + [sem_acento(attrs.get(k, "")) for k in ("alt", "title", "id", "class")])
        if not serve(url, rotulo) or RE_IMG_VAZIA.search(arquivo):
            continue
        # texto entre a imagem anterior e esta (título) e entre esta e a próxima (legenda)
        ini = max(imagens[i - 1].end() if i else 0, m.start() - 700)
        fim = min(imagens[i + 1].start() if i + 1 < len(imagens) else len(t), m.end() + 400)
        antes = sem_acento(re.sub(r"\s+", " ", _texto_pagina(t[ini:m.start()].partition(">")[2] or t[ini:m.start()]))).strip()
        depois = sem_acento(re.sub(r"\s+", " ", _texto_pagina(t[m.end():fim].rpartition("<")[0]))).strip()
        if re.search(r"r\$ ?\d", depois[:60]) and re.search(r"comprar|carrinho|adicionar", depois[:160]):
            continue  # produto de loja
        secao = sem_acento(" ".join(re.findall(r"(?:id|class)\s*=\s*[\"']([^\"']+)", t[ini:m.start()])[-4:]))
        # vitrine de loja dentro da página do evento
        if re.search(r"href=[\"'][^\"']*(?:marketplace|/loja|/shop|/produto)", t[max(ini, m.start() - 400):m.start()], re.I):
            continue
        titulo = antes[-32:]
        if tipo_de(titulo) == "medalha" and re.search(r"kit|camis", antes[-70:]) and "medalhas" not in titulo:
            titulo = "kit"  # lista do que vem no kit, não título da foto
        ultima_img = i + 1 == len(imagens) or imagens[i + 1].start() - m.end() > 400
        tipo = tipo_de(rotulo)
        if tipo:
            nota = 3
        elif (re.search(r"camis|trofeu|premiac|toalha|sacola|banner", rotulo)
              or urllib.parse.urlsplit(url).path in cartazes):
            continue
        elif tipo_de(secao):
            tipo, nota = tipo_de(secao), 2
        elif tipo_de(titulo):
            tipo, nota = tipo_de(titulo), 2
        elif tipo_de(depois[:24]) and (ultima_img or len(depois) > 60):
            tipo, nota = tipo_de(depois[:24]), 1
        elif RE_KIT.search(caminho):
            tipo, nota = "kit", 2
        else:
            continue
        if nota < 3 and re.search(r"r\$ ?\d", antes[-40:] + " " + depois[:50]):
            continue  # tabela de preços ou produto à venda, não a foto em si
        achadas[tipo].append((nota, -m.start(), url))
    # Além das <img>: endereços de imagem em qualquer lugar da página (galerias com
    # link para a foto, imagem de fundo, srcset, dados embutidos), só pelo próprio endereço.
    for m in RE_URL_IMAGEM.finditer(t):
        url = html.unescape(m.group(0))
        url = urllib.parse.urljoin(base, "https:" + url if url.startswith("//") else url)
        caminho = sem_acento(urllib.parse.unquote(urllib.parse.urlsplit(url).path))
        if not serve(url, caminho) or RE_IMG_VAZIA.search(caminho.rsplit("/", 1)[-1]):
            continue
        tipo = tipo_de(caminho.rsplit("/", 1)[-1]) or tipo_de(caminho)
        if tipo:
            achadas[tipo].append((2.5, -m.start(), url))
    return tuple(max(achadas[k])[2] if achadas[k] else None for k in ("medalha", "kit"))


def chave_imagem(url):
    """Mesma imagem em tamanhos diferentes = mesma chave."""
    p = urllib.parse.urlsplit(url)
    caminho = re.sub(r"-\d{2,4}x\d{2,4}(?=\.\w+$)|[-_](?:thumb|scaled|lg|sm|md)(?=\.\w+$)|thumb(?=\.\w+$)", "", p.path)
    consulta = p.query if re.search(r"(?:^|&)(?:id|url|img|file|path|src)=", p.query) else ""
    return hashlib.md5(f"{p.netloc}{caminho}?{consulta}".encode()).hexdigest()[:10]


def aplicar_crawler(provas):
    """Junta o que o crawler.py achou: medalha reconhecida na imagem e os dados das
    páginas montadas com JavaScript (só preenche o que faltava)."""
    try:
        cache = json.loads(CACHE_CRAWLER.read_text(encoding="utf-8"))
        paginas, vistas = cache["paginas"], cache["imagens"]
    except (OSError, ValueError, KeyError):
        return 0
    herdar(paginas, provas)
    n = 0
    for p in provas:
        a = paginas.get(p["id"], {})
        if not a or a.get("site") != p.get("site"):
            continue
        for k, v in a.get("campos", {}).items():
            p.setdefault(k, v)
        # a página chamava de medalha, mas o reconhecimento olhou e não é (cartaz, tabela de medidas)
        if p.get("medalha_foto") and 0 < vistas.get(chave_imagem(p["medalha_foto"]), [0])[0] < 0.7:
            del p["medalha_foto"]
        if a.get("foto_no_site") and not a.get("foto"):
            p["foto_no_site"] = True  # o site não deixa mostrar as fotos dele em outra página
        if a.get("foto"):
            p["medalha_foto"], p["medalha_origem"] = a["foto"], "reconhecida"
            if a.get("recorte"):
                p["medalha_recorte"] = a["recorte"]
            n += 1
    return n


def limpar_fotos_repetidas(provas):
    """Mesma imagem em 3 ou mais provas sem nada em comum no nome é arte da plataforma
    de inscrição, não da prova."""
    for campo in ("medalha_foto", "kit_foto", "cartaz"):
        for p in provas:  # link que vence em horas ou figura do próprio site, vindos de leituras antigas
            if p.get("medalha_origem") != "manual" and RE_FOTO_LIXO.search(sem_acento(p.get(campo) or "")):
                del p[campo]
                if campo == "medalha_foto":
                    p.pop("medalha_recorte", None)
                    p.pop("medalha_origem", None)
        usos = {}
        for p in provas:
            if p.get(campo) and p.get("medalha_origem") != "manual":
                usos.setdefault(p[campo], []).append(p)
        for lista in usos.values():
            if len(lista) >= 3 and not set.intersection(*(set(_palavras(p["nome"])) for p in lista)):
                for p in lista:
                    del p[campo]
                    if campo == "medalha_foto":
                        p.pop("medalha_recorte", None)


def _links_fotos(t, base):
    """Subpáginas do mesmo site sobre kit/medalha/premiação (para procurar a foto)."""
    host = urllib.parse.urlsplit(base).netloc
    vistos = []
    for href, texto in re.findall(r"<a\b[^>]*href=[\"']([^\"'#]+)[\"'][^>]*>(.*?)</a>", t, re.S | re.I):
        rot = sem_acento(html.unescape(href) + " " + re.sub(r"<[^>]+>", " ", texto))
        if not re.search(r"medalh|\bkits?\b|premiac", rot) or re.search(r"retirada|termo|\.pdf|whatsapp|wa\.me", rot):
            continue
        url = urllib.parse.urljoin(base, html.unescape(href))
        if urllib.parse.urlsplit(url).netloc == host and url.startswith("https://") and url != base and url not in vistos:
            vistos.append(url)
    return vistos[:2]


MESES_PT = {m: i for i, m in enumerate(["janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho",
                                        "agosto", "setembro", "outubro", "novembro", "dezembro"], 1)}


def _prazo_inscricao(plano, data_prova):
    """Último dia de inscrição citado no texto (ex.: "inscrições até 10/12",
    "inscrições de 16/11 a 06/12", "abertas até 10 de dezembro")."""
    prova = date.fromisoformat(data_prova) if data_prova else None
    datas = []
    pad_num = (r"(?:inscric\w*|insc\.|prazo\w*|vendas?)[^.\n|]{0,60}?\b(?:ate|a|encerra\w*(?: em| no dia)?|"
               r"termin\w*(?: em)?|fim(?: em)?)\s+(?:o dia |dia )?(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2,4}))?")
    pad_ext = (r"(?:inscric\w*|insc\.|prazo\w*|vendas?)[^.\n|]{0,60}?\b(?:ate|encerra\w*(?: em| no dia)?|"
               r"termin\w*(?: em)?)\s+(?:o dia |dia )?(\d{1,2}) de (" + "|".join(MESES_PT) + r")(?: de (\d{4}))?")
    for m in re.finditer(pad_num, plano):
        datas.append((int(m.group(1)), int(m.group(2)), m.group(3)))
    for m in re.finditer(pad_ext, plano):
        datas.append((int(m.group(1)), MESES_PT[m.group(2)], m.group(3)))
    validas = []
    for d, mes, a in datas:
        if a:
            ano = int(a) + (2000 if len(a) == 2 else 0)
        elif prova:
            ano = prova.year - (1 if mes > prova.month + 1 else 0)
        else:
            continue
        try:
            dt = date(ano, mes, d)
        except ValueError:
            continue
        # prazo de inscrição precisa ser antes da prova (no máx. no mesmo dia) e não muito antes
        if prova and not (prova - timedelta(days=200) <= dt <= prova):
            continue
        validas.append(dt)
    return max(validas) if validas else None


def _encerrada(plano, t, fechado):
    if fechado:
        return True
    if re.search(r'availability\\?"\s*:\s*\\?"https?://schema\.org/(?:SoldOut|Discontinued)', t):
        return True
    if re.search(r"(?:inscric\w*|insc\.?|vendas?|ingressos?|vagas)\s+(?:estao |foram |ja )?"
                 r"(?:encerrad|esgotad|finalizad|fechad)|"
                 r"evento esgotado|eventos? encerrad|periodo de inscric\w* (?:ja )?(?:foi )?encerrad|"
                 r"nao ha (?:mais )?(?:ingressos|vagas|inscric\w*) disponive", plano):
        return True
    # todos os lotes esgotados: "esgotado" aparece para pelo menos metade dos preços
    esgotados = len(re.findall(r"\besgotad[oa]s?\b", plano))
    precos = len(RE_REAIS.findall(plano.replace("r$", "R$")))
    return esgotados > 0 and precos > 0 and esgotados * 2 >= precos


def marcar_datas_duvidosas(todas):
    """Prova adiada que só o arquivo do cartaz conta ("cabe adiado.png") e data provisória:
    sites que põem 31/12 enquanto a data não sai ("Corrida Outubro Rosa" em 31/12)."""
    for p in todas:
        arquivos = " ".join(urllib.parse.unquote(str(p.get(c) or "")).rsplit("/", 1)[-1] for c in ("cartaz", "kit_foto"))
        if re.search(r"adiad|cancelad", arquivos, re.I) and not p.get("realizada"):
            p["cancelada"] = True
        p.pop("data_incerta", None)
        if p["data"].endswith("-12-31") and re.search(
                r"\b(?:janeiro|fevereiro|mar[çc]o|abril|maio|junho|julho|agosto|setembro|outubro|novembro)\b", p["nome"], re.I):
            p["data_incerta"] = True


def _cancelada(plano, t, data_prova=""):
    if re.search(r'eventStatus\\?"\s*:\s*\\?"https?://schema\.org/Event(?:Cancelled|Postponed)', t):
        return True
    if re.search(r"(?:podera|poderao|pode)\s+ser\s+(?:adiad|cancelad|transferid|suspens)", plano):
        return False
    dia = f"{data_prova[8:10]}/{data_prova[5:7]}" if data_prova else None
    for m in re.finditer(r"(?:evento|prova|corrida|maratona)\s+(?:foi\s+)?(?:cancelad|adiad|transferid|suspens)\w*"
                         r"(?!\s+(?:pela|por|caso|se|em caso))", plano):
        if re.search(r"\b(?:d[aeo]|n[ao]|se [ao]|caso [ao]|outr[ao])\s+$", plano[:m.start()][-12:]):
            continue  # "cadastro usado na inscrição do evento cancelado": fala de outra prova ou de regra
        if dia and "cancelad" not in m.group(0) and dia in plano[m.end():m.end() + 80]:
            continue  # adiada, mas a data da lista já é a nova
        return True
    return False


def _cartaz(t, base):
    """Imagem de divulgação que o site publica para aparecer quando o link é
    compartilhado (og:image / twitter:image / schema.org image)."""
    achados = re.findall(
        r"<meta[^>]+(?:property|name)=[\"'](?:og:image(?::secure_url)?|twitter:image)[\"'][^>]*content=[\"']([^\"']+)", t, re.I)
    achados += re.findall(
        r"<meta[^>]+content=[\"']([^\"']+)[\"'][^>]*(?:property|name)=[\"'](?:og:image|twitter:image)[\"']", t, re.I)
    achados += re.findall(r'\\?"image\\?"\s*:\s*\[?\s*\\?"(https://[^"\\]+)', t)
    for u in achados:
        url = urllib.parse.urljoin(base, html.unescape(u).strip())
        nome = sem_acento(url.rsplit("/", 1)[-1])
        if (url.startswith("https://") and not re.search(r"\.svg(\?|$)", url, re.I)
                and not RE_FOTO_LIXO.search(sem_acento(url))
                and not re.search(r"logo|empty|icon|favicon|placeholder|default|sem-imagem|no-image", nome)):
            return url
    return None


# Perfis de plataformas de inscrição (não são da prova)
IG_PLATAFORMAS = {
    "sympla", "ticket.sports", "ticketsports", "minhas_inscricoes", "minhasinscricoes", "even3",
    "even3oficial", "doity", "eventbrite", "eventbritebr", "ingresse", "atletisoficial",
    "centraldacorrida", "centraldasinscricoes", "corridasbr", "p", "reel", "explore", "accounts",
}


def _instagram(t, nome):
    """Perfis do Instagram citados na página, o mais parecido com o nome da prova primeiro."""
    perfis = []
    for h in re.findall(r"https?://(?:www\.)?instagram\.com/([A-Za-z0-9_.]{2,30})", t):
        h = h.strip(".").lower()
        if h and h not in IG_PLATAFORMAS and h not in perfis:
            perfis.append(h)
    palavras = {w for w in re.findall(r"[a-z0-9]{4,}", sem_acento(nome))
                if w not in ("corrida", "corridas", "caminhada", "edicao", "etapa", "noturna")}

    def nota(h):
        return sum(1 for w in palavras if w in h.replace(".", "").replace("_", ""))
    perfis.sort(key=lambda h: -nota(h))
    return [f"https://www.instagram.com/{h}/" for h in perfis[:2]]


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


def analisar_inscricao(t, url, nome="", data_prova=""):
    extra, fechado = _html_embutido(t)
    pagina = t + "\n" + extra
    texto = _texto_pagina(pagina)
    plano = re.sub(r"\s+", " ", sem_acento(texto))
    info = {}
    valores = _precos_jsonld(t)
    lotes = [] if valores else _lotes_texto(texto)
    if lotes:  # valor muito acima dos outros, ou só valores altos, é prêmio e não inscrição
        menor = min(v for _, v in lotes)
        lotes = [(r, v) for r, v in lotes if v < 700 or (menor < 1000 and v <= 6 * menor)]
    valores = valores or [v for _, v in lotes]
    if valores:
        info["preco_min"] = min(valores)
        info["preco_max"] = max(valores)
    info.update(_local(t))
    prazo = _prazo_inscricao(plano, data_prova)
    if prazo:
        info["inscricoes_ate"] = prazo.isoformat()
    if _encerrada(plano, t, fechado) or (prazo and prazo < hoje_brasil()):
        info["encerradas"] = True
    if _cancelada(plano, t, data_prova):
        info["cancelada"] = True
    if not valores and re.search(r"inscric\w* (?:e |sao )?gratuit|evento gratuito|corrida gratuita|entrada gratuita|participacao gratuita", plano):
        info["gratuita"] = True
    kit = [rot for rot, pad in ITENS_KIT if re.search(pad, plano)]
    if kit:
        info["kit"] = kit
    medalha, kit_foto = _fotos(pagina, url)
    if medalha:
        info["medalha_foto"] = medalha
    if kit_foto and kit_foto != medalha:
        info["kit_foto"] = kit_foto
    cartaz = _cartaz(t, url)
    if cartaz and cartaz not in (medalha, kit_foto):
        info["cartaz"] = cartaz
    ig = _instagram(pagina, nome)
    if ig:
        info["instagram"] = ig
    return info


def herdar(cache, provas):
    """O que já foi lido de uma página vale para a prova que aponta para ela, mesmo que o código da prova tenha mudado."""
    import descobrir as d
    por_link = {d.mesma(v["site"]): v for v in cache.values() if v.get("site") and not d.generica(v["site"])}
    for p in provas:
        if p.get("site") and cache.get(p["id"], {}).get("site") != p["site"]:
            v = por_link.get(d.mesma(p["site"]))
            if v:
                cache[p["id"]] = {**v, "site": p["site"]}


def completar_inscricoes(provas, limite=None):
    try:
        cache = json.loads(CACHE_INSCRICOES.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        cache = {}
    hoje = hoje_brasil()
    herdar(cache, provas)
    ids = {p["id"] for p in provas}
    cache = {k: v for k, v in cache.items() if k in ids}

    def validade(p):
        # provas dos próximos 15 dias são reconferidas todo dia (inscrição pode fechar)
        return 1 if (date.fromisoformat(p["data"]) - hoje).days <= 15 else DIAS_VALIDADE_INSCRICAO
    faltam = [p for p in provas if p.get("site") and (
        p["id"] not in cache or cache[p["id"]].get("site") != p["site"] or
        cache[p["id"]].get("versao", 1) < VERSAO_INSCRICAO or
        (hoje - date.fromisoformat(cache[p["id"]].get("visto", "2000-01-01"))).days >= validade(p))]
    # quando só o leitor ficou melhor, relê aos poucos (as provas mais próximas primeiro)
    so_versao = [p for p in faltam if cache.get(p["id"], {}).get("site") == p["site"]
                 and (hoje - date.fromisoformat(cache[p["id"]].get("visto", "2000-01-01"))).days < validade(p)]
    depois = {p["id"] for p in sorted(so_versao, key=lambda p: p["data"])[900:]}
    faltam = [p for p in faltam if p["id"] not in depois]
    if limite is not None:
        faltam = faltam[:limite]
    print(f"Inscrições: {len(faltam)} páginas de organizadores para abrir.", flush=True)

    def uma(p):
        info = {"site": p["site"], "visto": hoje.isoformat(), "versao": VERSAO_INSCRICAO}
        try:
            pagina = baixar(p["site"])
            info.update(analisar_inscricao(pagina, URL_FINAL.get(p["site"], p["site"]), p["nome"], p["data"]))
            if not info.get("medalha_foto"):
                # procura a medalha em até 2 subpáginas "kit"/"medalha"/"premiação" do mesmo site
                for sub in _links_fotos(pagina, p["site"]):
                    try:
                        pag_sub = baixar(sub)
                        med, kit_f = _fotos(pag_sub, URL_FINAL.get(sub, sub))
                    except Exception:
                        continue
                    if kit_f and not info.get("kit_foto"):
                        info["kit_foto"] = kit_f
                    if med:
                        info["medalha_foto"] = med
                        break
        except PermissionError:
            info["bloqueado"] = True
        except Exception as e:
            info["erro"] = str(e)[:80]
        return p, info

    # Sites diferentes são lidos ao mesmo tempo; o mesmo site, um pedido a cada INTERVALO s.
    # Cada tarefa cuida de um site, para nenhuma ficar parada esperando a vez de outro.
    por_site = {}
    for p in faltam:
        por_site.setdefault(urllib.parse.urlsplit(p["site"]).netloc, []).append(p)

    def do_site(lista):
        return [uma(p) for p in lista]
    bloqueados = feitos = 0
    with ThreadPoolExecutor(max_workers=12) as ex:
        futuros = [ex.submit(do_site, l) for l in sorted(por_site.values(), key=len, reverse=True)]
        for f in as_completed(futuros):
            for p, info in f.result():
                velha = cache.get(p["id"], {})
                if info.get("erro") and velha.get("site") == p["site"] and not velha.get("erro"):
                    info = {**velha, "visto": info["visto"]}  # o site falhou hoje: fica o valor da última leitura
                cache[p["id"]] = info
                bloqueados += bool(info.get("bloqueado"))
                feitos += 1
                if feitos % 50 == 0:
                    CACHE_INSCRICOES.write_text(json.dumps(cache, ensure_ascii=False, indent=0, sort_keys=True), encoding="utf-8")
                    print(f"  inscrições {feitos}/{len(faltam)}", flush=True)
    CACHE_INSCRICOES.write_text(json.dumps(cache, ensure_ascii=False, indent=0, sort_keys=True), encoding="utf-8")
    if bloqueados:
        print(f"  {bloqueados} páginas não abertas porque o robots.txt do site não permite.")
    for p in provas:
        c = cache.get(p["id"], {})
        if c.get("site") != p.get("site"):
            continue
        for campo in ("preco_min", "preco_max", "gratuita", "encerradas", "cancelada", "inscricoes_ate",
                      "kit", "medalha_foto", "kit_foto", "cartaz", "instagram", "endereco",
                      "local_lat", "local_lon"):
            if campo in ("medalha_foto", "kit_foto") and c.get("versao", 1) < 6:
                continue  # fotos do leitor antigo, que trocava medalha por cartaz e anúncio
            if campo in c:
                p[campo] = c[campo]

# ---------- fotos de medalha: lista manual e busca de imagens (Brave Search API) ----------
FOTOS_MANUAIS = SAIDA.parent.parent / "fotos-medalhas.txt"
CACHE_BUSCA = SAIDA.parent / "medalhas_busca.json"
BRAVE_URL = "https://api.search.brave.com/res/v1/images/search"
PALAVRAS_GENERICAS = {
    "corrida", "corridas", "de", "da", "do", "das", "dos", "e", "a", "o", "em", "no", "na", "run", "running",
    "etapa", "edicao", "ed", "km", "k", "rustica", "pedestre", "caminhada", "circuito", "trail", "kids",
    "night", "noturna", "meia", "maratona", "desafio", "prova", "1a", "2a", "3a", "4a", "5a", "6a", "7a",
    "8a", "9a", "10a", "anual", "tradicional", "oficial", "solidaria",
}
HOSTS_QUE_EXPIRAM = re.compile(r"cdninstagram|fbcdn|fbsbx|lookaside", re.I)


def _palavras(texto):
    return [w for w in re.findall(r"[a-z0-9]+", sem_acento(texto)) if w not in PALAVRAS_GENERICAS and len(w) >= 3
            and not w.isdigit()]


def aplicar_fotos_manuais(provas):
    """Linhas "parte do nome da prova | link da foto" no arquivo fotos-medalhas.txt (editável no GitHub)."""
    try:
        linhas = FOTOS_MANUAIS.read_text(encoding="utf-8").splitlines()
    except OSError:
        return 0
    n = 0
    for linha in linhas:
        if linha.strip().startswith("#") or "|" not in linha:
            continue
        nome, url = (x.strip() for x in linha.split("|", 1))
        sem_foto = sem_acento(url) == "nenhuma"
        post = re.match(r"https://(?:www\.)?instagram\.com/(?:[\w.]+/)?(p|reel)/([\w-]{6,40})", url)
        if not nome or not (sem_foto or url.startswith("https://")):
            continue
        alvo = sem_acento(nome)
        for p in provas:
            if alvo in sem_acento(p["nome"]):
                if post:  # publicação do Instagram: aparece no quadro oficial deles, dentro do painel
                    p["medalha_instagram"] = f"https://www.instagram.com/{post.group(1)}/{post.group(2)}/"
                    n += 1
                    continue
                if sem_foto:
                    for k in ("medalha_foto", "medalha_origem", "medalha_fonte", "medalha_recorte"):
                        p.pop(k, None)
                    continue
                p["medalha_foto"], p["medalha_origem"] = url, "manual"
                p.pop("medalha_fonte", None)
                p.pop("medalha_recorte", None)
                if p.get("kit_foto") == url:
                    del p["kit_foto"]
                n += 1
    return n


def _nota_resultado(r, p):
    """Quanto um resultado da busca de imagens parece ser a medalha desta prova (0 = não é)."""
    titulo = sem_acento(r.get("title") or "")
    pagina = sem_acento(urllib.parse.unquote(r.get("url") or ""))
    imagem = sem_acento(urllib.parse.unquote(((r.get("properties") or {}).get("url")) or ""))
    tudo = f"{titulo} {pagina} {imagem}"
    if not re.search(r"medalh|medal|finisher", tudo):
        return 0
    if re.search(r"trofeu|camiseta|percurso|mapa|logo|resultado", titulo):
        return 0
    chave = _palavras(p["nome"]) or [w for w in re.findall(r"[a-z0-9]+", sem_acento(p["nome"])) if len(w) >= 3]
    if not chave:
        return 0
    achadas = sum(1 for w in chave if w in tudo)
    fracao = achadas / len(chave)
    if fracao < 0.6:
        return 0
    ano = p["data"][:4]
    anos = set(re.findall(r"\b20[12]\d\b", f"{titulo} {pagina}"))
    if anos and ano not in anos:
        return 0  # foto de outra edição
    nota = fracao * 2 + (1 if ano in anos else 0) + (0.5 if sem_acento(p["cidade"]) in tudo else 0)
    nota += {"high": 1, "medium": 0.5}.get(r.get("confidence"), 0)
    if p.get("site") and urllib.parse.urlsplit(p["site"]).netloc.split(":")[0] in (r.get("url") or ""):
        nota += 1
    return nota


def buscar_medalhas(provas):
    """Para provas futuras sem foto da medalha, procura "<nome> medalha" na busca de imagens do Brave.
    Só roda com a chave BRAVE_API_KEY (segredo do GitHub). Limite diário em BRAVE_MAX_POR_DIA
    (padrão 30, que cabe nos US$ 5 de crédito grátis por mês)."""
    chave = os.environ.get("BRAVE_API_KEY", "").strip()
    try:
        cache = json.loads(CACHE_BUSCA.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        cache = {}
    hoje = hoje_brasil()
    ids = {p["id"] for p in provas}
    cache = {k: v for k, v in cache.items() if k in ids}
    if chave:
        try:
            limite = int(os.environ.get("BRAVE_MAX_POR_DIA", "30"))
        except ValueError:
            limite = 30
        faltam = [p for p in provas if p["data"] >= hoje.isoformat() and not p.get("medalha_foto")
                  and not p.get("cancelada") and (
                      p["id"] not in cache or (not cache[p["id"]].get("foto") and
                      (hoje - date.fromisoformat(cache[p["id"]]["visto"])).days >= 21))]
        faltam = faltam[:max(0, limite)]
        print(f"Busca de medalhas: {len(faltam)} provas.", flush=True)
        achou = 0
        for p in faltam:
            q = f"{p['nome']} medalha"
            url = BRAVE_URL + "?" + urllib.parse.urlencode(
                {"q": q, "country": "BR", "search_lang": "pt-br", "count": 40, "safesearch": "strict"})
            req = urllib.request.Request(url, headers={"X-Subscription-Token": chave, "Accept": "application/json",
                                                       "User-Agent": USER_AGENT})
            try:
                time.sleep(1.1)
                with urllib.request.urlopen(req, timeout=30) as r:
                    dados = json.loads(r.read().decode("utf-8", "replace"))
            except urllib.error.HTTPError as e:
                print(f"  busca parou: erro {e.code} (crédito acabou ou chave inválida?)")
                break
            except Exception as e:
                print(f"  busca falhou ({e})")
                continue
            melhor, nota = None, 0
            for res in dados.get("results", []):
                n = _nota_resultado(res, p)
                if n > nota:
                    melhor, nota = res, n
            item = {"visto": hoje.isoformat()}
            if melhor:
                original = (melhor.get("properties") or {}).get("url") or ""
                mini = (melhor.get("thumbnail") or {}).get("src") or ""
                foto = original if original.startswith("https://") and not HOSTS_QUE_EXPIRAM.search(original) else mini
                if foto.startswith("https://"):
                    item.update({"foto": foto, "reserva": mini if mini != foto else "",
                                 "fonte": melhor.get("source") or urllib.parse.urlsplit(melhor.get("url", "")).netloc})
                    achou += 1
            cache[p["id"]] = item
        print(f"  medalhas encontradas na busca: {achou}")
    else:
        print("Busca de medalhas desligada (sem BRAVE_API_KEY).")
    CACHE_BUSCA.write_text(json.dumps(cache, ensure_ascii=False, indent=0, sort_keys=True), encoding="utf-8")
    for p in provas:
        c = cache.get(p["id"], {})
        if c.get("foto") and not p.get("medalha_foto"):
            p["medalha_foto"], p["medalha_origem"], p["medalha_fonte"] = c["foto"], "busca", c.get("fonte", "")
            if c.get("reserva"):
                p["medalha_reserva"] = c["reserva"]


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
    print("Baixando coordenadas dos municípios...")
    coords = carregar_coordenadas()
    gravar_cidades(coords)
    todas, erros, vistos, tentou = [], [], set(), False
    for ler in (ler_estado, ler_estado, ler_estado_reserva):
        if vistos:
            break
        if erros and any("HTTP Error 4" in e for e in erros):
            break  # o site recusou a leitura: não insiste nem procura outro caminho
        if ler is ler_estado_reserva:
            print("O CorridasBR continua fora do ar; usando o endereço reserva.")
        elif tentou:  # às vezes fica fora do ar por alguns minutos
            print("Nada veio do CorridasBR; tentando de novo em 2 min...")
            time.sleep(120)
        tentou = True
        erros.clear()
        for uf in ufs:
            try:
                provas = ler(uf)
            except Exception as e:
                print(f"{uf}: falhou ({e})")
                erros.append(f"{uf}: {e}")
                continue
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
        if len(ufs) == len(UFS):
            import descobrir  # provas que só aparecem nos sites de inscrição
            print(f"Provas descobertas nos sites de inscrição: {descobrir.juntar(todas, coords, NOMES_CIDADES)}")
        if "--sem-inscricoes" not in args:
            completar_inscricoes(todas, limite_insc)

    n_rec = aplicar_crawler(todas)
    if n_rec:
        print(f"Medalhas reconhecidas pelo crawler: {n_rec}")
    limpar_fotos_repetidas(todas)
    # Fotos de medalha: a lista manual vale mais; depois a busca de imagens (se houver chave)
    n_man = aplicar_fotos_manuais(todas)
    if n_man:
        print(f"Fotos de medalha da lista manual: {n_man}")
    if "--sem-busca" not in args and not sem_detalhes:
        buscar_medalhas(todas)

    # Nada é retirado por inscrição encerrada, prova realizada ou cancelada: tudo fica
    # na lista com um aviso (pedido do usuário). Provas realizadas que saíram do
    # calendário do CorridasBR são mantidas do arquivo anterior por DIAS_REALIZADAS dias.
    antes = sum(1 for p in todas if not p.get("origem"))  # só as do CorridasBR contam na trava
    try:
        provas_anteriores = json.loads(SAIDA.read_text(encoding="utf-8")).get("provas", [])
    except (OSError, ValueError):
        provas_anteriores = []
    # a partir do meio-dia, as provas do próprio dia contam como realizadas
    # (data e hora lidas juntas: a coleta começa às 20h11 e pode terminar depois da meia-noite)
    agora = datetime.now(BRASILIA)
    hoje = agora.date()
    limite_dia = hoje if agora.hour >= 12 else hoje - timedelta(days=1)
    corte = hoje - timedelta(days=DIAS_REALIZADAS)
    ids_agora = {p["id"] for p in todas}
    for p in provas_anteriores:
        if p["id"] not in ids_agora and corte <= date.fromisoformat(p["data"]) <= limite_dia:
            todas.append(p)
    todas = [p for p in todas if date.fromisoformat(p["data"]) >= corte]
    for p in todas:
        if date.fromisoformat(p["data"]) <= limite_dia:
            p["realizada"] = True
        else:
            p.pop("realizada", None)
        if p.get("inscricoes_ate") and p["inscricoes_ate"] < hoje.isoformat():
            p["encerradas"] = True
    marcar_datas_duvidosas(todas)
    todas.sort(key=lambda p: (p["data"], p["uf"], p["cidade"], p["nome"]))
    n_real = sum(1 for p in todas if p.get("realizada"))
    n_canc = sum(1 for p in todas if p.get("cancelada") and not p.get("realizada"))
    n_enc = sum(1 for p in todas if p.get("encerradas") and not p.get("realizada") and not p.get("cancelada"))
    print(f"Na lista com aviso: {n_real} já realizadas, {n_canc} canceladas/adiadas, "
          f"{n_enc} com inscrições encerradas.")

    # Trava de segurança: se o site mudou e a coleta veio muito menor, não publica.
    try:
        # compara só com as provas futuras da vez anterior (as realizadas mantidas não contam)
        anterior = sum(1 for p in provas_anteriores if not p.get("realizada") and not p.get("origem"))
    except (OSError, ValueError):
        anterior = 0
    if len(ufs) == len(UFS) and anterior and antes < anterior * 0.5:
        sys.exit(f"Coleta suspeita: {antes} provas contra {anterior} da última vez. Nada foi publicado.")

    saida = {
        "coletado_em": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "fonte": {"nome": "CorridasBR", "url": BASE + "/"},
        "total": len(todas),
        "dos_sites_de_inscricao": sum(1 for p in todas if p.get("origem")),
        "com_aviso": {"realizadas": n_real, "canceladas": n_canc, "inscricoes_encerradas": n_enc},
        "cobertura": {
            "com_link_inscricao": sum(1 for p in todas if p.get("site")),
            "com_valor": sum(1 for p in todas if p.get("preco_min") is not None or p.get("gratuita")),
            "com_kit": sum(1 for p in todas if p.get("kit")),
            "com_foto_medalha": sum(1 for p in todas if p.get("medalha_foto")),
            "com_foto_kit": sum(1 for p in todas if p.get("kit_foto")),
            "com_cartaz": sum(1 for p in todas if p.get("cartaz")),
            "com_instagram": sum(1 for p in todas if p.get("instagram")),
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
