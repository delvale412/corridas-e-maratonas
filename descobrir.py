#!/usr/bin/env python3
"""Procura corridas que não estão no calendário do CorridasBR, direto nos sites de
inscrição que já conhecemos. Só biblioteca padrão.

Como funciona: para cada site da lista, olha a página inicial, as páginas de
calendário e o mapa do site; segue só os links com o mesmo formato das provas já
conhecidas daquele site; lê nome, data, cidade e distâncias. Na dúvida, não entra.

Cada site passa por uma prova antes: se o leitor erra a data ou a cidade das corridas
que já conhecemos dali, as novidades daquele site são ignoradas.

Uso:  python descobrir.py [--minutos=40] [--site=nome.com.br]
"""
import hashlib
import html
import json
import re
import sys
import threading
import time
import urllib.parse
import urllib.request
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta

import coletar as c

CACHE = c.SAIDA.parent / "descobertas.json"
VERSAO = 2            # aumente quando o leitor mudar, para reler tudo
MAX_POR_SITE = 150    # páginas novas por site em cada rodada
TESTES = 5            # provas conhecidas lidas para testar cada site
ACERTO_MINIMO = 0.8
FUTURO_MAXIMO = 420   # dias

NOMES_UF = {
    "acre": "AC", "alagoas": "AL", "amazonas": "AM", "amapa": "AP", "bahia": "BA", "ceara": "CE",
    "distrito federal": "DF", "espirito santo": "ES", "goias": "GO", "maranhao": "MA", "minas gerais": "MG",
    "mato grosso do sul": "MS", "mato grosso": "MT", "para": "PA", "paraiba": "PB", "pernambuco": "PE",
    "piaui": "PI", "parana": "PR", "rio de janeiro": "RJ", "rio grande do norte": "RN", "rondonia": "RO",
    "roraima": "RR", "rio grande do sul": "RS", "santa catarina": "SC", "sergipe": "SE", "sao paulo": "SP",
    "tocantins": "TO"}
MES = {m[:3]: i for i, m in enumerate(c.MESES, 1)}
RE_DATA = re.compile(
    r"\b(\d{1,2})\s*[/.\-]\s*(\d{1,2})\s*[/.\-]\s*(20\d{2}|\d{2})\b|"
    r"\b(\d{1,2})o?\s*(?:de\s+|[/.\-]\s*)?(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-z]*\.?,?\s*(?:de\s+|[/.\-]\s*)?(20\d{2})\b")
RE_OUTRA_DATA = re.compile(r"inscri\w*|retirad\w*|entrega\w*|lote\w*|\bate\b|encerr\w*|publicad\w*|atualizad\w*|"
                           r"nascid\w*|nasciment\w*|vendas?|vencim\w*|a partir|valid\w*|pagament\w*|prazo|kits?")
RE_LISTA_KM = re.compile(r"(?<![\d.,/:])\d{1,3}(?:[.,]\d)?\s?k?m?(?:\s*(?:/|,|\be\b|-)\s*\d{1,3}(?:[.,]\d)?\s?k?m?)+\s?k(?:m|ms)?\b(?!/h)")
RE_CORRIDA = re.compile(r"corrid|corre\b|correr|correndo|wings for life|run\b|run\d|runn|\bruns\b|maraton|trail|caminhad|rustic|\d+ ?km?\b|milhas|pedestre|longao|treinao|"
                        r"sao silvestre|volta d|\brace\b|ultra")
RE_OUTRO_ESPORTE = re.compile(r"\bxc[mo]\b|ironman|lancamento|livro|sensorial|weekend|\btour\b|trilha guiada|caminhada ecologica|\b70\.3\b|mountain bike|gravel|duatl|murph\b|dance|\btreino\b|aulao|\baulas?\b|atelie|avaliac|biomecan|seminar|\bbike|bicicl|cicl(?:ismo|istic|otur)|pedal|\bmtb\b|triat|triathl|duathl|aquath|biathl|natac|travessia|"
                              r"aquatic|swim|\bsup\b|canoa|remo\b|futebol|futevol|volei|beach tennis|\btenis\b|crossfit|hyrox|jiu|judo|karate|"
                              r"muay|\bmma\b|boxe|motocross|enduro|rally|\bmoto|off.?road 4|jeep|cavalgad|xadrez|skate|patins|surf|"
                              r"congresso|curso\b|workshop|palestra|\bshow\b|festival de (?!corrida)|camping|excurs|passeio|"
                              r"teste\b|ingresso teste|vestibular|dancas?\b|yoga|palpite|bolao|corrida maluca|carrinho|kart|"
                              r"orientacao|desafio virtual|corrida virtual|virtual run|\bvirtual\b|online")


def _texto(t):
    return re.sub(r"[ \t\r\f\v\xa0]+", " ", c._texto_pagina(re.sub(r"<!--.*?-->", " ", t, flags=re.S)))


def _data(m):
    try:
        if m.group(1):
            a = int(m.group(3))
            return date(a + 2000 if a < 100 else a, int(m.group(2)), int(m.group(1)))
        return date(int(m.group(6)), MES[m.group(5)], int(m.group(4)))
    except ValueError:
        return None


def _eventos_jsonld(t):
    """Objetos Event do schema.org que a própria página publica."""
    achados = []
    for bloco in re.findall(r"<script[^>]+application/ld\+json[^>]*>(.*?)</script>", t, re.S | re.I):
        try:
            pilha = [json.loads(bloco.strip())]
        except ValueError:
            continue
        while pilha:
            d = pilha.pop()
            if isinstance(d, list):
                pilha.extend(d)
            elif isinstance(d, dict):
                if d.get("startDate") and d.get("name"):
                    achados.append(d)
                pilha.extend(v for v in d.values() if isinstance(v, (dict, list)))
    return achados


def _limpar_nome(n):
    n = html.unescape(re.sub(r"<[^>]+>", " ", n or ""))
    n = re.sub(r"[\U0001F000-\U0001FAFF\u2600-\u27BF\u200d\ufe0f]", " ", n)  # emojis
    n = re.sub(r"\s+", " ", n).strip(" -–—|•·:")
    n = re.split(r"\s+[|•·]\s+|\s+[-–—]\s+(?=(?:inscri|ticket|central|sympla|minhas|portal|chip|corre ?agora|evento|site))",
                 n, flags=re.I)[0]
    n = re.sub(r"^(?:inscri\w+(?: para| -|:)?|evento:?)\s+", "", n, flags=re.I).strip(" -–—|•·:")
    if re.sub(r"[ªº°a]", "", n).isupper():  # TUDO EM MAIÚSCULAS -> Primeira Maiúscula
        n = " ".join(w if re.search(r"\d", w) or w in ("XV", "II", "III", "IV", "VI", "VII", "VIII", "IX", "XI", "XII") or (len(w) <= 3 and w in NOMES_UF.values())
                     else w.lower() if w.lower() in ("de", "da", "do", "das", "dos", "e", "em", "no", "na", "a", "o", "com", "para", "pela", "pelo") else w.capitalize()
                     for w in n.split())
        n = n[:1].upper() + n[1:]
    return n[:110]


def marca(url):
    """Nome do site sem pontuação ("www.races.com.br" -> "races")."""
    h = re.sub(r"^(?:www|app|site|event|tickets?)\.", "", urllib.parse.urlsplit(url).netloc.lower())
    return re.sub(r"[^a-z0-9]", "", h.split(".")[0])


def do_endereco(url):
    """Nome tirado do fim do endereço ("corre-belmonte-2027" -> "Corre Belmonte 2027")."""
    t = re.sub(r"[_-][0-9a-f]{3,6}$", "", trecho_final(url)) if re.search(r"[_-](?=[0-9a-f]*\d)[0-9a-f]{3,6}$", trecho_final(url)) else trecho_final(url)
    t = re.sub(r"^\d{2,6}-|-[a-z0-9]{4,24}$" if re.search(r"-[a-z]*\d[a-z\d]*$", t) and not re.search(r"-20\d\d$", t) else r"^\d{2,6}-", "", t)
    pal = [w for w in re.split(r"[-_+]+", urllib.parse.unquote(t)) if w]
    return " ".join(w if re.search(r"\d", w) else w.capitalize() for w in pal) if len(pal) >= 2 else ""


def ajustar_nome(nome, url):
    """Tira o nome do site grudado no da prova; se sobrar só o site, usa o endereço."""
    m = marca(url)
    so = lambda s: re.sub(r"[^a-z0-9]", "", c.sem_acento(s))
    partes = re.split(r"\s+[-–—|:]\s+", nome)
    if len(partes) > 1 and m and m in so(partes[0]) and len(so(partes[0])) <= len(m) + 6:
        partes = partes[1:]
    if len(partes) > 1 and m and m in so(partes[-1]) and len(so(partes[-1])) <= len(m) + 6:
        partes = partes[:-1]
    nome = " - ".join(partes).strip()
    pelo_end = do_endereco(url)
    comum = set(re.findall(r"[a-z0-9]{3,}", c.sem_acento(nome))) & set(re.findall(r"[a-z0-9]{3,}", c.sem_acento(pelo_end)))
    if (not nome or (m and so(nome) in (m, m + "combr", m + "com")) or re.fullmatch(r"(?i)resultados?.*|results?", nome)
            or (pelo_end and len(pelo_end.split()) >= 3 and not comum)):
        nome = pelo_end  # o título da página era o slogan ou o nome do site
    return _limpar_nome(nome) if nome else ""


def _nome(t, url, evento):
    tit = re.search(r"<title[^>]*>(.*?)</title>", t, re.S | re.I)
    og = re.search(r"<meta[^>]+property=[\"']og:title[\"'][^>]*content=\"([^\"]+)\"", t, re.I) or re.search(
        r"<meta[^>]+content=\"([^\"]+)\"[^>]*property=[\"']og:title[\"']", t, re.I)
    cab = re.findall(r"<h1\b[^>]*>(.*?)</h1>", t, re.S | re.I)
    # quando o título da página é só o nome do site: subtítulos e campos chamados "nome"/"título"
    extra = re.findall(r"<h[2-4]\b[^>]*>(.{5,300}?)</h[2-4]>", t, re.S | re.I)[:12] + re.findall(
        r"<(?:span|div|p|strong|b)\b[^>]*(?:id|class)=[\"'][^\"']*(?:nome|name|titulo|title|evento|event)[^\"']*[\"'][^>]*>([^<]{5,160})<",
        t, re.I)[:12]
    opcoes = [_limpar_nome(x) for x in
              ([evento["name"]] if evento and isinstance(evento.get("name"), str) else []) + cab +
              ([og.group(1)] if og else []) + ([tit.group(1)] if tit else []) + extra]
    m = marca(url)
    so = lambda x: re.sub(r"[^a-z0-9]", "", c.sem_acento(x))
    opcoes = [o for o in opcoes if 5 <= len(o) and not (m and so(o) in (m, m + "combr", m + "com")) and not re.fullmatch(
        r"(?i)(?:eventos?|inscri\w+|detalhes.*|home|in[ií]cio|p[aá]gina.*|sobre.*|regulamento|corridas?|calend[aá]rio.*|informa\w+.*|"
        r"menu|login.*|entrar|cadastr\w+.*|minha conta|carrinho|resultados?|contato|fale conosco|percurso.*|local.*|data.*|"
        r"page not found.*|p[aá]gina n[aã]o encontrada.*|erro.*|404.*|pol[ií]ticas?.*|fale com.*|termos.*|privacidade.*|"
        r"ajuda|suporte|compartilhe.*|ingressos?|organizador.*|ver mais|saiba mais)", o)]
    # o nome de verdade tem palavras em comum com o endereço da página
    end = c.sem_acento(urllib.parse.unquote(url))
    for o in opcoes:
        p = [w for w in re.findall(r"[a-z0-9]{3,}", c.sem_acento(o))]
        if p and sum(w in end for w in p) >= max(1, len(p) * 0.4):
            return o
    # senão, o primeiro que parece nome de prova
    for o in opcoes:
        if RE_CORRIDA.search(c.sem_acento(o)) and len(o) <= 90:
            return o
    return opcoes[0] if opcoes else ""


def ler_evento(t, url, cidades):
    """{nome, data, cidade, uf, km, distancias} ou None se algo essencial não estiver claro."""
    texto = _texto(t)
    plano = re.sub(r"\s+", " ", c.sem_acento(texto))
    evs = _eventos_jsonld(t)
    ev = None
    if evs:
        fim = c.sem_acento(urllib.parse.unquote(url))
        evs.sort(key=lambda e: -sum(w in fim for w in re.findall(r"[a-z0-9]{3,}", c.sem_acento(str(e["name"])))))
        if len({(str(e["name"]), str(e["startDate"])[:10]) for e in evs}) == 1 or len(evs) <= 3:
            ev = evs[0]
    if re.search(r"/(?:resultados?|results?|ranking|classifica\w*)(?:/|$)", urllib.parse.urlsplit(url).path, re.I):
        return None
    nome = ajustar_nome(_nome(t, url, ev), url)
    if not nome:
        return None
    alvo = re.sub(r"\s+", " ", c.sem_acento(nome))
    ini = plano.find(alvo[:40])
    # o título da página vem antes do menu; a segunda aparição costuma ser a do conteúdo
    seg = plano.find(alvo[:40], ini + 1) if ini >= 0 else -1
    corpo = plano[seg if 0 <= seg < 6000 else max(ini, 0):][:9000]

    # data
    dia, certeza = None, 0
    if ev:
        m = re.match(r"(20\d{2})-(\d{2})-(\d{2})", str(ev["startDate"]))
        if m:
            try:
                dia, certeza = date(*map(int, m.groups())), 3
            except ValueError:
                pass
    votos = Counter()
    for i, m in enumerate(RE_DATA.finditer(corpo)):
        d = _data(m)
        if not d:
            continue
        antes = corpo[max(0, m.start() - 45):m.start()]
        peso = 1.0 + (2.0 if i == 0 else 0) + (3 if re.search(
            r"(?:\bdata(?: do evento| da prova)?|\bdia|quando|largada|realiza\w*|acontec\w*|evento|domingo|sabado|sera)\W*(?:\w+\W+){0,2}$", antes) else 0)
        if RE_OUTRA_DATA.search(antes[-38:]):
            peso = 0.2
        if re.match(r"\s*(?:as|a)\s*\d{1,2}[:h]\d{2}\s*(?:a|ate)\b", corpo[m.end():m.end() + 25]):
            peso *= 0.5
        votos[d] += peso
    # "Data: 19/12" ou "Data e hora: 19/12 | 7:00" sem o ano: a próxima vez que esse dia chega
    if not votos:
        hoje = c.hoje_brasil()
        for m in re.finditer(r"\b(?:data(?: e hora| do evento| da prova)?|dia|quando)\s*:?\s*(?:\w+,\s*)?(\d{1,2})\s*/\s*(\d{1,2})(?!\s*/\s*\d)\b", corpo[:5000]):
            try:
                d = date(hoje.year, int(m.group(2)), int(m.group(1)))
            except ValueError:
                continue
            if d < hoje:
                d = date(hoje.year + 1, d.month, d.day)
            votos[d] += 3
    if not dia and votos:
        dia, v = votos.most_common(1)[0]
        resto = [x for d, x in votos.items() if d != dia]
        certeza = 2 if v >= 3 and (not resto or v >= 1.5 * max(resto)) else 1
    elif dia and votos and dia not in votos and max(votos.values()) >= 4:
        certeza = 1  # o dado estruturado diz uma data e o texto diz outra
    if not dia or certeza < 2:
        return None

    # cidade
    cidade = uf = None
    lugar = ev.get("location") if ev else None
    if isinstance(lugar, list):
        lugar = lugar[0] if lugar else None
    if isinstance(lugar, dict):
        e = lugar.get("address")
        if isinstance(e, dict):
            loc, reg = str(e.get("addressLocality") or ""), str(e.get("addressRegion") or "").strip()
            reg = reg.upper() if len(reg) == 2 else NOMES_UF.get(c.sem_acento(reg))
            if reg is None:
                m = re.search(r"\b([A-Z]{2})\b", loc)
                reg = m.group(1) if m else None
            loc = re.split(r"\s*[-/,]\s*", loc)[0]
            if (c.sem_acento(loc), reg) in cidades:
                cidade, uf = c.sem_acento(loc), reg
    # endereço em texto corrido dentro do dado estruturado ("Rua X, 10 - Bairro, Americana - SP")
    escrito = re.sub(r"\s+", " ", c.sem_acento(json.dumps(lugar, ensure_ascii=False))) if lugar else ""
    for trecho in ([] if cidade else [escrito, corpo[:7000]]):
        pad = re.compile(r"([a-z][a-z' \-]{2,40}?)\s*(?:[-/,(|–]|\be?m?\b)\s*\(?(" + "|".join(sorted(NOMES_UF, key=len, reverse=True)) + "|" +
                         "|".join(u.lower() for u in c.UFS) + r")\b(?! ?[a-z]*@)")
        votos_c = Counter()
        for i, m in enumerate(pad.finditer(trecho)):
            u = m.group(2)
            u = u.upper() if len(u) == 2 else NOMES_UF[u]
            pal = m.group(1).strip(" -'").split()
            for j in range(max(0, len(pal) - 6), len(pal)):  # o maior final que é nome de município
                if (" ".join(pal[j:]), u) in cidades:
                    votos_c[(" ".join(pal[j:]), u)] += 1 + (1.5 if not votos_c else 0)
                    break
        ordem = votos_c.most_common(2)
        if ordem and (len(ordem) == 1 or ordem[1][1] < ordem[0][1]):
            cidade, uf = ordem[0][0]
            break
    if not cidade:
        return None

    # distâncias: as que aparecem no nome ou mais de uma vez
    cont = Counter()
    for m in re.finditer(r"(?<![\d.,/])(\d{1,3}(?:[.,]\d{1,3})?)\s?k(?:m|ms|m's)?\b(?!/h)", alvo + " | " + alvo + " | " + corpo):
        v = float(m.group(1).replace(",", "."))
        if 1 <= v <= 250:
            cont[v] += 1
    # listas como "6 / 3 km", "5, 10 e 21 km" ou "Percurso: 10k e 5k"
    for m in RE_LISTA_KM.finditer(alvo + " | " + corpo[:6000]):
        for x in re.findall(r"\d{1,3}(?:[.,]\d{1,3})?", m.group(0)):
            v = float(x.replace(",", "."))
            if 1 <= v <= 250:
                cont[v] += 2
    if re.search(r"\bmeia maratona\b", alvo):
        cont[21.0] += 2
    km = sorted([v for v, n in cont.items() if n >= 2], reverse=True)[:8] or sorted(cont, reverse=True)[:4]
    return {"nome": nome, "data": dia.isoformat(), "cidade": cidade, "uf": uf, "km": km, "_plano": plano}


def formato(url):
    """Formato do endereço: site, nº de partes, 1ª parte e parâmetros. Provas do mesmo site têm o mesmo."""
    p = urllib.parse.urlsplit(url)
    partes = [x for x in p.path.split("/") if x]
    chaves = tuple(sorted(k for k, _ in urllib.parse.parse_qsl(p.query) if not k.startswith("utm")))
    return (len(partes), partes[0].lower() if len(partes) > 1 else "", partes[-1].lower() if chaves and partes else "", chaves)


def limpar_url(u):
    """Sem rastreadores (utm...), sem #."""
    p = urllib.parse.urlsplit(u)
    q = [(k, v) for k, v in urllib.parse.parse_qsl(p.query) if not re.match(r"utm|fbclid|gclid|ref$", k)]
    return urllib.parse.urlunsplit((p.scheme, p.netloc.lower(), p.path, urllib.parse.urlencode(q), ""))


def mesma(u):
    """Chave para comparar endereços (http/https, www e barra final não importam; nas grandes
    plataformas o número do evento no fim do endereço basta)."""
    p = urllib.parse.urlsplit(limpar_url(u))
    num = re.search(r"[-_/](\d{5,9})/?$", p.path)
    if num:
        return re.sub(r"^www\.", "", p.netloc) + "#" + num.group(1)
    return re.sub(r"^www\.", "", p.netloc) + urllib.parse.unquote(p.path).rstrip("/").lower() + "?" + p.query.lower()


# ---------- busca nos sites ----------
# Páginas de lista das plataformas grandes (a página inicial delas mostra poucos eventos)
_BUSCAS = ("corrida", "corrida de rua", "run", "caminhada", "trail", "maratona", "night run")
LISTAS = {
    "www.sympla.com.br": [f"https://www.sympla.com.br/eventos?s={urllib.parse.quote(q)}&page={n}"
                          for q in _BUSCAS for n in range(1, 9)],
    # o filtro por estado do Ticket Sports não funciona pelo endereço; as listas por
    # modalidade crescem com o botão "Carregar mais eventos" (20 por clique)
    "www.ticketsports.com.br": [f"https://www.ticketsports.com.br/calendario/search/{t}"
                                for t in ("corrida-de-rua", "trail-run", "night-run", "caminhada")],
}
CLIQUES_MAIS = 70          # "carregar mais" em cada lista das plataformas grandes
MAX_POR_PLATAFORMA = 350   # páginas novas por rodada nas plataformas grandes
SEM_CALENDARIO = re.compile(r"instagram|facebook|google|linktr|whatsapp|wa\.me|youtube|bit\.ly|gov\.br|corridasbr|forms|canva|"
                            r"mercadolivre|shopee|drive|docs\.")
RE_LISTA = re.compile(r"calend|event|corrida|prova|proxim|inscri|agenda")
RE_NAO_LISTA = re.compile(r"result|login|cadastr|contato|sobre|politica|termo|carrinho|conta|regulament|galeria|foto|loja|blog|"
                          r"noticia|ranking|certificad|organizador|senha|whats|suporte|ajuda|faq")


def palavras(nome):
    return {w for w in re.findall(r"[a-z0-9]{3,}", c.sem_acento(nome)) if w not in c.PALAVRAS_GENERICAS
            and not re.fullmatch(r"20\d\d|\d{1,3}k?m?", w)}


def repetida(a, b):
    """Mesma prova em dois sites: mesma cidade, data igual (ou um dia de diferença) e nome parecido."""
    if abs((date.fromisoformat(a["data"]) - date.fromisoformat(b["data"])).days) > 1:
        return False
    pa, pb = palavras(a["nome"]), palavras(b["nome"])
    comum = len(pa & pb)
    if a["uf"] != b["uf"]:
        return False  # circuitos têm etapas no mesmo dia em estados diferentes
    if c.sem_acento(a["cidade"]) != c.sem_acento(b["cidade"]):  # cidade vizinha: só com nome quase igual
        return comum >= 2 and comum >= 0.75 * min(len(pa), len(pb))
    # nomes escritos juntos ou separados ("OuroXtrem" e "Ouro Xtrem - Corrida de Obstáculos")
    ja, jb = re.sub(r"[^a-z0-9]", "", c.sem_acento(a["nome"])), re.sub(r"[^a-z0-9]", "", c.sem_acento(b["nome"]))
    curto = min((ja, jb), key=len)
    if len(curto) >= 6 and curto in (jb if curto == ja else ja):
        return True
    if not pa or not pb:
        return a["data"] == b["data"]  # nomes genéricos ("1ª Corrida de Rua"): na dúvida, é a mesma
    return comum >= 1 and comum >= 0.4 * min(len(pa), len(pb))


def e_corrida(nome, plano, km):
    alvo = c.sem_acento(nome)
    if RE_OUTRO_ESPORTE.search(alvo):
        return False
    if RE_CORRIDA.search(alvo):
        return True
    return bool(km) and len(re.findall(r"\bcorrida|corredor|atleta", plano[:9000])) >= 3


class Leitor:
    """Baixa a página; se vier vazia (montada com JavaScript), abre no navegador do crawler."""

    def __init__(self, vagas):
        self.nav, self.vagas, self.com_js, self.sem_ganho = None, vagas, False, 0

    def __call__(self, url):
        t = ""
        if not self.com_js:
            t = c.baixar(url)
            if len(_texto(t)) >= 700 or _eventos_jsonld(t) or self.sem_ganho >= 3:
                return t, c.URL_FINAL.get(url, url)
        if not self._navegador():
            return t or c.baixar(url), url
        t2, final = self.nav.abrir(url)
        return self._decidir(t, t2, final)

    def _navegador(self):
        """Abre o navegador do crawler na primeira vez. False se ele não estiver instalado."""
        if self.nav is None:
            try:
                import crawler
            except ImportError:
                self.sem_ganho = 99
                return False
            self.vagas.acquire()
            try:
                self.nav = crawler.Navegador().__enter__()
            except Exception:
                self.vagas.release()
                raise
        return True

    def lista(self, url):
        """Página de lista de eventos: sempre no navegador, clicando em "carregar mais"."""
        if not self._navegador():
            return c.baixar(url), url
        return self.nav.abrir(url, mais=CLIQUES_MAIS)

    def _decidir(self, t, t2, final):
        if len(_texto(t2)) > len(_texto(t)) + 200:
            self.com_js, self.sem_ganho = True, 0
            return t2, final
        self.sem_ganho += 1
        return t or t2, final

    def fechar(self):
        if self.nav is not None:
            self.nav.__exit__()
            self.vagas.release()


def links(t, base):
    host = re.sub(r"^www\.", "", urllib.parse.urlsplit(base).netloc.lower())
    vistos = {}
    t = t.replace("\\/", "/")
    achados = re.findall(r"<a\b[^>]*?href=[\"']([^\"'#]+)[^>]*>(.*?)</a>", t, re.S | re.I)
    achados += [(u, "") for u in re.findall(r"(?:onclick|data-href|data-url)=[\"'][^\"'>]*?[\"']?((?:https?://|/)[^\"'\s)]+)", t)]
    for href, rotulo in achados:
        try:
            u = limpar_url(urllib.parse.urljoin(base, html.unescape(href).strip()))
        except ValueError:
            continue
        if u.startswith("http") and re.sub(r"^www\.", "", urllib.parse.urlsplit(u).netloc) == host:
            vistos.setdefault(u, c.sem_acento(re.sub(r"<[^>]+>", " ", rotulo))[:80])
    return vistos


def do_mapa(raiz):
    """Endereços do sitemap, se o site publica um."""
    urls, fila, lidos = [], [raiz + "/sitemap.xml"], 0
    robos = c._robots.get(raiz)
    fila = list((robos.site_maps() if robos else None) or []) + fila
    while fila and lidos < 5:
        u = fila.pop(0)
        lidos += 1
        try:
            if not c.permitido(u):
                continue
            c.esperar(urllib.parse.urlsplit(u).netloc)
            req = urllib.request.Request(u, headers={"User-Agent": c.USER_AGENT})
            with urllib.request.urlopen(req, timeout=40) as r:
                t = r.read(8_000_000).decode("utf-8", "replace")
        except Exception:
            continue
        locs = [html.unescape(x.strip()) for x in re.findall(r"<loc>\s*(?:<!\[CDATA\[)?([^<\]]+)", t)]
        if "<sitemapindex" in t:
            fila = [x for x in locs if re.search(r"event|corrid|prova|product", x)][:4] + fila
        else:
            urls += locs
    return urls


def procurar_no_site(host, conhecidas, cache, cidades, fim, vagas):
    """(eventos novos, estado do site)"""
    hoje = c.hoje_brasil()
    raiz = "{0.scheme}://{0.netloc}".format(urllib.parse.urlsplit(conhecidas[0]["site"]))
    ler, estado = Leitor(vagas), {"visto": hoje.isoformat(), "versao": VERSAO}
    lidas = {}
    try:
        if not c.permitido(raiz + "/"):
            estado["motivo"] = "robots"
            return lidas, estado
        # 1. teste com provas que já conhecemos
        certo = errado = 0
        for p in conhecidas[:TESTES * 2]:
            if time.monotonic() > fim:
                return None
            # depois de TESTES provas, só continua testando se ficou na dúvida
            if certo + errado >= TESTES and (certo + errado >= TESTES * 2 or errado == 0 or certo / (certo + errado) < 0.6):
                break
            try:
                t, final = ler(p["site"])
                r = ler_evento(t, p["site"], cidades)
            except Exception:
                continue
            if r:
                ok = r["data"] == p["data"] and (r["cidade"], r["uf"]) == (c.sem_acento(p["cidade"]), p["uf"])
                certo, errado = certo + ok, errado + (not ok)
        estado["teste"] = [certo, errado]
        if not certo or certo / (certo + errado) < ACERTO_MINIMO:
            estado["motivo"] = "leitor não confiável aqui"
            return lidas, estado
        # 2. páginas de calendário e sitemap
        formatos = {formato(limpar_url(p["site"])) for p in conhecidas}
        ja = {mesma(p["site"]) for p in conhecidas}
        listas = LISTAS.get(host, [])
        cand, outras, abertas = {}, [raiz + "/"] + listas, set()
        while outras and len(abertas) < 5 + len(listas) and time.monotonic() < fim:
            u = outras.pop(0)
            if u in abertas:
                continue
            abertas.add(u)
            try:
                t, base = ler.lista(u) if u in listas else ler(u)
            except Exception:
                continue
            for l, rot in links(t, base).items():
                if formato(l) in formatos and not RE_NAO_LISTA.search(c.sem_acento(urllib.parse.urlsplit(l).path)):
                    cand.setdefault(mesma(l), l)
                elif not listas and (RE_LISTA.search(rot + " " + c.sem_acento(urllib.parse.urlsplit(l).path))
                      and not RE_NAO_LISTA.search(rot + " " + c.sem_acento(l)) and l not in outras
                      and urllib.parse.urlsplit(l).path.count("/") <= 2):
                    outras.append(l)
        mapa = []
        try:
            mapa = [] if listas else do_mapa(raiz)
        except Exception:
            pass
        for l in reversed(mapa):  # os mais novos costumam vir no fim
            if l.startswith("http") and formato(limpar_url(l)) in formatos:
                cand.setdefault(mesma(l), limpar_url(l))
        novas = [(k, u) for k, u in cand.items() if k not in ja]
        estado["links"] = [len(cand), len(novas)]
        # 3. abre as que ainda não vimos (as recusadas não são abertas de novo tão cedo)
        n = 0
        for k, u in novas:
            velho = cache.get(k)
            if velho and velho.get("versao") == VERSAO and (hoje - date.fromisoformat(velho["visto"])).days < (
                    10 if velho.get("prova") else 45 if velho.get("fora") else 12):
                lidas[k] = velho
                continue
            ano = re.search(r"20[12]\d", u)
            if ano and int(ano.group(0)) < hoje.year:
                continue
            if n >= (MAX_POR_PLATAFORMA if listas else MAX_POR_SITE) or time.monotonic() > fim:
                break
            n += 1
            item = {"url": u, "visto": hoje.isoformat(), "versao": VERSAO}
            try:
                t, final = ler(u)
                r = ler_evento(t, u, cidades)
            except PermissionError:
                item["fora"] = "robots"
            except Exception as e:
                item["erro"] = type(e).__name__
            else:
                if not r:
                    item["motivo"] = "dados pouco claros"
                elif not hoje <= date.fromisoformat(r["data"]) <= hoje + timedelta(days=FUTURO_MAXIMO):
                    item["fora"] = "data " + r["data"]
                elif not e_corrida(r["nome"], r["_plano"], r["km"]):
                    item["fora"] = "outro esporte: " + r["nome"][:60]
                else:
                    r.pop("_plano")
                    item["prova"] = r
            lidas[k] = item
        estado["abertas"] = n
    finally:
        ler.fechar()
    return lidas, estado


# ---------- running.life: calendário aberto, com os dados estruturados em cada página ----------
RL = "https://running.life"
RL_PAGINAS = 30        # páginas de lista (20 provas cada) por estado
RL_ABRIR = 300         # páginas de prova abertas por rodada (para achar o link da inscrição)
RL_FORA = re.compile(r"running\.life|walking\.life|gotrail|openstreetmap|instagram|facebook|youtube|strava|google|"
                     r"whatsapp|wa\.me|twitter|x\.com|tiktok|apple\.com|linkedin")


def _km_texto(t):
    t = c.sem_acento(t)
    km = {float(x.replace(",", ".")) for x in re.findall(r"(?<![\d.,])(\d{1,3}(?:[.,]\d)?)\s?k(?:m|ms)?\b", t)}
    for m in RE_LISTA_KM.finditer(t):
        km |= {float(x.replace(",", ".")) for x in re.findall(r"\d{1,3}(?:[.,]\d{1,3})?", m.group(0))}
    if re.search(r"\bmeia(?: maratona)?\b", t):
        km.add(21.0)
    if re.search(r"(?<!meia )\bmaratona\b(?! de revezamento)", t) and not re.search(r"\bmeia maratona\b", t):
        km.add(42.0)
    return sorted((k for k in km if 1 <= k <= 250), reverse=True)[:6]


def running_life(cidades, cache, fim):
    """Provas do calendário do running.life (um estado por vez). {chave: item} como os outros sites."""
    hoje = c.hoje_brasil()
    lidas, abrir = {}, []
    if not c.permitido(RL + "/calendario-corridas/brasil/sao-paulo"):
        return lidas
    for nome_uf, uf in NOMES_UF.items():
        slug = nome_uf.replace(" ", "-")
        for n in range(1, RL_PAGINAS + 1):
            if time.monotonic() > fim:
                break
            url = f"{RL}/calendario-corridas/brasil/{slug}" + (f"?page={n}" if n > 1 else "")
            try:
                t = c.baixar(url)
            except Exception:
                break
            evs = [e for e in _eventos_jsonld(t) if "/event/" in str(e.get("url", ""))]
            if not evs:
                break
            longe = 0
            for e in evs:
                u = str(e["url"]).split("?")[0]
                k = "running.life#" + u.rstrip("/").split("/event/", 1)[1]
                dia = str(e.get("startDate"))[:10]
                end = (e.get("location") or {}).get("address") or {}
                cid = c.sem_acento(re.split(r"\s*[-/,]\s*", str(end.get("addressLocality") or ""))[0])
                if uf == "DF":
                    cid = "brasilia"  # Planaltina, Lago Norte etc. são regiões de Brasília
                nome = _limpar_nome(str(e["name"]))
                texto = nome + " " + str(e.get("description") or "")
                if not re.fullmatch(r"20\d\d-\d\d-\d\d", dia) or not hoje.isoformat() <= dia:
                    continue
                if dia > (hoje + timedelta(days=FUTURO_MAXIMO)).isoformat():
                    longe += 1
                    continue
                item = {"url": u, "visto": hoje.isoformat(), "versao": VERSAO}
                if (cid, uf) not in cidades:
                    item["motivo"] = "cidade"
                elif RE_OUTRO_ESPORTE.search(c.sem_acento(nome)) or not RE_CORRIDA.search(c.sem_acento(texto)):
                    item["fora"] = "outro esporte: " + nome[:60]
                else:
                    item["prova"] = {"nome": nome, "data": dia, "cidade": cid, "uf": uf, "km": _km_texto(texto)}
                    velho = cache.get(k) or {}
                    if velho.get("site") and (hoje - date.fromisoformat(velho["visto"])).days < 20:
                        item["site"], item["visto"] = velho["site"], velho["visto"]
                    else:
                        abrir.append(k)
                lidas[k] = item
            if longe == len(evs):
                break  # o resto da lista é para depois do limite de datas
    # página de cada prova: o link da inscrição oficial
    for k in abrir[:RL_ABRIR]:
        if time.monotonic() > fim:
            break
        item = lidas[k]
        try:
            t = c.baixar(item["url"])
        except Exception:
            continue
        fora = [u for u in re.findall(r"href=\"(https?://[^\"]+)\"", html.unescape(t)) if not RL_FORA.search(u)]
        if fora:
            item["site"] = limpar_url(fora[0])
        item["visto"] = hoje.isoformat()
    return lidas


def trecho_final(u):
    p = urllib.parse.urlsplit(limpar_url(u))
    q = urllib.parse.parse_qsl(p.query)
    return (q[0][1] if q else p.path.rstrip("/").rsplit("/", 1)[-1]).lower()


def juntar(provas, tabela, nomes_cidades):
    """Acrescenta à lista do CorridasBR as provas descobertas que não estão nela. Chamado pelo coletar.py."""
    try:
        eventos = json.loads(CACHE.read_text(encoding="utf-8"))["eventos"]
    except (OSError, ValueError, KeyError):
        return 0
    hoje = c.hoje_brasil().isoformat()
    nomes = {(c.sem_acento(p["cidade"]), p["uf"]): p["cidade"] for p in provas}
    por_trecho = {trecho_final(p["site"]): p for p in provas if p.get("site") and len(trecho_final(p["site"])) >= 12
                  and "-" in trecho_final(p["site"])}
    ja = {mesma(p["site"]) for p in provas if p.get("site")}
    n = 0
    for k, item in sorted(eventos.items()):
        e = item.get("prova")
        if not e or e["data"] < hoje or k in ja or (item.get("site") and mesma(item["site"]) in ja):
            continue
        e = {**e, "nome": ajustar_nome(e["nome"], item["url"])}
        km = e.get("km") or []
        so_caminhada = re.search(r"caminhad", c.sem_acento(e["nome"])) and not re.search(
            r"corrid|corre|run|maraton|trail|rustica|pedestre", c.sem_acento(e["nome"])) and not km
        if so_caminhada:
            continue  # passeio a pé sem corrida
        if c.sem_acento(e["nome"]).strip() == e["cidade"]:
            e["nome"] = ajustar_nome("", item["url"])  # o título era só a cidade
        # esporte de outro tipo, página de resultados ou só distâncias de ciclismo
        if (not e["nome"] or RE_OUTRO_ESPORTE.search(c.sem_acento(e["nome"]))
                or (not k.startswith("running.life#")  # no calendário, a descrição já foi conferida
                    and not RE_CORRIDA.search(c.sem_acento(e["nome"] + " " + urllib.parse.unquote(trecho_final(item["url"])).replace("-", " "))))
                or re.search(r"/(?:resultados?|results?|ranking)(?:/|$)", item["url"], re.I)
                or (km and min(km) > 50 and not re.search(r"ultra|trail|corrida|run|maraton", c.sem_acento(e["nome"])))):
            continue
        nova = {"nome": e["nome"], "data": e["data"], "uf": e["uf"],
                "cidade": nomes.get((e["cidade"], e["uf"])) or nomes_cidades.get((e["cidade"], e["uf"]), e["cidade"].title())}
        # a mesma prova em outro endereço do mesmo organizador: vale a cidade que ele publica
        igual = por_trecho.get(trecho_final(item["url"]))
        if igual and igual["data"] == nova["data"]:
            if (c.sem_acento(igual["cidade"]), igual["uf"]) != (e["cidade"], e["uf"]):
                igual["cidade"], igual["uf"] = nova["cidade"], nova["uf"]
                igual["lat"], igual["lon"] = tabela.get((e["cidade"], e["uf"]), (None, None))
            continue
        if any(repetida(nova, p) for p in provas):
            continue
        nova = {"id": f"{e['uf'].lower()}-x{hashlib.md5(k.encode()).hexdigest()[:8]}", **nova,
                "distancias": "/".join(f"{x:g}".replace(".", ",") for x in km) + ("km" if km else ""),
                "km": km, "faixas": c.faixas(km), "link": item["url"], "site": item.get("site") or item["url"], "origem": "site"}
        lat_lon = tabela.get((e["cidade"], e["uf"]))
        nova["lat"], nova["lon"] = lat_lon if lat_lon else (None, None)
        provas.append(nova)
        ja.add(mesma(nova["site"]))
        n += 1
    return n


def main():
    args = dict(a.lstrip("-").split("=", 1) if "=" in a else (a.lstrip("-"), "1") for a in sys.argv[1:])
    inicio = time.monotonic()
    fim = inicio + float(args.get("minutos", 40)) * 60
    provas = [p for p in json.loads(c.SAIDA.read_text(encoding="utf-8"))["provas"]
              if p.get("site") and not p.get("origem")]
    cidades = c.carregar_coordenadas()
    try:
        velho = json.loads(CACHE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        velho = {}
    eventos, sites = velho.get("eventos", {}), velho.get("sites", {})
    hoje = c.hoje_brasil()
    por_host = defaultdict(list)
    for p in sorted(provas, key=lambda p: (p.get("realizada", False), p["data"])):
        por_host[urllib.parse.urlsplit(p["site"]).netloc.lower()].append(p)
    fila = []
    for h, l in por_host.items():
        if SEM_CALENDARIO.search(h) or (args.get("site") and args["site"] not in h):
            continue
        s = sites.get(h)
        if s and not args.get("site") and s.get("versao") == VERSAO and s.get("motivo") and (
                hoje - date.fromisoformat(s["visto"])).days < 10:
            continue  # site que não passou no teste: tenta de novo em 10 dias
        fila.append((h, l))
    # quem tem mais provas primeiro
    fila.sort(key=lambda x: -len(x[1]))
    print(f"Descobridor: {len(fila)} sites para olhar.", flush=True)
    vagas, trava = threading.Semaphore(4), threading.Lock()

    def um(h, l):
        try:
            r = procurar_no_site(h, l, eventos, cidades, fim, vagas)
        except Exception as e:
            print(f"  {h}: {type(e).__name__} {str(e)[:80]}", flush=True)
            return
        if not r:
            return
        lidas, estado = r
        with trava:
            sites[h] = estado
            eventos.update(lidas)
            boas = sum(1 for x in lidas.values() if x.get("prova"))
            print(f"  {h}: teste {estado.get('teste')} links {estado.get('links')} provas {boas} {estado.get('motivo', '')}", flush=True)
    def calendario():
        if args.get("site") and args["site"] not in "running.life":
            return
        try:
            lidas = running_life(cidades, eventos, fim)
        except Exception as e:
            print(f"  running.life: {type(e).__name__} {str(e)[:80]}", flush=True)
            return
        with trava:
            eventos.update(lidas)
            print(f"  running.life: provas {sum(1 for x in lidas.values() if x.get('prova'))}, "
                  f"com link da inscrição {sum(1 for x in lidas.values() if x.get('site'))}", flush=True)
    with ThreadPoolExecutor(20) as ex:
        for f in [ex.submit(calendario)] + [ex.submit(um, h, l) for h, l in fila]:
            f.result()
    corte = (hoje - timedelta(days=60)).isoformat()
    eventos = {k: v for k, v in eventos.items() if v["visto"] >= corte and (v.get("prova") or {"data": "9"})["data"] >= hoje.isoformat()}
    CACHE.write_text(json.dumps({"sites": sites, "eventos": eventos}, ensure_ascii=False, sort_keys=True,
                                separators=(",", ":")).replace('},"', '},\n"'), encoding="utf-8")
    print(f"Pronto em {(time.monotonic() - inicio) / 60:.0f} min: "
          f"{sum(1 for v in eventos.values() if v.get('prova'))} provas lidas nos sites.", flush=True)


if __name__ == "__main__":
    main()
