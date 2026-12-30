#!/usr/bin/env python3
"""Crawler de medalhas: acha a foto da medalha nas páginas das provas.

1. Abre a página de cada prova. Se o site monta a página com JavaScript (vem vazia
   para o coletar.py), abre num navegador sem janela (Chrome) e lê o resultado.
2. Olha as imagens da página (cartaz, kit, galeria...) com um modelo aberto de
   reconhecimento de imagens (CLIP ViT-B/32, licença MIT) e procura uma medalha,
   inclusive num canto do cartaz.
3. Grava em dados/crawler.json só o endereço da imagem e onde a medalha está nela.
   Nenhuma imagem é guardada: são lidas na memória e descartadas.

O coletar.py junta esse resultado às provas. Respeita o robots.txt de cada site (da
página, das imagens e de tudo que a página pede), não passa por login nem bloqueio,
e espera entre os acessos. Grátis: roda no GitHub Actions, sem serviço pago.

Precisa de:  pip install -r requirements-crawler.txt   e do Google Chrome (ou Edge).
Uso:  python crawler.py                 (todas as provas que precisam)
      python crawler.py --minutos=20    (para depois de 20 minutos)
      python crawler.py --max=30        (só 30 provas, para teste)
"""
import hashlib
import html
import io
import json
import queue
import re
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path

import numpy as np
import onnxruntime as ort
from PIL import Image, ImageOps

import coletar as c

RAIZ = Path(__file__).resolve().parent
CACHE = c.CACHE_CRAWLER
PASTA_MODELO = RAIZ / "modelo"
MODELO = PASTA_MODELO / "clip-visao.onnx"  # baixado na primeira vez (89 MB; fora do repositório)
MODELO_URL = ("https://huggingface.co/Xenova/clip-vit-base-patch32/resolve/"
              "6b7c523703ae26e39be4b03774966f8571c7f523/onnx/vision_model_quantized.onnx")
MODELO_SHA256 = "583fd1110a514667812fee7d684952aaf82a99b959760c8d7dca7e0ab9839299"
VERSAO = 3              # aumente quando o leitor mudar, para reler tudo
NOTA_MINIMA = 0.86      # certeza mínima de que é uma medalha
MAX_IMAGENS = 14        # por prova
TEXTO_MINIMO = 900      # menos letras que isto = página montada com JavaScript
NAVEGADORES = 4         # quantos ao mesmo tempo
RASTREADORES = re.compile(r"google-analytics|googletagmanager|doubleclick|facebook|hotjar|clarity\.ms|tiktok|"
                          r"adservice|pagead|recaptcha|intercom|zendesk|tawk\.to|jivosite")
Image.MAX_IMAGE_PIXELS = 60_000_000


# ---------- reconhecimento ----------
class Olho:
    """Diz quanto uma imagem parece uma medalha, comparando com frases de exemplo."""

    def __init__(self):
        if not MODELO.exists() or hashlib.sha256(MODELO.read_bytes()).hexdigest() != MODELO_SHA256:
            print("Baixando o modelo de reconhecimento (89 MB)...", flush=True)
            with urllib.request.urlopen(MODELO_URL, timeout=300) as r:
                dados = r.read()
            if hashlib.sha256(dados).hexdigest() != MODELO_SHA256:
                sys.exit("O modelo baixado não confere; parei por segurança.")
            MODELO.write_bytes(dados)
        self.s = ort.InferenceSession(str(MODELO), providers=["CPUExecutionProvider"])
        self.entrada = self.s.get_inputs()[0].name
        t = np.load(PASTA_MODELO / "frases.npz")
        self.frases = t["vetores"]
        self.medalha = t["classes"] == "medalha"

    def notas(self, imagens):
        saida = []
        for i in range(0, len(imagens), 16):
            x = []
            for im in imagens[i:i + 16]:
                q = ImageOps.pad(im, (224, 224), Image.BICUBIC, color="white")
                v = (np.asarray(q, "float32") / 255 - [0.48145466, 0.4578275, 0.40821073]) / [
                    0.26862954, 0.26130258, 0.27577711]
                x.append(v.transpose(2, 0, 1))
            r = self.s.run(None, {self.entrada: np.stack(x).astype("float32")})
            e = next(y for y in r if y.ndim == 2)
            e /= np.linalg.norm(e, axis=1, keepdims=True)
            s = 100 * e @ self.frases.T
            p = np.exp(s - s.max(axis=1, keepdims=True))
            saida += list((p / p.sum(axis=1, keepdims=True))[:, self.medalha].sum(axis=1))
        return [float(v) for v in saida]

    def procurar(self, im):
        """(nota, recorte): recorte = [larg/lado, x/lado, y/lado] do quadrado com a medalha,
        ou None quando a imagem inteira já é a foto da medalha."""
        w, h = im.size
        inteira = self.notas([im])[0]
        if inteira >= NOTA_MINIMA:
            return inteira, None
        caixas, menor = [], min(w, h)
        for f in (1, 0.7, 0.5, 0.36):
            lado = int(menor * f)
            if lado < 90:
                continue
            nx = int(np.ceil((w - lado) / (lado * 0.45))) + 1 if w > lado else 1
            ny = int(np.ceil((h - lado) / (lado * 0.45))) + 1 if h > lado else 1
            for i in range(nx):
                for j in range(ny):
                    cx = (int((w - lado) * i / max(1, nx - 1)), int((h - lado) * j / max(1, ny - 1)), lado)
                    if cx not in caixas and not (lado == w == h):
                        caixas.append(cx)
        if not caixas or len(caixas) > 260:
            return inteira, None
        ns = self.notas([im.crop((x, y, x + l, y + l)) for x, y, l in caixas])
        melhor = max(ns)
        # entre os recortes quase tão bons quanto o melhor, o maior mostra a medalha inteira
        x, y, lado = max((cx for cx, n in zip(caixas, ns) if n >= max(melhor - 0.03, NOTA_MINIMA)),
                         key=lambda cx: cx[2], default=caixas[int(np.argmax(ns))])
        return melhor, com_folga(w, h, x, y, lado)


def com_folga(w, h, x, y, lado):
    """Abre o recorte em 40% (um pouco mais para baixo, onde a medalha fica na fita),
    para não cortar a borda da medalha."""
    novo = min(lado * 1.4, w, h)
    x = min(max(0, x - (novo - lado) / 2), w - novo)
    y = min(max(0, y - (novo - lado) * 0.35), h - novo)
    return [round(w / novo, 3), round(x / novo, 3), round(y / novo, 3)]


class Falha(Exception):
    """Não deu para abrir agora. "recusada" = o site não mostra suas fotos fora dele."""


def ler_imagem(url):
    """Lê a imagem na memória, com transparência (nada é gravado). None se o site não deixa exibir."""
    u = urllib.parse.quote(url, safe=":/?&=%#,;+@!()*'~$[]")
    if not c.permitido(u):
        raise Falha("robots")
    c.esperar(urllib.parse.urlsplit(u).netloc)
    try:
        with urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": c.USER_AGENT}), timeout=25) as r:
            if not c.permitido(r.geturl()):
                raise Falha("robots")
            # o site pede ao navegador para não mostrar a imagem em outras páginas
            if (r.headers.get("Cross-Origin-Resource-Policy") or "cross-origin").strip().lower() != "cross-origin":
                return None
            im = Image.open(io.BytesIO(r.read(9_000_000)))
            im.draft("RGB", (1300, 1300))
            im = ImageOps.exif_transpose(im).convert("RGBA")
    except Falha:
        raise
    except urllib.error.HTTPError as e:
        raise Falha("recusada" if e.code in (401, 403) else "rede")
    except (OSError, ValueError, Image.DecompressionBombError) as e:
        raise Falha("rede" if isinstance(e, (urllib.error.URLError, TimeoutError, ConnectionError)) else "ilegivel")
    except Exception:
        raise Falha("ilegivel")
    return im


def abrir_imagem(url):
    """Imagem em fundo branco para reconhecer. None se não servir (pequena, proibida de exibir)."""
    im = ler_imagem(url)
    if im is None:
        return None
    if min(im.size) < 110 or max(im.size) > 5 * min(im.size):
        return None
    im.thumbnail((720, 720))
    fundo = Image.new("RGBA", im.size, "white")
    fundo.alpha_composite(im)
    return fundo.convert("RGB")


# ---------- páginas ----------
chave = c.chave_imagem


def imagens_da_pagina(t, base):
    t = re.sub(r"<!--.*?-->", " ", t, flags=re.S).replace("\\/", "/").replace("\\u002F", "/")
    achadas = {}

    def juntar(u, peso):
        u = urllib.parse.urljoin(base, html.unescape(u.strip()))
        s = c.sem_acento(urllib.parse.unquote(u))
        if (not u.startswith("https://") or re.search(r"\.(?:svg|gif|ico)(?:\?|$)", s)
                or c.RE_FOTO_LIXO.search(s) or re.search(r"logo|icon|sprite|patrocin|avatar|whatsapp-icon|favicon", s)):
            return
        if "medal" in s:
            peso -= 10
        elif re.search(r"kit|medal", s):
            peso -= 5
        k = chave(u)
        if k not in achadas or peso < achadas[k][0]:
            achadas[k] = (peso, u)

    for i, m in enumerate(re.finditer(r"<img\b[^>]*>", t, re.I)):
        # vitrine de loja ou lista de outras provas: a imagem não é desta prova
        antes = t[max(0, m.start() - 300):m.start()]
        if re.search(r"href=[\"'][^\"']*(?:marketplace|/loja|/shop|/produto)", antes, re.I):
            continue
        src = re.search(r"(?:data-src|data-lazy-src|data-original)=[\"']([^\"']+)", m.group(0), re.I) or re.search(
            r"\ssrc=[\"']([^\"']+)", m.group(0), re.I)
        if src and not src.group(1).startswith("data:"):
            juntar(src.group(1), i * 0.1 - (8 if re.search(r"medalh", c.sem_acento(m.group(0))) else 0))
    for i, m in enumerate(re.finditer(r"url\(\s*(?:&quot;|[\"'])?([^\"')]+?\.(?:jpe?g|png|webp)[^\"')]*?)(?:&quot;|[\"'])?\s*\)", t, re.I)):
        juntar(m.group(1), 3 + i * 0.1)
    for i, m in enumerate(c.RE_URL_IMAGEM.finditer(t)):
        juntar(m.group(0), 2 + i * 0.1)
    return [(k, u) for k, (_, u) in sorted(achadas.items(), key=lambda x: x[1][0])]


class Navegador:
    """Chrome sem janela; só pede o que o robots.txt de cada site permite."""

    def __enter__(self):
        from playwright.sync_api import sync_playwright
        self.pw = sync_playwright().start()
        for canal in ("chrome", "msedge", None):
            try:
                self.nav = self.pw.chromium.launch(channel=canal, headless=True)
                break
            except Exception:
                self.nav = None
        if not self.nav:
            self.pw.stop()
            raise RuntimeError("não achei o Chrome nem o Edge")
        self.ctx = self.nav.new_context(user_agent=c.USER_AGENT, locale="pt-BR", viewport={"width": 1200, "height": 1600},
                                        service_workers="block", accept_downloads=False)
        self.ctx.route("**/*", self.filtro)
        return self

    @staticmethod
    def filtro(rota):
        ped = rota.request
        try:
            if (ped.resource_type in ("image", "media", "font", "websocket", "ping") or not ped.url.startswith("http")
                    or ped.method not in ("GET", "POST", "OPTIONS") or RASTREADORES.search(ped.url) or not c.permitido(ped.url)):
                rota.abort()
            else:
                rota.continue_()
        except Exception:
            pass

    def abrir(self, url, mais=0):
        """HTML da página montada. mais=N: clica até N vezes em "carregar mais" (listas de eventos)."""
        if not c.permitido(url):
            raise PermissionError(url)
        c.esperar(urllib.parse.urlsplit(url).netloc)
        pag = self.ctx.new_page()
        pag.set_default_timeout(20000)
        try:
            pag.goto(url, wait_until="domcontentloaded", timeout=30000)
            try:
                pag.wait_for_load_state("networkidle", timeout=9000)
            except Exception:
                pass
            pag.evaluate("async () => { for (let y = 0; y < 9000; y += 900) { scrollTo(0, y);"
                         " await new Promise(r => setTimeout(r, 120)); } }")
            pag.wait_for_timeout(700)
            antes = -1
            for _ in range(mais):
                botao = pag.get_by_text(re.compile(r"^\s*(carregar|ver|mostrar) mais( eventos)?\s*$", re.I))
                agora = pag.locator("a[href]").count()
                if not botao.count() or agora == antes:
                    break
                antes = agora
                c.esperar(urllib.parse.urlsplit(url).netloc)
                try:
                    botao.first.click(timeout=8000)
                    try:  # espera a lista crescer (às vezes o site demora)
                        pag.wait_for_function("n => document.querySelectorAll('a[href]').length > n", arg=agora, timeout=12000)
                    except Exception:
                        pass
                    pag.wait_for_timeout(400)
                except Exception:
                    break
            return pag.content()[:6_000_000], pag.url
        finally:
            pag.close()

    def __exit__(self, *a):
        for f in (self.nav.close, self.pw.stop):
            try:
                f()
            except Exception:
                pass


def tamanho_texto(t):
    return len(re.sub(r"\s+", " ", c._texto_pagina(t + c._html_embutido(t)[0])))


vagas = threading.Semaphore(NAVEGADORES)


def ler_site(provas, fim, guardar):
    """Lê as provas de um mesmo site, uma de cada vez."""
    com_js, sem_ganho, nav = False, 0, None
    tem_vaga = False
    try:
        for p in provas:
            if time.monotonic() > fim:
                return
            info = {"site": p["site"], "visto": c.hoje_brasil().isoformat(), "versao": VERSAO}
            try:
                t, base = "", p["site"]
                if not com_js:
                    t = c.baixar(p["site"])
                    base = c.URL_FINAL.get(p["site"], base)
                sem_valor = p.get("preco_min") is None and not p.get("gratuita")
                info["nav"] = 1
                if (com_js or tamanho_texto(t) < TEXTO_MINIMO or sem_valor) and sem_ganho < 6:
                    if not nav:
                        vagas.acquire()
                        tem_vaga = True
                        nav = Navegador().__enter__()
                    antes = tamanho_texto(t) if t else 300
                    t2, base2 = nav.abrir(p["site"])
                    campos = c.analisar_inscricao(t2, base2, p["nome"], p["data"])
                    cresceu = tamanho_texto(t2) > antes + 400
                    if cresceu or (sem_valor and campos.get("preco_min") is not None):  # o Sympla só mostra o valor na tela montada
                        com_js = com_js or (cresceu and tamanho_texto(t) < TEXTO_MINIMO)
                        t, base, sem_ganho = t2, base2, 0
                        info["campos"] = {k: v for k, v in campos.items() if k != "medalha_foto"}
                        if campos.get("medalha_foto"):
                            info["campos"]["medalha_foto"] = campos["medalha_foto"]
                    else:
                        sem_ganho += 1
                        t, base = (t, base) if len(t) > len(t2) else (t2, base2)
                imagens = imagens_da_pagina(t, base)
                for sub in c._links_fotos(t, base):
                    try:
                        imagens += imagens_da_pagina(c.baixar(sub), c.URL_FINAL.get(sub, sub))
                    except Exception:
                        pass
                info["imagens"] = list(dict(imagens).items())[:60]
            except PermissionError:
                info["bloqueado"] = True
            except Exception as e:
                info["erro"] = type(e).__name__
            guardar(p, info)
    finally:
        if nav:
            nav.__exit__()
        if tem_vaga:
            vagas.release()


def main():
    args = dict(a.lstrip("-").split("=", 1) if "=" in a else (a.lstrip("-"), "1") for a in sys.argv[1:])
    inicio = time.monotonic()
    total = float(args.get("minutos", 100)) * 60
    fim_paginas, fim = inicio + total * 0.6, inicio + total
    provas = json.loads(c.SAIDA.read_text(encoding="utf-8"))["provas"]
    try:
        cache = json.loads(CACHE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        cache = {}
    paginas, vistas = cache.get("paginas", {}), cache.get("imagens", {})
    falhas = cache.get("falhas", {})  # imagem que não abriu: [dia, motivo]; tenta de novo depois
    if cache.get("versao") != VERSAO:
        vistas = {k: v for k, v in vistas.items() if v != [0]}  # antes, falha passageira ficava como "não é medalha"
    hoje = c.hoje_brasil()
    c.herdar(paginas, provas)
    ids = {p["id"] for p in provas}
    paginas = {k: v for k, v in paginas.items() if k in ids}

    def vencida(p):
        a = paginas.get(p["id"])
        if not a or a.get("site") != p["site"] or a.get("versao") != VERSAO:
            return True
        if p.get("preco_min") is None and not p.get("gratuita") and not a.get("nav"):
            return True  # sem valor e ainda não aberta no navegador
        idade = (hoje - date.fromisoformat(a["visto"])).days
        perto = (date.fromisoformat(p["data"]) - hoje).days <= 15
        return idade >= (30 if a.get("foto") else 3 if perto else 7)
    fila = [p for p in provas if p.get("site") and p["data"] >= hoje.isoformat() and not p.get("realizada") and vencida(p)]
    fila = fila[:int(args.get("max", 10 ** 6))]
    print(f"Crawler: {len(fila)} páginas para abrir.", flush=True)

    trava, novas = threading.Lock(), {}

    def guardar(p, info):
        with trava:
            novas[p["id"]] = info
            if len(novas) % 50 == 0:
                print(f"  páginas {len(novas)}/{len(fila)} ({(time.monotonic() - inicio) / 60:.0f} min)", flush=True)

    por_site = defaultdict(list)
    for p in fila:
        por_site[urllib.parse.urlsplit(p["site"]).netloc].append(p)
    with ThreadPoolExecutor(16) as ex:
        for f in [ex.submit(ler_site, l, fim_paginas, guardar) for l in sorted(por_site.values(), key=len, reverse=True)]:
            f.result()

    # imagem que aparece em provas diferentes é do site (ou da lista de "outras provas")
    nome = {p["id"]: set(c._palavras(p["nome"])) for p in provas}
    usos = defaultdict(list)
    for i, info in novas.items():
        for k, _ in info.get("imagens", []):
            usos[k].append(i)
    for i, a in paginas.items():
        if i not in novas:
            for k in a.get("chaves", []):
                usos[k].append(i)

    def so_desta(k):
        l = usos[k]
        return len(l) == 1 or bool(set.intersection(*(nome.get(i, set()) for i in l)))

    por_id = {p["id"]: p for p in fila}
    pedidos = defaultdict(list)  # servidor -> [(posição, id, chave, url)]
    for i, info in novas.items():
        p, lista, ja = por_id[i], [], set()
        for campo in ("medalha_foto", "kit_foto", "cartaz"):
            if campo == "medalha_foto" and p.get("medalha_origem"):
                continue
            u = (info.get("campos") or {}).get(campo) or p.get(campo)
            if u and not any(u == x for _, x in lista):
                lista.append((chave(u), u))
        lista += [(k, u) for k, u in info.get("imagens", []) if so_desta(k)]
        info["chaves"] = [k for k, _ in info.pop("imagens", [])]
        n = 0
        for k, u in lista:
            if k in ja or n >= MAX_IMAGENS:
                continue
            ja.add(k)
            n += 1
            f = falhas.get(k)
            if k not in vistas and not (f and (hoje - date.fromisoformat(f[0])).days < 5):
                pedidos[urllib.parse.urlsplit(u).netloc].append((n, i, k, u))
        info["_lista"] = [(k, u) for k, u in lista if k in ja]
    unicas = {k for l in pedidos.values() for _, _, k, _ in l}
    print(f"Imagens novas para olhar: {len(unicas)}", flush=True)

    prontas, pegas = queue.Queue(maxsize=200), set()

    def baixar_servidor(l):
        for _, _, k, u in sorted(l, key=lambda x: (x[0], por_id[x[1]]["data"])):
            if time.monotonic() > fim:
                return
            with trava:
                if k in pegas:
                    continue
                pegas.add(k)
            try:
                prontas.put((k, abrir_imagem(u)))
            except Falha as e:
                prontas.put((k, e))
    if pedidos:
        olho = Olho()
        ex = ThreadPoolExecutor(24)
        futuros = [ex.submit(baixar_servidor, l) for l in sorted(pedidos.values(), key=len, reverse=True)]
        feitas = 0
        while not (all(f.done() for f in futuros) and prontas.empty()):
            try:
                k, im = prontas.get(timeout=1)
            except queue.Empty:
                continue
            falhas.pop(k, None)
            if isinstance(im, Falha):
                falhas[k] = [hoje.isoformat(), str(im)]
            elif im is None:
                vistas[k] = [0]
            else:
                nota, recorte = olho.procurar(im)
                vistas[k] = [round(nota, 2)] + ([recorte] if recorte and nota >= NOTA_MINIMA else [])
            feitas += 1
            if feitas % 200 == 0:
                print(f"  imagens {feitas}/{len(unicas)} ({(time.monotonic() - inicio) / 60:.0f} min)", flush=True)
        ex.shutdown()

    for i, info in novas.items():
        # a foto que já é só da medalha vale mais que um recorte do cartaz
        lista = info.pop("_lista", [])
        boas = [(len(vistas[k]) == 1, vistas[k][0], u, vistas[k][1:] or None) for k, u in lista
                if vistas.get(k, [0])[0] >= NOTA_MINIMA]
        if boas:
            _, nota, u, rec = max(boas, key=lambda b: b[:2])
            info["foto"], info["nota"] = u, nota
            if rec:
                info["recorte"] = rec[0]
        elif any(falhas.get(k, ["", ""])[1] == "recusada" for k, _ in lista):
            info["foto_no_site"] = True
        antiga = paginas.get(i, {})
        if (info.get("erro") or info.get("bloqueado")) and antiga.get("foto") and antiga.get("site") == info["site"]:
            info["foto"], info["nota"] = antiga["foto"], antiga.get("nota")
            if antiga.get("recorte"):
                info["recorte"] = antiga["recorte"]
        paginas[i] = info
    usadas = {k for a in paginas.values() for k in a.get("chaves", [])} | {
        chave(p[f]) for p in provas for f in ("medalha_foto", "cartaz", "kit_foto") if p.get(f)}
    vistas = {k: v for k, v in vistas.items() if k in usadas}
    falhas = {k: v for k, v in falhas.items() if k in usadas}
    CACHE.write_text(json.dumps({"versao": VERSAO, "paginas": paginas, "imagens": vistas, "falhas": falhas}, ensure_ascii=False, sort_keys=True,
                                separators=(",", ":")).replace('},"', '},\n"'), encoding="utf-8")
    com = sum(1 for a in paginas.values() if a.get("foto"))
    print(f"Pronto em {(time.monotonic() - inicio) / 60:.0f} min: {com} provas com medalha reconhecida; "
          f"{sum(1 for a in novas.values() if a.get('campos'))} páginas lidas com o navegador; "
          f"{sum(1 for a in novas.values() if a.get('bloqueado'))} bloqueadas pelo robots.txt; "
          f"{sum(1 for a in novas.values() if a.get('erro'))} com erro.")


if __name__ == "__main__":
    main()
