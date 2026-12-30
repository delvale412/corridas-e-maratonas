#!/usr/bin/env python3
"""Calendários abertos de corridas (além do CorridasBR). Chamado pelo descobrir.py.

Cada função devolve {chave: item} no formato do descobrir.py. Só fatos: nome, data,
cidade, distâncias e o endereço da inscrição. Respeita o robots.txt e o intervalo de
3 segundos por site, como o resto da coleta.
"""
import html
import re
import time
import urllib.parse
import urllib.robotparser
from datetime import date, timedelta

import coletar as c
import descobrir as d


def _limpo(t):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", t))).strip()


def _item(chave, nome, dia, cidade, uf, km_texto, url, site, cidades):
    """Item no formato do descobrir.py, ou None se não for corrida, for antiga ou de cidade desconhecida."""
    hoje = c.hoje_brasil()
    nome, cid = d._limpar_nome(nome), c.sem_acento(cidade)
    if (not nome or not hoje.isoformat() <= dia <= (hoje + timedelta(days=d.FUTURO_MAXIMO)).isoformat()
            or (cid, uf) not in cidades or d.outro_esporte(c.sem_acento(nome))):
        return None
    item = {"url": url, "visto": hoje.isoformat(), "versao": d.VERSAO,
            "prova": {"nome": nome, "data": dia, "cidade": cid, "uf": uf, "km": d._km_texto(km_texto)}}
    if site and site.startswith("http") and not d.generica(site):
        item["site"] = d.limpar_url(site)
    return item


def _chave(site, dia, nome):
    return f"{site}#{dia}-" + re.sub(r"[^a-z0-9]+", "-", c.sem_acento(nome)).strip("-")[:60]


def _iso(t):
    m = re.search(r"(\d{2})/(\d{2})/(20\d{2})", t)
    try:
        return date(int(m.group(3)), int(m.group(2)), int(m.group(1))).isoformat() if m else ""
    except ValueError:
        return ""


def porto_alegre(cidades, cache, fim):
    """Calendário oficial da Prefeitura de Porto Alegre (tabela: data, hora, nome, distância, local, site)."""
    lidas, ano = {}, c.hoje_brasil().year
    for a in (ano, ano + 1):
        url = f"https://prefeitura.poa.br/smel/calendario-de-corridas-de-rua-{a}"
        try:
            t = c.baixar(url)
        except Exception:
            continue  # o do ano que vem só sai em dezembro
        for linha in re.findall(r"<tr\b.*?</tr>", t, re.S):
            col = re.findall(r"<td\b.*?</td>", linha, re.S)
            if len(col) < 5 or not _iso(_limpo(col[0])):
                continue
            nome, dia = _limpo(col[2]), _iso(_limpo(col[0]))
            if re.search(r"caminhada e bike|cancelad", c.sem_acento(_limpo(linha))):
                continue
            site = re.search(r'href="(https?://[^"]+)"', linha)
            k = _chave("prefeitura.poa.br", dia, nome)
            item = _item(k, nome, dia, "Porto Alegre", "RS", _limpo(col[3]), url, site and html.unescape(site.group(1)), cidades)
            if item:
                lidas[k] = item
    return lidas


def ceara(cidades, cache, fim):
    """Calendário oficial de corridas de rua da Federação Cearense de Atletismo."""
    lidas, ano = {}, c.hoje_brasil().year
    for a in (ano, ano + 1):
        # a lista vai da mais antiga para a mais nova: lê do fim para o começo
        base = f"https://www.fcat.org.br/competitions?year={a}&type=2"
        t = c.baixar(base + "&page=1")
        ultima = max([int(x) for x in re.findall(r"[?&;]page=(\d+)", t)] or [1])
        for n in range(ultima, 0, -1):
            if n != 1:
                t = c.baixar(f"{base}&page={n}")
            dias = []
            for linha in re.findall(r"<tr class.*?</tr>", t, re.S):
                col = re.findall(r"<td\b.*?</td>", linha, re.S)
                if len(col) != 4 or not _iso(_limpo(col[3])):
                    continue
                dia, nome = _iso(_limpo(col[3])), _limpo(col[0])
                dias.append(dia)
                link = re.search(r'href="(/competitions/\d+)"', linha)
                url = "https://www.fcat.org.br" + (link.group(1) if link else "/competitions?type=2")
                k = "fcat.org.br#" + url.rsplit("/", 1)[1]
                item = _item(k, nome, dia, re.split(r"\s+-\s+", _limpo(col[2]))[0], "CE", nome, url, None, cidades)
                if item:
                    lidas[k] = item
            if dias and max(dias) < c.hoje_brasil().isoformat() or time.monotonic() > fim:
                break
    return lidas


BQC = "https://brasilquecorre.com"


def _robots_pelo_navegador(nav, raiz):
    """O certificado deste site vem incompleto e só o navegador consegue conferi-lo (a conferência
    continua ligada). O robots.txt é lido por ele e vale do mesmo jeito."""
    ctx = nav.nav.new_context(user_agent=c.USER_AGENT)
    try:
        c.esperar(urllib.parse.urlsplit(raiz).netloc)
        pag = ctx.new_page()
        r = pag.goto(raiz + "/robots.txt", timeout=30000)
        rp = urllib.robotparser.RobotFileParser()
        if r.status == 200 and "user-agent" in r.text().lower():
            rp.parse(r.text().splitlines())
        elif r.status in (404, 410):
            rp.parse([])
        else:
            rp.parse(["User-agent: *", "Disallow: /"])
        c._robots[raiz] = rp
    finally:
        ctx.close()


def brasil_que_corre(cidades, cache, fim):
    """Brasil Que Corre: uma página por estado, com nome, data, cidade, distâncias e link da inscrição."""
    try:
        import crawler
    except ImportError:
        return {}
    lidas = {}
    with crawler.Navegador() as nav:
        _robots_pelo_navegador(nav, BQC)
        for nome_uf, uf in d.NOMES_UF.items():
            if time.monotonic() > fim:
                break
            url = f"{BQC}/{nome_uf.replace(' ', '')}"
            try:
                t, _ = nav.abrir(url)
            except PermissionError:
                return lidas
            except Exception:
                continue
            for bloco in re.findall(r'class="text-editor">(.*?)</div>', t, re.S):
                tit = re.search(r"<h\d[^>]*>(.*?)</h\d>", bloco, re.S)
                linhas = [x for x in map(_limpo, re.findall(r"<p\b[^>]*>(.*?)</p>", bloco, re.S)) if x]
                m = d.RE_DATA.search(c.sem_acento(linhas[0])) if tit and len(linhas) >= 2 else None
                dia = d._data(m) if m else None
                if not dia:
                    continue
                nome = _limpo(tit.group(1))
                site = re.search(r'href="(https?://[^"]+)"', bloco)
                k = _chave(f"brasilquecorre.com/{uf.lower()}", dia.isoformat(), nome)
                km = " / ".join(x for x in linhas[2:] if re.search(r"\d\s*km|maratona", c.sem_acento(x)) and "infantil" not in x.lower())
                item = _item(k, nome, dia.isoformat(), re.split(r"\s*[-/,(]\s*", linhas[1])[0], uf, km, url,
                             site and html.unescape(site.group(1)), cidades)
                if item:
                    lidas[k] = item
    return lidas


def maratonas(cidades, cache, fim):
    """maratonasdobrasil.com.br: só provas com 21 km ou 42 km, com data, cidade e site da inscrição."""
    lidas, ano, raiz = {}, c.hoje_brasil().year, "https://maratonasdobrasil.com.br/"
    for url in (raiz, *(f"{raiz}{t}-{a}/" for a in (ano, ano + 1) for t in ("maratonas", "meias-maratonas"))):
        try:
            t = c.baixar(url)
        except Exception:
            continue  # a página do ano que acabou ou que ainda não saiu
        for a in re.findall(r"<article\b.*?</article>", t, re.S):
            uf = re.search(r'data-uf="(\w\w)"', a)
            dia = re.search(r'datetime="(20\d\d-\d\d-\d\d)"', a)
            nome = re.search(r'<a href="(/provas/[^"]+)">(.*?)</a><small>(.*?)</small>', a, re.S)
            if not (uf and dia and nome):
                continue
            km = " ".join(f"{k} km" for k in re.findall(r"\d+", (re.search(r'data-km="([^"]*)"', a) or [0, ""])[1]))
            site = re.search(r'href="(https?://[^"]+)"', a)
            k = _chave("maratonasdobrasil.com.br", dia[1], _limpo(nome[2]))
            item = _item(k, _limpo(nome[2]), dia[1], re.split(r",\s*[A-Z]{2}\b", _limpo(nome[3]))[0], uf[1], km,
                         urllib.parse.urljoin(raiz, nome[1]), site and html.unescape(site[1]), cidades)
            if item:
                lidas[k] = item
    return lidas


SEDES = {"brasil": ("florianopolis", "SC"), "curitiba-parana": ("curitiba", "PR"), "sergipe": ("aracaju", "SE")}


def ironman(cidades, cache, fim):
    """Ironman, Ironman 70.3 e Triday, no site da organizadora oficial no Brasil."""
    lidas, raiz = {}, "https://unlimitedsports.com.br/"
    t = c.baixar(raiz)
    paginas = d.links(t, raiz)
    for m in re.finditer(r"(\d{1,2})\s+de\s+([a-zç]+)\s*\|\s*(20\d\d)\b([^|]{0,160}?)\b((?:IRONMAN(?: 70\.3)?|TRIDAY Series)\s+([^|+\d]+?))\s+\3\b",
                         re.sub(r"\s+", " ", d._texto(t)), re.I):
        mes = d.MES.get(c.sem_acento(m[2])[:3])
        lugar = c.sem_acento(m[6])
        ufs = [u for (n, u) in cidades if n == lugar]
        cid, uf = SEDES.get(lugar) or (lugar, d.CAPITAIS.get(lugar) or (ufs[0] if len(ufs) == 1 else ""))
        if not mes:
            continue
        nome = re.sub(r"-Paraná$", "", m[5]).strip()
        ficha = re.sub(r"[^a-z0-9]+", "-", c.sem_acento(nome)).strip("-")
        site = next((p for p in paginas if urllib.parse.urlsplit(p).path.strip("/").startswith(ficha)), raiz)
        dia = f"{m[3]}-{mes:02d}-{int(m[1]):02d}"
        k = _chave("unlimitedsports.com.br", dia, nome)
        item = _item(k, nome, dia, cid, uf, "", site, None, cidades)
        if item:
            item["site"] = site
            item["prova"]["modalidade"] = "triatlo"
            lidas[k] = item
    return lidas


TODOS = {"maratonasdobrasil.com.br": maratonas, "unlimitedsports.com.br": ironman, "prefeitura.poa.br": porto_alegre, "fcat.org.br": ceara, "brasilquecorre.com": brasil_que_corre}
