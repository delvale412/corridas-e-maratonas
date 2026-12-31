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
import difflib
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
VERSAO = 3            # aumente quando o leitor mudar, para reler tudo
MAX_POR_SITE = 150    # páginas novas por site em cada rodada
TESTES = 10           # provas conhecidas lidas para testar cada site
ACERTO_MINIMO = 0.75  # as datas do calendário também erram: um ou outro desencontro é normal
ACERTO_PLATAFORMA = 0.6  # Sympla e Ticket Sports publicam os dados num formato fixo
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
# "Domingo, 10 de janeiro às 05:00", "10 JANEIRO ÀS 08:00": dia e hora sem o ano
RE_DATA_SEM_ANO = re.compile(r"\b(\d{1,2})\s*(?:de\s+)?(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)"
                             r"\s*(?:,|-|\|)?\s*(?:as|a partir das)\s*\d{1,2}\s*(?:h|:)")
RE_OUTRA_DATA = re.compile(r"inscri\w*|retirad\w*|entrega\w*|lote\w*|\bate\b|encerr\w*|publicad\w*|atualizad\w*|"
                           r"nascid\w*|nasciment\w*|vendas?|vencim\w*|a partir|valid\w*|pagament\w*|prazo|kits?")
RE_LISTA_KM = re.compile(r"(?<![\d.,/:])\d{1,3}(?:[.,]\d)?\s?k?m?(?:\s*(?:/|,|\be\b|-)\s*\d{1,3}(?:[.,]\d)?\s?k?m?)+\s?k(?:m|ms)?\b(?!/h)")
RE_CORRIDA = re.compile(r"corrid|corre\b|correr|correndo|wings for life|run\b|run\d|runn|\bruns\b|maraton|trail|caminhad|rustic|\d+ ?km?\b|milhas|pedestre|longao|treinao|"
                        r"sao silvestre|volta d|\brace\b|ultra")
RE_OUTRO_ESPORTE = re.compile(r"\bxc[mo]\b|lancamento|livro|sensorial|weekend|\btour\b|trilha guiada|caminhada ecologica|mountain bike|gravel|murph\b|dance|\btreino\b|aulao|\baulas?\b|atelie|avaliac|biomecan|seminar|\bbike|bicicl|cicl(?:ismo|istic|otur)|pedal|\bmtb\b|biathl|natac|travessia(?! torres)|"
                              r"aquatic|swim|\bbar \d|maratona \| ?\w+ dia|\bsup\b|canoa|remo\b|futebol|futevol|volei|beach tennis|\btenis\b|crossfit|hyrox|jiu|judo|karate|"
                              r"muay|\bmma\b|boxe|motocross|enduro|rally|\bmoto|off.?road 4|jeep|cavalgad|xadrez|skate|patins|surf|"
                              r"congresso|curso\b|workshop|palestra|(?<!corrida )\bshow\b|festival de (?!corrida)|camping|excurs|passeio|"
                              r"teste\b|ingresso teste|vestibular|dancas?\b|yoga|palpite|bolao|corrida maluca|carrinho|kart|"
                              r"orientacao|desafio virtual|corrida virtual|virtual run|\bvirtual\b|online|"
                              r"comedy|comedia|stand.?up|humorista|watch party|blogueiras|biblica|coloquio|simposio|registro federativo|filiacao")


# triatlo, duatlo e aquatlo (nado, bike e corrida) entram; treino, curso e prova virtual deles não
RE_TRIATLO = re.compile(r"triat|triath|triatl|duat(?:h|l)|duath|aquat(?:h|l)|aquarun|swim ?(?:and|&|e)? ?run|iron ?man|ironkids|\b70\.3\b|\btri ?day\b|trijipa")
RE_NAO_PROVA = re.compile(r"lancamento|livro|\btreino|treinao|aulao|\baulas?\b|avaliac|biomecan|curso\b|workshop|palestra|seminar|congresso|"
                          r"\bcamp\b|camping|teste\b|virtual|online|assessoria|consultoria|passeio|\bloja\b|camiseta|registro federativo|filiacao")


def outro_esporte(alvo):
    """O nome (sem acento) é de um evento que não é corrida nem triatlo?"""
    if RE_TRIATLO.search(alvo):
        return bool(RE_NAO_PROVA.search(alvo))
    return bool(RE_OUTRO_ESPORTE.search(alvo))


def outra_categoria(t, nome, km):
    """O Sympla diz a categoria do evento: teatro, música ou gastronomia com nome de corrida não é prova."""
    m = re.search(r'"eventsCategory"\s*:\s*\{[^{}]*?"name"\s*:\s*"([^"]*)"[^{}]*?"vertical"\s*:\s*"([^"]*)"', t)
    if not m or m.group(2) == "ESPORTIVO":
        return False
    if m.group(1).startswith("religiao") or m.group(2) == "ENTRETENIMENTO":
        return not km
    return not re.search(r"corr[ei]|run|maraton|trail|rustica", c.sem_acento(nome))  # "outro": passeio a pé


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


def _nome(t, url, evento, fixas=frozenset()):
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
    opcoes = [o for o in opcoes if 5 <= len(o) and not re.match(r"(?i)kit\b", o) and not (m and so(o) in (m, m + "combr", m + "com")) and not re.fullmatch(
        r"(?i)(?:eventos?|inscri\w+|detalhes.*|home|in[ií]cio|p[aá]gina.*|sobre.*|regulamento|corridas?|calend[aá]rio.*|informa\w+.*|"
        r"menu|login.*|entrar|cadastr\w+.*|minha conta|carrinho|resultados?|contato|fale conosco|percurso.*|local.*|data.*|"
        r"page not found.*|p[aá]gina n[aã]o encontrada.*|erro.*|404.*|pol[ií]ticas?.*|fale com.*|termos.*|privacidade.*|"
        r"ajuda|suporte|compartilhe.*|ingressos?|organizador.*|ver mais|saiba mais|o evento j[aá] encerrou.*|nenhum evento.*|carregando.*|"
        r"buscando evento.*|.*pol[ií]ticas? de (?:uso|privacidade).*)", o) and c.sem_acento(o) not in fixas]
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


_NOMES_UF_LONGOS = sorted(NOMES_UF, key=len, reverse=True)
RE_UF = re.compile(r"[-/,(|–]\s*\(?(?:(" + "|".join(_NOMES_UF_LONGOS) + r")|(" + "|".join(u.lower() for u in c.UFS) + r"))\b(?! ?[a-z]*@)")
RE_CIDADE_UF = re.compile(r"\s*[-/,(|–]\s*\(?(?:" + "|".join(u.lower() for u in c.UFS) + r")\b")


def cidades_no_texto(trecho, cidades):
    """Counter {(cidade, UF): votos} das cidades escritas junto do estado ("Ji-Paraná - RO", "São Paulo, SP")."""
    votos = Counter()
    for m in RE_UF.finditer(trecho):
        if m.group(1) and RE_CIDADE_UF.match(trecho, m.end()):
            continue  # "Vila X, São Paulo, SP": aqui São Paulo é a cidade, não o estado
        uf = NOMES_UF[m.group(1)] if m.group(1) else m.group(2).upper()
        antes = re.search(r"[a-z][a-z' \-]*$", trecho[max(0, m.start() - 60):m.start()].rstrip())
        pal = antes.group(0).strip(" -'").split() if antes else []
        for j in range(max(0, len(pal) - 6), len(pal)):  # o maior final que é nome de município
            nome = " ".join(pal[j:])
            achou = next((n for n in (nome, nome.replace(" ", "-")) if (n, uf) in cidades), None)
            if achou:
                votos[(achou, uf)] += 1 + (1.5 if not votos else 0)
                break
    return votos


def cidade_sozinha(texto, cidades):
    """Último recurso: uma linha do começo da página só com o nome de um município que não se
    repete em outro estado (ou de uma capital)."""
    ufs = _ufs_da_cidade(cidades)
    for linha in texto[:4000].split("\n"):
        n = c.sem_acento(re.sub(r"^\s*(?:cidade|local)\s*:?\s*", "", linha, flags=re.I)).strip(" -|.,")
        if len(n) >= 5 and n in ufs and (len(ufs[n]) == 1 or n in CAPITAIS):
            return n, CAPITAIS.get(n) or ufs[n][0]
    return None


CAPITAIS = {"rio branco": "AC", "maceio": "AL", "manaus": "AM", "macapa": "AP", "salvador": "BA", "fortaleza": "CE", "brasilia": "DF",
            "vitoria": "ES", "goiania": "GO", "sao luis": "MA", "belo horizonte": "MG", "campo grande": "MS", "cuiaba": "MT", "belem": "PA",
            "joao pessoa": "PB", "recife": "PE", "teresina": "PI", "curitiba": "PR", "rio de janeiro": "RJ", "natal": "RN",
            "porto velho": "RO", "boa vista": "RR", "porto alegre": "RS", "florianopolis": "SC", "aracaju": "SE", "sao paulo": "SP",
            "palmas": "TO"}
_ufs_cache = {}


def _ufs_da_cidade(cidades):
    if not _ufs_cache:
        for n, uf in cidades:
            _ufs_cache.setdefault(n, []).append(uf)
    return _ufs_cache


def linhas_fixas(paginas):
    """O que se repete em quase todas as páginas do site (menu, rodapé, "próximos eventos"):
    a cidade da empresa e as datas de outras provas moram aí."""
    if len(paginas) < 4:
        return frozenset()
    cont = Counter()
    for t in paginas:
        cont.update({re.sub(r"\s+", " ", c.sem_acento(x)).strip() for x in _texto(t).split("\n")})
        cont.update({c.sem_acento(_limpar_nome(x)) for x in re.findall(r"<(?:title|h1)[^>]*>(.*?)</(?:title|h1)>", t, re.S | re.I)})
    return frozenset(x for x, n in cont.items() if len(x) >= 4 and n >= 0.7 * len(paginas))


def ler_evento(t, url, cidades, fixas=frozenset(), falta=None):
    """{nome, data, cidade, uf, km, distancias} ou None se algo essencial não estiver claro.
    fixas: linhas que se repetem no site todo (linhas_fixas). falta: lista que recebe o que faltou."""
    falta = [] if falta is None else falta
    texto = _texto(t)
    if fixas:
        texto = "\n".join(x for x in texto.split("\n") if re.sub(r"\s+", " ", c.sem_acento(x)).strip() not in fixas)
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
    nome = ajustar_nome(_nome(t, url, ev, fixas), url)
    if not nome:
        falta.append("nome")
        return None
    alvo = re.sub(r"\s+", " ", c.sem_acento(nome))
    ini = plano.find(alvo[:40])
    # o título da página vem antes do menu; a segunda aparição costuma ser a do conteúdo
    seg = plano.find(alvo[:40], ini + 1) if ini >= 0 else -1
    ini = seg if 0 <= seg < 6000 else max(ini, 0)
    corpo = plano[ini:][:9000]
    # "10 JANEIRO ÀS 08:00 | SÃO PEDRO DO TURVO-SP | 2º Fest Run": às vezes o dia e a cidade vêm antes do nome
    acima = plano[max(0, ini - 90):ini]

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
        ate = re.match(r"\s*,?\s*(?:as\s*\d{1,2}[:h]\d{0,2})?\s*;?\s*ate\s+", corpo[m.end():m.end() + 30])
        outra = RE_DATA.match(corpo, m.end() + ate.end()) if ate else None
        if outra and _data(outra) and (_data(outra) - d).days > 3:
            peso = 0.2  # período longo: é a venda ou um treino que se repete, não o dia da prova
        if re.match(r"\s*(?:as|a)\s*\d{1,2}[:h]\d{2}\s*(?:a|ate)\b", corpo[m.end():m.end() + 25]):
            peso *= 0.5
        if i == 0 and m.start() < len(alvo) + 60 and peso >= 1:
            peso += 2  # logo depois do nome da prova
        votos[d] += peso
    # "Data: 19/12" ou "Data e hora: 19/12 | 7:00" sem o ano: a próxima vez que esse dia chega
    if not votos or max(votos.values()) < 3:
        hoje = c.hoje_brasil()
        for m in re.finditer(r"\b(?:data(?: e hora| do evento| da prova)?|dia|quando)\s*:?\s*(?:\w+,\s*)?(\d{1,2})\s*/\s*(\d{1,2})(?!\s*/\s*\d)\b", corpo[:5000]):
            try:
                d = date(hoje.year, int(m.group(2)), int(m.group(1)))
            except ValueError:
                continue
            if d < hoje:
                d = date(hoje.year + 1, d.month, d.day)
            votos[d] += 3
        if not votos or max(votos.values()) < 3:
            for m in list(RE_DATA_SEM_ANO.finditer(acima)) + list(RE_DATA_SEM_ANO.finditer(corpo[:3000])):
                if RE_OUTRA_DATA.search(m.string[max(0, m.start() - 38):m.start()]):
                    continue
                try:
                    d = date(hoje.year, c.MESES.index(m.group(2)) + 1, int(m.group(1)))
                    d = d if d >= hoje else date(hoje.year + 1, d.month, d.day)
                except ValueError:
                    continue
                semana = re.search(r"(segunda|terca|quarta|quinta|sexta|sabado|domingo)[a-z\-]*\W*$", m.string[max(0, m.start() - 20):m.start()])
                if semana and ("segunda", "terca", "quarta", "quinta", "sexta", "sabado", "domingo").index(semana.group(1)) != d.weekday():
                    continue  # o dia da semana não bate: é de outro ano
                votos[d] += 3
                break
    if not dia and votos:
        dia, v = votos.most_common(1)[0]
        resto = [x for d, x in votos.items() if d != dia]
        certeza = 2 if v >= 3 and (not resto or v >= 1.5 * max(resto)) else 1
    elif dia and votos and dia not in votos and max(votos.values()) >= 4:
        certeza = 1  # o dado estruturado diz uma data e o texto diz outra
    if not dia or certeza < 2:
        falta.append("data")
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
    for trecho in ([] if cidade else [escrito, acima, corpo[:7000]]):
        ordem = cidades_no_texto(trecho, cidades).most_common(2)
        if ordem and (len(ordem) == 1 or ordem[1][1] < ordem[0][1]):
            cidade, uf = ordem[0][0]
            break
    if not cidade:
        achada = cidade_sozinha(texto, cidades)
        cidade, uf = achada if achada else (None, None)
    if not cidade:
        falta.append("cidade")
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


def _rota(p):
    """Sites de uma página só guardam o caminho depois do # ("#/evento/nome-da-prova")."""
    return p.fragment if re.match(r"!?/", p.fragment) else ""


def formato(url):
    """Formato do endereço: site, nº de partes, 1ª parte e parâmetros. Provas do mesmo site têm o mesmo."""
    p = urllib.parse.urlsplit(url)
    partes = [x for x in (p.path + ("/#" + _rota(p) if _rota(p) else "")).split("/") if x]
    chaves = tuple(sorted(k for k, _ in urllib.parse.parse_qsl(p.query) if not k.startswith("utm")))
    return (len(partes), partes[0].lower() if len(partes) > 1 else "", partes[-1].lower() if chaves and partes else "", chaves)


def limpar_url(u):
    """Sem rastreadores (utm...), sem # (a não ser que o # seja o caminho da página)."""
    p = urllib.parse.urlsplit(u)
    q = [(k, v) for k, v in urllib.parse.parse_qsl(p.query) if not re.match(r"utm|fbclid|gclid|ref$", k)]
    return urllib.parse.urlunsplit((p.scheme, p.netloc.lower(), p.path, urllib.parse.urlencode(q), _rota(p)))


def mesma(u):
    """Chave para comparar endereços (http/https, www e barra final não importam; nas grandes
    plataformas o número do evento no fim do endereço basta)."""
    p = urllib.parse.urlsplit(limpar_url(u))
    num = re.search(r"[-_/](\d{5,9})/?$", p.path)
    if num:
        return re.sub(r"^www\.", "", p.netloc) + "#" + num.group(1)
    rota = _rota(p)
    return (re.sub(r"^www\.", "", p.netloc) + urllib.parse.unquote(p.path).rstrip("/").lower() + "?" + p.query.lower()
            + ("#" + urllib.parse.unquote(rota).rstrip("/").lower() if rota else ""))


def generica(u):
    """Página inicial do organizador: serve para várias provas, não identifica uma."""
    p = urllib.parse.urlsplit(limpar_url(u))
    if re.fullmatch(r"/(?:calendario|agenda|runnings\.html)/?", p.path, re.I):
        return True  # a agenda do organizador também
    return p.path in ("", "/") and not p.query and not p.fragment


# ---------- busca nos sites ----------
# Páginas de lista das plataformas grandes (a página inicial delas mostra poucos eventos)
# Listas com páginas numeradas: lê até a página não trazer nada novo
PAGINADAS = {"www.sympla.com.br": ["https://www.sympla.com.br/eventos?cl=esporte-e-saude&page={n}"] + [
    f"https://www.sympla.com.br/eventos?s={q}&page={{n}}" for q in ("corrida", "run", "corre", "trail", "maratona", "caminhada", "triathlon", "triatlo", "duathlon")]}
MAX_PAGINAS = 60
LISTAS = {
    "www.sympla.com.br": [],
    # o filtro por estado do Ticket Sports não funciona pelo endereço; as listas por
    # modalidade crescem com o botão "Carregar mais eventos" (20 por clique)
    "www.ticketsports.com.br": [f"https://www.ticketsports.com.br/calendario/search/{t}"
                                for t in ("corrida-de-rua", "trail-run", "night-run", "caminhada", "triathlon", "duathlon")],
}
CLIQUES_MAIS = 160         # "carregar mais" em cada lista das plataformas grandes
MAX_POR_PLATAFORMA = 350   # páginas novas por rodada nas plataformas grandes
SEM_CALENDARIO = re.compile(r"instagram|facebook|google|linktr|whatsapp|wa\.me|youtube|bit\.ly|gov\.br|corridasbr|forms|canva|"
                            r"mercadolivre|shopee|drive|docs\.")
RE_LISTA = re.compile(r"calend|event|corrida|prova|proxim|inscri|agenda")
RE_NAO_LISTA = re.compile(r"result|login|cadastr|contato|sobre|politica|termo|carrinho|conta|regulament|galeria|foto|loja|blog|"
                          r"noticia|ranking|certificad|organizador|senha|whats|suporte|ajuda|faq")


def palavras(nome):
    return {w for w in re.findall(r"[a-z0-9]{3,}", c.sem_acento(nome)) if w not in c.PALAVRAS_GENERICAS
            and not re.fullmatch(r"20\d\d|\d{1,3}k?m?", w)}


def _essencia(nome):
    """Nome sem número da edição, distâncias nem palavras de praxe, tudo junto ("2ª Barba Run" -> "barbarun")."""
    n = re.sub(r"\bnb ?(?=\d)", "new balance ", c.sem_acento(nome))
    n = re.sub(r"\d+|\b(?:[ao]|corridas?|caminhadas?|edicao|etapa|meia|maratona|de|da|do|das|dos|em|na|no|e|rua|km?)\b", " ", n)
    return re.sub(r"[^a-z]", "", n)


def _edicao(nome):
    m = re.search(r"\b(\d{1,3}) ?(?:[ªº°]|a |o )", nome.lower())
    return int(m.group(1)) if m else 0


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
    if a["data"] == b["data"]:
        ea, eb = _essencia(a["nome"]), _essencia(b["nome"])
        if min(len(ea), len(eb)) >= 8 and (ea in eb or eb in ea):
            return True  # "Maratona NB42K" e "New Balance 42k Porto Alegre"
        if len(ea) >= 4 and len(eb) >= 4 and difflib.SequenceMatcher(None, ea, eb).ratio() >= 0.8:
            return True  # erro de digitação ou nome colado ("Cladinho Trail" e "Caldinho Trail")
        cid = re.sub(r"[^a-z]", "", c.sem_acento(a["cidade"]))
        if all(re.sub(r"santander|caixa|" + cid, "", e) == "nightrun" for e in (ea, eb)):
            return True  # "Santander Night Run" e "Campinas Night Run"
        if all(cid in e and re.search(r"maraton|marathon|\b42 ?k", c.sem_acento(n)) for e, n in ((ea, a["nome"]), (eb, b["nome"]))):
            return True  # a maratona da cidade, com o nome do patrocinador de um lado só
        if _edicao(a["nome"]) == _edicao(b["nome"]) >= 5:
            return True  # "7ª Meia Maratona Alecrim" e "7ª Meia Maratona Uneduvale"
    cidade = set(re.findall(r"[a-z0-9]{3,}", c.sem_acento(a["cidade"])))
    if pa - cidade and pb - cidade:  # o nome da cidade não faz duas provas serem a mesma
        pa, pb = pa - cidade, pb - cidade
        comum = len(pa & pb)
    elif len({bool(re.search(r"maraton|marathon|\b(?:21|42) ?k", c.sem_acento(x["nome"]))) for x in (a, b)}) == 2:
        return False  # "Meia Maratona Internacional de São Paulo" não é a "Corrida 473 de São Paulo"
    if not pa or not pb:
        return a["data"] == b["data"]  # nomes genéricos ("1ª Corrida de Rua"): na dúvida, é a mesma
    return comum >= 1 and comum >= 0.4 * min(len(pa), len(pb))


def com_certeza(a, b):
    """Mais exigente que repetida(): serve para pôr numa prova o link de inscrição lido em outro lugar."""
    cidade = set(re.findall(r"[a-z0-9]{3,}", c.sem_acento(a["cidade"] + " " + b["cidade"])))
    pa, pb = palavras(a["nome"]) - cidade, palavras(b["nome"]) - cidade
    if pa and pb:
        return len(pa & pb) >= max(1, 0.5 * min(len(pa), len(pb)))
    ea, eb = _essencia(a["nome"]), _essencia(b["nome"])
    return bool(ea and eb) and (ea in eb or eb in ea or difflib.SequenceMatcher(None, ea, eb).ratio() >= 0.8)


def e_corrida(nome, plano, km):
    alvo = c.sem_acento(nome)
    if outro_esporte(alvo):
        return False
    if RE_CORRIDA.search(alvo) or RE_TRIATLO.search(alvo):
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

    def pelo_navegador(self, url):
        """HTML da página montada, para quando a versão simples não traz os dados da prova. "" se não der."""
        if self.com_js or self.sem_ganho >= 3 or not self._navegador():
            return ""
        return self.nav.abrir(url)[0]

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
    achados = re.findall(r"<a\b[^>]*?href=[\"']([^\"'#]*(?:#!?/[^\"']+)?)[^>]*>(.*?)</a>", t, re.S | re.I)
    achados += [(u, "") for u in re.findall(r"(?:onclick|data-href|data-url)=[\"'][^\"'>]*?[\"']?((?:https?://|/)[^\"'\s)]+)", t)]
    for href, rotulo in achados:
        if not href.strip():
            continue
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
    grande = host in LISTAS  # Sympla e Ticket Sports
    raiz = "{0.scheme}://{0.netloc}".format(urllib.parse.urlsplit(conhecidas[0]["site"]))
    ler, estado = Leitor(vagas), {"visto": hoje.isoformat(), "versao": VERSAO}
    lidas = {}
    try:
        if not c.permitido(raiz + "/"):
            estado["motivo"] = "sem resposta" if raiz in c.SEM_RESPOSTA else "robots"
            return lidas, estado
        # 1. teste com provas que já conhecemos, espalhadas pela lista
        futuras = [p for p in conhecidas if p["data"] >= hoje.isoformat()] or conhecidas
        passo = max(1, len(futuras) // TESTES)
        paginas = []
        for p in futuras[::passo][:TESTES]:
            if time.monotonic() > fim:
                return None
            if generica(p["site"]):
                continue
            try:
                t, final = ler(p["site"])
                if not ler_evento(t, p["site"], cidades):
                    t2 = ler.pelo_navegador(p["site"])
                    if t2 and ler_evento(t2, p["site"], cidades):
                        ler.com_js, ler.sem_ganho, t = True, 0, t2  # daqui em diante, tudo pelo navegador
                    elif t2:
                        ler.sem_ganho += 1
                paginas.append((p, t))
            except Exception:
                continue

        def conferir(fixas):
            certo = errado = 0
            for p, t in paginas:
                r = ler_evento(t, p["site"], cidades, fixas)
                if r:
                    ok = r["data"] == p["data"] and (r["cidade"], r["uf"]) == (c.sem_acento(p["cidade"]), p["uf"])
                    certo, errado = certo + ok, errado + (not ok)
            return certo, errado
        # com e sem as linhas que se repetem no site todo: fica o jeito que acerta mais
        fixas = linhas_fixas([t for _, t in paginas])
        jeitos = [(conferir(frozenset()), frozenset())] + ([(conferir(fixas), fixas)] if fixas else [])
        (certo, errado), fixas = max(jeitos, key=lambda j: (j[0][0] - 2 * j[0][1], j[0][0]))
        estado["teste"] = [certo, errado]
        if not certo or certo / (certo + errado) < (ACERTO_PLATAFORMA if grande else ACERTO_MINIMO):
            estado["motivo"] = "leitor não confiável aqui"
            return lidas, estado
        # 2. páginas de calendário e sitemap
        formatos = {formato(limpar_url(p["site"])) for p in conhecidas}
        ja = {mesma(p["site"]) for p in conhecidas}
        listas = LISTAS.get(host, [])
        cand, outras, abertas = {}, [raiz + "/"] + listas, set()
        for modelo in PAGINADAS.get(host, []):
            vistas = set()
            for n in range(1, MAX_PAGINAS + 1):
                if time.monotonic() > fim:
                    break
                u = modelo.replace("{n}", str(n))
                try:
                    achados = {mesma(l): l for l in links(c.baixar(u), u) if formato(l) in formatos}
                except Exception:
                    break
                if not set(achados) - vistas:
                    break  # acabou a lista
                vistas |= set(achados)
                for k, l in achados.items():
                    cand.setdefault(k, l)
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
                elif not grande and (RE_LISTA.search(rot + " " + c.sem_acento(urllib.parse.urlsplit(l).path))
                      and not RE_NAO_LISTA.search(rot + " " + c.sem_acento(l)) and l not in outras
                      and urllib.parse.urlsplit(l).path.count("/") <= 2):
                    outras.append(l)
        mapa = []
        try:
            mapa = [] if grande else do_mapa(raiz)
        except Exception:
            pass
        for l in reversed(mapa):  # os mais novos costumam vir no fim
            if l.startswith("http") and formato(limpar_url(l)) in formatos:
                cand.setdefault(mesma(l), limpar_url(l))
        # primeiro as que têm cara de corrida no endereço
        novas = sorted(((k, u) for k, u in cand.items() if k not in ja), key=lambda x: not RE_CORRIDA.search(
            re.sub(r"[-_+/%]", " ", c.sem_acento(urllib.parse.unquote(x[1])))))
        estado["links"] = [len(cand), len(novas)]
        # 3. abre as que ainda não vimos (as recusadas não são abertas de novo tão cedo)
        n = 0
        for k, u in novas:
            velho = cache.get(k)
            # prova que já passou não precisa ser relida quando o leitor muda
            if velho and str(velho.get("fora")).startswith("outro esporte") and not outro_esporte(c.sem_acento(velho["fora"][15:])) and velho.get("regra") != 1:
                velho = None  # a regra mudou (triatlo agora entra)
            if velho and (velho.get("versao") == VERSAO or str(velho.get("fora")).startswith("data")) and (hoje - date.fromisoformat(velho["visto"])).days < (
                    10 if velho.get("prova") else 45 if velho.get("fora") else 12):
                lidas[k] = velho
                continue
            ano = re.search(r"20[12]\d", u)
            if ano and int(ano.group(0)) < hoje.year:
                continue
            if n >= (MAX_POR_PLATAFORMA if grande else MAX_POR_SITE) or time.monotonic() > fim:
                break
            n += 1
            item = {"url": u, "visto": hoje.isoformat(), "versao": VERSAO}
            try:
                t, final = ler(u)
                falta = []
                r = ler_evento(t, u, cidades, fixas, falta)
            except PermissionError:
                item["fora"] = "robots"
            except Exception as e:
                item["erro"] = type(e).__name__
            else:
                if not r:
                    item["motivo"] = "falta " + (falta[0] if falta else "?")
                elif not hoje <= date.fromisoformat(r["data"]) <= hoje + timedelta(days=FUTURO_MAXIMO):
                    item["fora"] = "data " + r["data"]
                elif outra_categoria(t, r["nome"], r["km"]) or not e_corrida(r["nome"], r["_plano"], r["km"]):
                    item["fora"], item["regra"] = "outro esporte: " + r["nome"][:60], 1
                else:
                    r.pop("_plano")
                    item["prova"] = r
            lidas[k] = item
        estado["abertas"] = n
    finally:
        ler.fechar()
    return lidas, estado


# ---------- running.life: calendário aberto, com os dados estruturados em cada página ----------
RL = {"https://running.life/calendario-corridas/brasil": "running.life",  # rua
      "https://gotrail.run/calendario-trail-running/brasil": "gotrail.run",  # trilha
      "https://running.life/calendario-triatlo/brasil": "running.life/tri"}  # triatlo, duatlo e aquatlo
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


def municipio_perto(geo, uf, cidades):
    """Município da sede mais próxima, quando o calendário só diz o distrito ("Abraão" -> Angra dos Reis).
    Só vale se estiver perto e bem mais perto que o segundo."""
    try:
        la, lo = float(geo["latitude"]), float(geo["longitude"])
    except (KeyError, TypeError, ValueError):
        return None
    d = sorted((((a - la) ** 2 + ((b - lo) * 0.92) ** 2) ** 0.5 * 111, n) for (n, u), (a, b) in cidades.items() if u == uf)[:2]
    return d[0][1] if d and d[0][0] < 15 and (len(d) == 1 or d[0][0] < 0.5 * d[1][0]) else None


def running_life(cidades, cache, fim, raiz):
    """Provas do running.life ou do gotrail.run (um estado por vez). {chave: item} como os outros sites."""
    site = RL[raiz]
    tri = site.endswith("/tri")
    hoje = c.hoje_brasil()
    lidas, abrir = {}, []
    if not c.permitido(raiz + "/sao-paulo"):
        return lidas
    for nome_uf, uf in NOMES_UF.items():
        slug = nome_uf.replace(" ", "-")
        for n in range(1, RL_PAGINAS + 1):
            if time.monotonic() > fim:
                break
            url = f"{raiz}/{slug}" + (f"?page={n}" if n > 1 else "")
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
                k = site + "#" + u.rstrip("/").split("/event/", 1)[1]
                dia = str(e.get("startDate"))[:10]
                end = (e.get("location") or {}).get("address") or {}
                cid = c.sem_acento(re.split(r"\s*[-/,]\s*", str(end.get("addressLocality") or ""))[0])
                if uf == "DF":
                    cid = "brasilia"  # Planaltina, Lago Norte etc. são regiões de Brasília
                if (cid, uf) not in cidades:
                    fim_nome = c.sem_acento(re.split(r"\s[-–—]\s", str(e["name"]))[-1]).strip()
                    cid = fim_nome if (fim_nome, uf) in cidades else (
                        municipio_perto((e.get("location") or {}).get("geo"), uf, cidades) or cid)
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
                elif outro_esporte(c.sem_acento(nome)) or not (tri or RE_CORRIDA.search(c.sem_acento(texto))):
                    item["fora"] = "outro esporte: " + nome[:60]
                else:
                    item["prova"] = {"nome": nome, "data": dia, "cidade": cid, "uf": uf, "km": [] if tri else _km_texto(texto)}
                    if tri and (RE_TRIATLO.search(c.sem_acento(nome)) or not re.search(r"corrid|\brun\b", c.sem_acento(nome))):
                        item["prova"]["modalidade"] = "triatlo"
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
    return (q[0][1] if q else (_rota(p) or p.path).rstrip("/").rsplit("/", 1)[-1]).lower()


# a chave começa com o nome do calendário; neles, a página da prova já foi conferida
CALENDARIOS = ("running.life#", "running.life/tri#", "gotrail.run#", "maratonasdobrasil.com.br#", "unlimitedsports.com.br#", "prefeitura.poa.br#", "fcat.org.br#", "brasilquecorre.com/")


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
    # a página inicial do organizador serve para várias provas: não identifica nenhuma
    ja = {mesma(p["site"]) for p in provas if p.get("site") and not generica(p["site"])}
    n = 0
    antes, usados = {}, {p["id"] for p in provas}  # códigos da lista publicada
    try:
        for p in json.loads(c.SAIDA.read_text(encoding="utf-8"))["provas"]:
            if p.get("origem") == "site":
                antes[(p["data"], p["uf"], p["cidade"], c.sem_acento(p["nome"]))] = p["id"]
                if p.get("site") and not generica(p["site"]):
                    antes.setdefault(mesma(p["site"]) + p["data"], p["id"])
    except (OSError, ValueError, KeyError):
        pass

    def soma_km(p, km):
        """A mesma prova lida em outro lugar com mais distâncias (há calendário com uma linha para 21 km e outra para 42 km)."""
        no_nome = {float(x) for x in re.findall(r"\b(\d{1,2}) ?km?\b", p["nome"].lower())}
        km = [x for x in km if not no_nome or x in no_nome]  # "… - 5km" é só a prova de 5 km daquele dia
        km = sorted({*(p.get("km") or []), *(x for x in km if not any(abs(x - y) < 0.5 for y in p.get("km") or []))}, reverse=True)
        if p.get("modalidade") != "triatlo" and km != p.get("km"):
            p["km"], p["faixas"] = km, c.faixas(km)
            p["distancias"] = "/".join(f"{x:g}".replace(".", ",") for x in km) + "km"

    # a organizadora primeiro; por último o calendário que separa a prova por distância
    for k, item in sorted(eventos.items(), key=lambda x: (not x[0].startswith("unlimitedsports"), x[0].startswith("maratonasdobrasil"), x[0])):
        e = item.get("prova")
        if not e or e["data"] < hoje or k in ja or (item.get("site") and not generica(item["site"]) and mesma(item["site"]) in ja):
            continue
        # no calendário, o nome já vem certo e o endereço é o da lista
        e = {**e, "nome": _limpar_nome(e["nome"]) if k.startswith(CALENDARIOS) else ajustar_nome(e["nome"], item["url"])}
        if re.match(r"(?i)kit\b", e["nome"]):
            continue  # nome do ingresso, não da prova
        km = e.get("km") or []
        alvo = c.sem_acento(e["nome"])
        tri = e.get("modalidade") == "triatlo" or bool(RE_TRIATLO.search(alvo))
        if tri and not re.search(r"corrid|\brun\b|maraton|trail", alvo):
            km = []  # os 5 km de um triatlo não são uma corrida de 5 km
        so_caminhada = re.search(r"caminhad", c.sem_acento(e["nome"])) and not re.search(
            r"corrid|corre|run|maraton|trail|rustica|pedestre", c.sem_acento(e["nome"])) and not km
        if so_caminhada:
            continue  # passeio a pé sem corrida
        if c.sem_acento(e["nome"]).strip() == e["cidade"]:
            e["nome"] = ajustar_nome("", item["url"])  # o título era só a cidade
        # esporte de outro tipo, página de resultados ou só distâncias de ciclismo
        if (not e["nome"] or outro_esporte(c.sem_acento(e["nome"]))
                or (not k.startswith(CALENDARIOS)  # no calendário, a descrição já foi conferida
                    and not (RE_TRIATLO.search(c.sem_acento(e["nome"])) or RE_CORRIDA.search(c.sem_acento(e["nome"] + " " + urllib.parse.unquote(trecho_final(item["url"])).replace("-", " ")))))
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
        achada = next((p for p in sorted((p for p in provas if p["uf"] == nova["uf"] and abs(
            (date.fromisoformat(p["data"]) - date.fromisoformat(nova["data"])).days) <= 1), key=lambda p: p["data"] != nova["data"])
                       if repetida(nova, p)), None)
        if not achada and k.startswith("maratonasdobrasil"):  # evento de vários dias: 21 km no sábado, 42 km no domingo
            perto = lambda p: abs((date.fromisoformat(p["data"]) - date.fromisoformat(nova["data"])).days) <= 3
            achada = next((p for p in provas if p["uf"] == nova["uf"] and p["cidade"] == nova["cidade"] and perto(p)
                           and c.sem_acento(p["nome"]) == c.sem_acento(nova["nome"])), None)
        if achada:
            if k.startswith("maratonasdobrasil"):
                soma_km(achada, km)
            link = item.get("site") or (None if k.startswith(CALENDARIOS) else item["url"])
            if link and (not achada.get("site") or (generica(achada["site"]) and not generica(link))) \
                    and achada["data"] == nova["data"] and com_certeza(achada, nova):
                achada["site"] = link  # a prova já estava na lista, mas sem o link da inscrição
                ja.add(mesma(link))
            continue
        codigo = f"{e['uf'].lower()}-x{hashlib.md5(k.encode()).hexdigest()[:8]}"
        # a mesma prova vinda de outra fonte mantém o código: nele estão guardados valor, kit, fotos e favoritas
        link = item.get("site") or item["url"]
        velho = antes.get(mesma(link) + nova["data"]) or antes.get((nova["data"], nova["uf"], nova["cidade"], c.sem_acento(nova["nome"])))
        if velho and velho not in usados:
            codigo = velho
        usados.add(codigo)
        nova = {"id": codigo, **nova,
                "distancias": "/".join(f"{x:g}".replace(".", ",") for x in km) + ("km" if km else ""),
                "km": km, "faixas": c.faixas(km), "link": item["url"], "origem": "site"}
        if tri:
            nova["modalidade"] = "triatlo"
        # prova que só está num calendário: a página dele não é a da inscrição (nem serve para ler valor e foto)
        site = item.get("site") or (None if k.startswith(CALENDARIOS) else item["url"])
        if site:
            nova["site"] = site
        lat_lon = tabela.get((e["cidade"], e["uf"]))
        nova["lat"], nova["lon"] = lat_lon if lat_lon else (None, None)
        provas.append(nova)
        if item.get("site") and not generica(item["site"]):
            ja.add(mesma(item["site"]))
        elif not k.startswith(CALENDARIOS):
            ja.add(mesma(item["url"]))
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
    # os calendários abertos também dizem data, cidade e site de inscrição: servem para achar e testar sites novos
    conhecidas = {mesma(p["site"]) for p in provas}
    for k, x in eventos.items():
        if k.startswith(CALENDARIOS) and x.get("site") and x.get("prova") and not generica(x["site"]) and mesma(x["site"]) not in conhecidas:
            provas.append({**x["prova"], "site": x["site"]})
    por_host = defaultdict(list)
    for p in sorted(provas, key=lambda p: (p.get("realizada", False), p["data"])):
        por_host[urllib.parse.urlsplit(p["site"]).netloc.lower()].append(p)
    fila = []
    for h, l in por_host.items():
        if SEM_CALENDARIO.search(h) or (args.get("site") and args["site"] not in h):
            continue
        s = sites.get(h)
        if s and not args.get("site") and s.get("versao") == VERSAO and s.get("motivo") and (
                hoje - date.fromisoformat(s["visto"])).days < (1 if s["motivo"] == "sem resposta" else 10):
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
    def calendario(nome, funcao, *extra):
        if args.get("site") and args["site"] not in nome:
            return
        try:
            lidas = funcao(cidades, eventos, fim, *extra)
        except Exception as e:
            print(f"  {nome}: {type(e).__name__} {str(e)[:80]}", flush=True)
            return
        with trava:
            eventos.update(lidas)
            print(f"  {nome}: provas {sum(1 for x in lidas.values() if x.get('prova'))}, "
                  f"com link da inscrição {sum(1 for x in lidas.values() if x.get('site'))}", flush=True)
    import calendarios
    abertos = [(n, running_life, raiz) for raiz, n in RL.items()] + [(n, f) for n, f in calendarios.TODOS.items()]
    with ThreadPoolExecutor(24) as ex:
        for f in [ex.submit(calendario, *a) for a in abertos] + [ex.submit(um, h, l) for h, l in fila]:
            f.result()
    corte = (hoje - timedelta(days=60)).isoformat()
    eventos = {k: v for k, v in eventos.items() if not re.search(r"(?:gmail|hotmail|outlook|yahoo)-com", k)  # e-mail de alguém no endereço
               and v["visto"] >= corte and (v.get("prova") or {"data": "9"})["data"] >= hoje.isoformat()}
    CACHE.write_text(json.dumps({"sites": sites, "eventos": eventos}, ensure_ascii=False, sort_keys=True,
                                separators=(",", ":")).replace('},"', '},\n"'), encoding="utf-8")
    print(f"Pronto em {(time.monotonic() - inicio) / 60:.0f} min: "
          f"{sum(1 for v in eventos.values() if v.get('prova'))} provas lidas nos sites.", flush=True)


if __name__ == "__main__":
    main()
