"use strict";
// O mapa é a resposta. A busca leva a câmera até a região, acende só os pontos do filtro e depois a lista sobe.
// Também dá para mexer no mapa: arrastar, aproximar e tocar em uma cidade.
Modelo.linha = ({ p, km }, comData) => {
  const sit = situacao(p), li = criar("li", "p1");
  li.dataset.prova = p.id;
  const t = criar("div", "texto"), dados = criar("p", "dados");
  t.append(tituloCom(p, km), linhaOnde(p, km, comData));
  if ((p.km || []).length) dados.append(criar("span", "", [...p.km].sort((a, b) => a - b).slice(0, 5).map(kmTexto).join(" · ") + " km"));
  if (dados.childElementCount) t.append(dados);
  const vem = itensDoKit(p).filter((x) => KIT_TEXTOS[x][0] === "casa").slice(0, 4).map((x) => KIT_TEXTOS[x][1].toLowerCase());
  if (vem.length) { const l = criar("p", "vem-curto"); l.append(criar("b", "", "Vem: "), vem.join(", ")); t.append(l); }
  t.append(linhaValor(p));
  if (p.data_incerta && !sit) t.appendChild(criar("p", "prazo", "Data a confirmar"));
  if (sit) t.appendChild(comIcone("p", "aviso " + sit, ...AVISO[sit]));
  else if (abreDepois(p) || (p.inscricoes_ate && diasAte(p.inscricoes_ate) <= 10)) t.appendChild(criar("p", "prazo", textoPrazo(p)));
  li.append(t, miniatura(p), estrelaDe(p));
  return li;
};
// sem foto ainda: o contorno de uma medalha com a maior distância da prova
Modelo.semFoto = (p) => {
  const km = Math.max(0, ...(p.km || [])), m = criar("div", "foto-prova sem-foto");
  m.setAttribute("aria-hidden", "true");
  const d = criar("span", "molde");
  if (km) d.append(criar("b", "", String(Math.floor(km + 0.25))), criar("small", "", "km")); else d.append(icone("medalha"));
  m.append(d);
  return m;
};
// varal: as medalhas das provas encontradas, penduradas de verdade (gravidade, atrito e balanço)
(() => {
  const caixa = $("varal"), varal = $("medalhas");
  let pendulos = [], chave = null, rodando = false, antes = 0, ultimo = 0;
  const acordar = () => { if (!rodando) { rodando = true; antes = performance.now(); requestAnimationFrame(quadro); } };
  function quadro(t) {
    const dt = Math.min(0.032, Math.max(0.001, (t - antes) / 1000 || 0.016));
    antes = t;
    let vivo = false;
    for (const p of pendulos) {
      if (t < p.quando) { vivo = true; continue; }
      p.va += (-46 * Math.sin(p.a) - 1.9 * p.va) * dt; p.a += p.va * dt;
      p.vy += (-p.y * 190 - 19 * p.vy) * dt; p.y += p.vy * dt;
      if (Math.abs(p.a) < 0.002 && Math.abs(p.va) < 0.01 && Math.abs(p.y) < 0.2 && Math.abs(p.vy) < 1) p.a = p.va = p.y = p.vy = 0; else vivo = true;
      p.no.style.transform = p.a || p.y ? `translateY(${p.y.toFixed(1)}px) rotate(${p.a.toFixed(4)}rad)` : "";
    }
    if (vivo) requestAnimationFrame(quadro); else rodando = false;
  }
  Modelo.varal = (r) => {
    const boas = r.filter(({ p }) => linkSeguro(p.medalha_foto, true) && (p._escolhida || p.medalha_origem === "manual" || recorteDe(p, "medalha")));
    const com = boas.sort((a, b) => !!b.p._escolhida - !!a.p._escolhida).slice(0, 24), nova = com.map((x) => x.p.id).join();
    caixa.hidden = com.length < 2 || estado.vista === "fotos";
    if (nova === chave) return;
    chave = nova; pendulos = []; ultimo = 0;
    const agora = performance.now();
    varal.replaceChildren(...com.map(({ p, km }, i) => {
      const li = criar("li"), b = criar("button", "medalha"), pen = criar("span", "pendulo"), disco = criar("span", "disco"), img = novaImagem(p.medalha_foto, "");
      b.type = "button";
      const q = { no: pen, a: 0, va: 0, y: 0, vy: 0, quando: 0 };
      aoFalhar(img, p, "medalha", () => { li.remove(); pendulos = pendulos.filter((x) => x !== q); if (varal.childElementCount < 2) caixa.hidden = true; });
      disco.append(enquadrar(img, p, "medalha"));
      pen.append(criar("span", "fita"), disco);
      const { d, m } = partesData(p.data);
      b.append(pen, criar("b", "", p.nome), criar("small", "", `${d} ${MESES[m - 1].slice(0, 3)} · ${p.cidade}`));
      b.addEventListener("click", () => abrirFicha(p, km));
      if (!semMovimento.matches && i < 6) { Object.assign(q, { y: -150, a: (i % 2 ? 1 : -1) * (0.17 - i * 0.012), quando: agora + 180 * (1 - 0.7 ** i) }); pen.style.transform = "translateY(-150px)"; }
      b.addEventListener("pointerenter", (ev) => { if (ev.pointerType === "mouse" && !semMovimento.matches) { q.va += Math.max(-2.2, Math.min(2.2, -(ev.movementX || 3) * 0.16)); acordar(); } });
      pendulos.push(q);
      li.append(b);
      return li;
    }));
    varal.scrollLeft = 0;
    acordar();
  };
  varal.addEventListener("scroll", () => { // empurrar o varal faz as medalhas balançarem
    const d = varal.scrollLeft - ultimo;
    ultimo = varal.scrollLeft;
    if (semMovimento.matches) return;
    for (const p of pendulos) p.va = Math.max(-3.4, Math.min(3.4, p.va + d * 0.022));
    acordar();
  }, { passive: true });
})();
// ---------- a lista que sobe por cima do mapa: três alturas (início, mapa e lista) ----------
(() => {
  const corpo = document.body, painel = $("painel"), puxador = $("puxador"), rolagem = $("rolagem"), botao = $("btn-lista"), resto = $("resto");
  Modelo.atual = "inicio";
  Modelo.modo = (m) => {
    clearTimeout(Modelo.subida);
    if (m === Modelo.atual) return;
    Modelo.atual = m;
    corpo.dataset.modo = m;
    const lista = m === "lista";
    resto.inert = !lista && !telaLarga.matches; // no computador a lista está sempre aberta
    botao.setAttribute("aria-expanded", String(lista));
    botao.firstElementChild.textContent = lista ? "Ver mapa" : "Ver lista";
    if (!lista && !telaLarga.matches) rolagem.scrollTop = 0;
    if (Modelo.aoMudarModo) Modelo.aoMudarModo(m);
    if (telaLarga.matches) return; // no celular, o botão "voltar" sai da lista para o mapa, não do site
    const naLista = !!(history.state && history.state.lista);
    if (lista && !naLista) history.pushState({ lista: 1 }, "", location.href); else if (!lista && naLista) history.back();
  };
  if (history.state && history.state.lista) history.replaceState(null, "", location.href);
  const acomodar = () => { resto.inert = !telaLarga.matches && Modelo.atual !== "lista"; };
  acomodar();
  telaLarga.addEventListener("change", acomodar);
  const alternar = () => {
    if (Modelo.atual === "lista") Modelo.modo("mapa");
    else if (!Modelo.listarArea()) Modelo.modo("lista");
  };
  botao.addEventListener("click", () => { if (Modelo.atual === "lista" && performance.now() - (Modelo.subiu || 0) < 700) return; alternar(); }); // a lista acabou de subir sozinha: o toque era para abrir
  document.querySelector(".pular").addEventListener("click", (ev) => { ev.preventDefault(); Modelo.modo("lista"); el.lista.focus(); });

  // puxar com o dedo: pela alça em qualquer hora; pelo corpo quando está baixa ou no topo da rolagem
  let ini = null;
  const soltar = () => {
    if (!ini) return;
    const { dy, vel, puxando } = ini;
    ini = null;
    if (!puxando) return;
    painel.classList.remove("puxando");
    painel.style.translate = "";
    if (dy < -40 || vel < -0.4) { if (Modelo.atual !== "lista") alternar(); } else if (dy > 70 || vel > 0.5) { if (Modelo.atual === "lista") Modelo.modo("mapa"); }
  };
  painel.addEventListener("touchstart", (ev) => { const t = ev.touches[0]; ini = ev.touches.length === 1 && !telaLarga.matches ? { x: t.clientX, y: t.clientY, t: ev.timeStamp, dy: 0, vel: 0, puxando: false, alca: puxador.contains(ev.target) } : null; }, { passive: true });
  painel.addEventListener("touchmove", (ev) => {
    if (!ini) return;
    const t = ev.touches[0], dx = t.clientX - ini.x, dy = t.clientY - ini.y;
    if (!ini.puxando) {
      if (Math.hypot(dx, dy) < 7) return;
      const pode = Math.abs(dy) > Math.abs(dx) * 1.2 && (ini.alca || Modelo.atual !== "lista" || (rolagem.scrollTop <= 0 && dy > 0));
      if (!pode) { ini = null; return; }
      ini.puxando = true;
      painel.classList.add("puxando");
    }
    if (ev.cancelable) ev.preventDefault();
    ini.vel = (dy - ini.dy) / Math.max(1, ev.timeStamp - ini.t); ini.t = ev.timeStamp; ini.dy = dy;
    const solto = Modelo.atual === "lista" ? Math.max(0, dy) : dy > 0 ? dy * 0.2 : dy;
    painel.style.translate = `0 ${solto}px`;
  }, { passive: false });
  painel.addEventListener("touchend", soltar);
  painel.addEventListener("touchcancel", soltar);
  painel.addEventListener("wheel", (ev) => { if (!telaLarga.matches && Modelo.atual !== "lista" && ev.deltaY > 20 && Math.abs(ev.deltaX) < ev.deltaY) alternar(); }, { passive: true });
  // escolha feita dentro da lista (raio, medalha, ordem) não derruba a lista
  for (const tipo of ["click", "change"]) document.addEventListener(tipo, (ev) => { Modelo.dentro = resto.contains(ev.target) || !!(ev.target.closest && ev.target.closest("dialog")); }, true);
  document.addEventListener("keydown", () => { Modelo.dentro = false; }, true);
})();
// ---------- o mapa ----------
(() => {
  const tela = $("mapa-brasil"), c = tela.getContext("2d"), dica = $("dica"), volta = $("ver-brasil"), cartao = $("cartao");
  const aux = document.createElement("canvas").getContext("2d");
  const px = (lon) => lon + 75, py = (lat) => (6 - lat) * 1.03, lonDe = (x) => x - 75, latDe = (y) => 6 - y / 1.03;
  const cam = { x: 20, y: 20, z: 10 }, alvo = { x: 20, y: 20, z: 10 };
  const parado = semMovimento, estreito = () => !telaLarga.matches;
  let voo = null, inercia = null, W = 0, H = 0, D = 1, todas = [], cidades = [], porChave = new Map(), rodando = false, antes = 0, primeira = true;
  let regioes = [], nivel = null, sobreUf = null, sobre = null, linhaSobre = null, aberta = null, tocada = null, raio = { r: 0 }, ondas = [], livre = false, caixa = null, chave = null, chaveLugar = null, brasil = null, destaque = null;
  const malhas = new Map(); // contorno dos municípios de cada estado, carregado só quando a câmera chega perto
  let T = {}; // cores do tema, lidas do CSS
  const lerCores = () => { const e = getComputedStyle(document.documentElement); for (const n of ["prova", "numero", "rotulo", "cidade", "mar", "terra", "relevo", "divisa", "municipio", "realce", "tom1", "tom2", "vizinha"]) T[n] = e.getPropertyValue("--" + n).trim(); };
  lerCores();

  const tamanho = () => {
    const b = tela.getBoundingClientRect();
    if (!b.width || (b.width === W && b.height === H)) return;
    D = Math.min(2, devicePixelRatio || 1); W = b.width; H = b.height;
    tela.width = Math.round(W * D); tela.height = Math.round(H * D);
    if (!livre) enquadrar(true);
    acordar();
  };
  const naTela = (o) => [(o.x - cam.x) * cam.z + W / 2, (o.y - cam.y) * cam.z + H / 2];
  // o que sobra do mapa em volta da busca, da lista e da ficha
  const folgas = () => {
    if (estreito()) return Modelo.atual === "inicio" ? { t: 290, b: 222, e: 14, d: 14 } : { t: 196, b: 92, e: 18, d: 18 };
    return { t: 40, b: 40, e: 40, d: aberta ? 470 : 40 };
  };
  const zMin = () => Math.min(W, H) / 60;
  const prender = (o) => { o.z = Math.min(3200, Math.max(zMin(), o.z)); o.x = Math.min(43, Math.max(-1, o.x)); o.y = Math.min(43, Math.max(-1, o.y)); return o; };

  // ---------- voo: afasta um pouco no meio do caminho e chega aproximando (van Wijk e Nuij) ----------
  function voar(para, dura) {
    Object.assign(alvo, para);
    inercia = null;
    if (parado.matches || !W) { Object.assign(cam, alvo); voo = null; acordar(); return 0; }
    const R = 1.35, w0 = W / cam.z, w1 = W / alvo.z, dx = alvo.x - cam.x, dy = alvo.y - cam.y, d2 = dx * dx + dy * dy, d1 = Math.sqrt(d2), de = { ...cam };
    let S, em;
    if (d1 < 1e-4) {
      S = Math.log(w1 / w0) / R;
      em = (k) => [0, w0 * Math.exp(R * k * S)];
    } else {
      const b0 = (w1 * w1 - w0 * w0 + R ** 4 * d2) / (2 * w0 * R * R * d1), b1 = (w1 * w1 - w0 * w0 - R ** 4 * d2) / (2 * w1 * R * R * d1);
      const r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0), r1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1), ch = Math.cosh(r0), sh = Math.sinh(r0);
      S = (r1 - r0) / R;
      em = (k) => { const s = k * S; return [w0 / (R * R * d1) * (ch * Math.tanh(R * s + r0) - sh), w0 * ch / Math.cosh(R * s + r0)]; };
    }
    if (!Number.isFinite(S) || Math.abs(S) < 0.004) { Object.assign(cam, alvo); voo = null; contarArea(); acordar(); return 0; }
    const ms = dura || Math.min(1900, Math.max(520, Math.abs(S) * 560));
    voo = { t: performance.now(), dura: ms, curto: !!dura, passo: (k) => { const [u, w] = em(k); cam.x = de.x + dx * u; cam.y = de.y + dy * u; cam.z = W / w; } };
    acordar();
    return ms;
  }
  function enquadrar(jogo) {
    if (!W) return 0;
    const [x0, y0, x1, y1] = caixa || [1, 1, 41, 41], f = folgas();
    const z = Math.min(3200, Math.max(80, W - f.e - f.d) / Math.max(0.5, x1 - x0), Math.max(80, H - f.t - f.b) / Math.max(0.5, y1 - y0));
    const para = { z, x: (x0 + x1) / 2 + (f.d - f.e) / 2 / z, y: (y0 + y1) / 2 + (f.b - f.t) / 2 / z };
    if (jogo) { Object.assign(cam, para); Object.assign(alvo, para); voo = null; return 0; }
    return voar(para);
  }
  const mexeu = () => { // a pessoa assumiu o mapa: nada sobe sozinho
    clearTimeout(Modelo.subida);
    livre = true;
    if (Modelo.atual === "inicio") Modelo.modo("mapa");
    volta.hidden = false;
  };

  // ---------- o que a busca acende ----------
  function montar() {
    for (const p of estado.provas) {
      if (p.lat == null) continue;
      const k = p.cidade + "|" + p.uf;
      if (!porChave.has(k)) porChave.set(k, { x: px(p.lon), y: py(p.lat), nome: p.cidade, uf: p.uf, lat: p.lat, lon: p.lon, n: 0, fora: 0, r: 0, v: 0, alvo: 0, quando: 0, mx: 0, my: 0, soma: 0, lider: null, grupo: [] });
    }
    cidades = [...porChave.values()];
  }
  // ---------- cidades vizinhas viram uma bolinha só, com a soma; ao aproximar, ela se abre ----------
  const tamanhoDe = (n) => (n === 1 ? 6 : Math.min(27, 8.5 + Math.sqrt(n) * 1.15)) * (estreito() ? 0.72 : 1);
  function agrupar(jogo) {
    const z = voo && !voo.curto ? alvo.z : cam.z, novo = Math.round(Math.log2(z) * 2.5);
    if (!jogo && novo === nivel) return;
    nivel = novo;
    // no Brasil inteiro, bolas reunidas; quanto mais perto, menos juntam, e os pontos menores aparecem
    const f = folgas(), zg = 2 ** (novo / 2.5), longe = Math.min((W - f.e - f.d) / 40, (H - f.t - f.b) / 40);
    const solto = Math.min(1, Math.max(0, Math.log2(zg / Math.max(4, longe)) / 1.8)), junta = ((estreito() ? 31 : 50) * (1 - solto) + 11 * solto) / zg, lideres = [];
    for (const o of cidades.filter((q) => q.n).sort((a, b) => b.n - a.n)) {
      let perto = null, menor = junta;
      for (const l of lideres) { const d = Math.hypot(l.x - o.x, l.y - o.y); if (d < menor) { menor = d; perto = l; } }
      if (perto) { perto.soma += o.n; perto.grupo.push(o); o.lider = perto; o.soma = 0; o.grupo = []; } else { lideres.push(o); o.lider = o; o.soma = o.n; o.grupo = [o]; }
    }
    for (let mexe = true; mexe;) { // bolinhas uma em cima da outra também se juntam
      mexe = false;
      lideres.sort((a, b) => b.soma - a.soma);
      for (let i = 0; i < lideres.length; i++) for (let j = lideres.length - 1; j > i; j--) {
        const a = lideres[i], b = lideres[j];
        if (Math.hypot(a.x - b.x, a.y - b.y) * zg > (tamanhoDe(a.soma) + tamanhoDe(b.soma)) * (0.75 - 0.3 * solto)) continue;
        a.soma += b.soma; a.grupo.push(...b.grupo);
        for (const o of b.grupo) o.lider = a;
        b.soma = 0; b.grupo = [];
        lideres.splice(j, 1); mexe = true;
      }
    }
    for (const o of cidades) { if (!o.n) { o.lider = null; o.soma = 0; o.grupo = []; } o.alvo = o.soma ? tamanhoDe(o.soma) : 0; }
    if (parado.matches) for (const o of cidades) { o.r = o.alvo; o.v = 0; o.mx = o.my = 0; }
  }
  const cabeca = (o) => (o && o.lider) || o;
  const ondeEsta = (o) => naTela({ x: o.x + o.mx, y: o.y + o.my });

  Modelo.aoDesenhar = (r) => {
    Modelo.varal(r);
    if (!cidades.length) montar();
    const l = estado.lugar, dentro = Modelo.dentro;
    Modelo.dentro = false;
    const novoLugar = JSON.stringify([l && [l.tipo, l.uf, l.cidade, l.caixa], estado.raio, estado.texto]);
    const nova = novoLugar + JSON.stringify([[...estado.faixas], [...estado.tipos], estado.mes, estado.quando, estado.valor, estado.valorMin, estado.kmMin, estado.kmMax, [...estado.so], estado.aba]);
    const mudou = nova !== chave, mudouLugar = novoLugar !== chaveLugar;
    chave = nova; chaveLugar = novoLugar;
    if (!mudou) return; // "mostrar mais", ordem ou fotos: o mapa fica como está
    const semLugar = criarTeste({ lugar: true });
    for (const o of cidades) o.n = o.fora = 0;
    for (const { p } of r) { const o = porChave.get(p.cidade + "|" + p.uf); if (o) o.n++; }
    if (l) for (const p of estado.provas) if (semLugar(p)) { const o = porChave.get(p.cidade + "|" + p.uf); if (o) o.fora++; }
    fecharCartao();

    // para onde a câmera vai
    const vivos = cidades.filter((o) => o.n), tem = escolhas().length > 0 || estado.aba !== "abertas";
    const cx = l && l.lon != null ? px(l.lon) : vivos.reduce((s, o) => s + o.x, 0) / (vivos.length || 1), cy = l && l.lat != null ? py(l.lat) : vivos.reduce((s, o) => s + o.y, 0) / (vivos.length || 1);
    const daArea = l && l.tipo === "area";
    if (daArea) caixa = [px(l.caixa[0]), py(l.caixa[3]), px(l.caixa[2]), py(l.caixa[1])];
    else if (l && l.lat != null) { // a região: o que foi achado em volta da cidade, sem passar do raio
      const g = Math.max(25, estado.raio) / 111 * 1.12, m = Math.max(0.2, g * 0.72), xs = vivos.map((o) => o.x), ys = vivos.map((o) => o.y), f = 0.06;
      caixa = [Math.max(cx - g, Math.min(cx - m, ...xs.map((x) => x - f))), Math.max(cy - g, Math.min(cy - m, ...ys.map((y) => y - f))), Math.min(cx + g, Math.max(cx + m, ...xs.map((x) => x + f))), Math.min(cy + g, Math.max(cy + m, ...ys.map((y) => y + f)))];
    }
    else if (vivos.length && (l || vivos.length < 60)) {
      const xs = vivos.map((o) => o.x), ys = vivos.map((o) => o.y), f = 0.7;
      caixa = [Math.min(...xs) - f, Math.min(...ys) - f, Math.max(...xs) + f, Math.max(...ys) + f];
    } else caixa = null;
    destaque = l && (l.tipo === "uf" || l.tipo === "cidade") ? { uf: l.uf, x: cx, y: cy, cidade: l.tipo === "cidade", caminho: null, a: 0 } : null;

    const comeco = primeira, abrindo = new URLSearchParams(location.search).get("prova");
    primeira = false;
    let ms = 0;
    if (comeco && !tem) { livre = false; enquadrar(true); } else {
      livre = false;
      const direto = daArea && !comeco, naLista = Modelo.atual === "lista";
      if (!tem) { if (!naLista) Modelo.modo("inicio"); } else if (!naLista || (!dentro && !direto && (mudouLugar || estreito()))) Modelo.modo("mapa");
      if (!direto) { livre = false; ms = enquadrar(false); }
      if (direto) Modelo.modo("lista");
      else if (tem && Modelo.atual !== "lista" && !abrindo) Modelo.subida = setTimeout(() => { if (!livre) { Modelo.subiu = performance.now(); Modelo.modo("lista"); } }, parado.matches ? 0 : ms + 750);
    }
    volta.hidden = !caixa && !livre;

    // os pontos do filtro acendem do centro para fora, quando a câmera está chegando
    agrupar(true);
    const agora = performance.now();
    for (const o of cidades) {
      const atraso = comeco && !tem ? 80 + Math.hypot(o.x - 24, o.y - 22) * 16 : ms * 0.55 + Math.min(380, Math.hypot(o.x - cx, o.y - cy) * (caixa ? 380 / Math.max(0.6, caixa[2] - caixa[0]) : 12));
      o.quando = agora + (o.n ? atraso : 0);
      if (!parado.matches && o.n && ms) { o.r = Math.min(o.r, 1.2); o.v = 0; } // apaga antes de acender de novo
    }
    if (l && l.tipo === "cidade" && ms) { const o = porChave.get(l.cidade + "|" + l.uf); if (o && o.n) ondas.push({ o, t: agora + ms * 0.95 }, { o, t: agora + ms * 0.95 + 260 }); } // chegou
    raio.quando = agora + ms * 0.5;
    raio.r = mudouLugar ? 0 : raio.r;
    acordar();
  };
  Modelo.aoMudarModo = (m) => { if (m === "lista") fecharCartao(); contarArea(); };
  Modelo.aoAbrir = (p) => {
    aberta = estreito() ? null : porChave.get(p.cidade + "|" + p.uf) || null; // no celular a ficha cobre o mapa
    if (!aberta) return;
    if (tocada && tocada !== aberta) fecharCartao();
    ondas.push({ o: aberta, t: performance.now() });
    const f = folgas(), z = Math.max(cam.z, 150); // a câmera vai até a cidade da prova
    voar({ z, x: aberta.x + (f.d - f.e) / 2 / z, y: aberta.y + (f.b - f.t) / 2 / z });
  };
  Modelo.aoFechar = () => { aberta = null; if (!livre && !estreito()) enquadrar(false); acordar(); };

  // ---------- quadro a quadro ----------
  function acordar() { if (!rodando) { rodando = true; antes = performance.now(); requestAnimationFrame(quadro); } }
  function quadro(t) {
    const dt = Math.min(0.032, Math.max(0.001, (t - antes) / 1000 || 0.016));
    antes = t;
    let vivo = false;
    if (voo) {
      const x = Math.min(1, Math.max(0, t - voo.t) / voo.dura);
      voo.passo(voo.curto ? 1 - (1 - x) ** 3 : x < 0.5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2);
      if (x >= 1) { Object.assign(cam, alvo); voo = null; contarArea(); }
      vivo = true;
    }
    if (inercia) {
      cam.x -= inercia.x * dt / cam.z; cam.y -= inercia.y * dt / cam.z;
      const k = Math.exp(-4.6 * dt); inercia.x *= k; inercia.y *= k;
      Object.assign(alvo, prender(cam));
      if (Math.hypot(inercia.x, inercia.y) < 12) { inercia = null; voltarAoPais(); contarArea(); }
      vivo = true;
    }
    agrupar();
    const puxa = Math.min(1, dt * 11);
    for (const o of cidades) {
      if (t < o.quando) { if (o.r !== o.alvo) vivo = true; continue; }
      const ax = o.lider ? o.lider.x - o.x : 0, ay = o.lider ? o.lider.y - o.y : 0; // quem entra no grupo anda até ele
      if (o.mx !== ax || o.my !== ay) {
        if (Math.hypot(ax - o.mx, ay - o.my) * cam.z < 0.4) { o.mx = ax; o.my = ay; } else { o.mx += (ax - o.mx) * puxa; o.my += (ay - o.my) * puxa; vivo = true; }
      }
      const d = o.alvo - o.r, w = 17;
      if (Math.abs(d) < 0.03 && Math.abs(o.v) < 0.05) { o.r = o.alvo; o.v = 0; continue; }
      o.v += (d * w * w - 1.25 * w * o.v) * dt;
      o.r = Math.max(0, o.r + o.v * dt);
      vivo = true;
    }
    const l = estado.lugar, rAlvo = l && l.lat != null ? Math.max(l.tipo === "perto" ? 25 : 0, estado.raio) / 111 : 0;
    if (t < (raio.quando || 0)) vivo = true;
    else { raio.r += (rAlvo - raio.r) * Math.min(1, dt * 6); if (Math.abs(rAlvo - raio.r) > 0.002) vivo = true; else raio.r = rAlvo; }
    if (destaque && destaque.a < 1) { destaque.a = parado.matches ? 1 : Math.min(1, destaque.a + dt * 1.6); vivo = true; }
    for (const m of malhas.values()) if (m.a < 1) { m.a = Math.min(1, m.a + dt * 3); vivo = true; }
    ondas = ondas.filter((o) => t - o.t < 1100);
    if (ondas.length) vivo = true;
    desenho(t);
    if (vivo) requestAnimationFrame(quadro); else rodando = false;
  }
  const noMundo = (dy = 0) => c.setTransform(D * cam.z, 0, 0, D * cam.z, D * (W / 2 - cam.x * cam.z), D * (H / 2 - cam.y * cam.z + dy));
  const naFolha = () => c.setTransform(D, 0, 0, D, 0, 0);
  function desenho(t) {
    naFolha();
    c.clearRect(0, 0, W, H);
    const perto = Math.min(1, Math.max(0, (cam.z - 40) / 50)), l = estado.lugar;
    if (brasil) { // terra com relevo, divisas dos estados e, de perto, dos municípios; só o que está à vista
      const vx0 = cam.x - W / 2 / cam.z, vx1 = cam.x + W / 2 / cam.z, vy0 = cam.y - H / 2 / cam.z, vy1 = cam.y + H / 2 / cam.z;
      const aVista = (e) => e.x1 > vx0 && e.x0 < vx1 && e.y1 > vy0 && e.y0 < vy1, ufs = [...brasil.ufs].filter(([, e]) => aVista(e));
      noMundo(); c.lineJoin = "round";
      c.strokeStyle = T.relevo; c.lineWidth = 7 / cam.z; for (const [, e] of ufs) c.stroke(e.caminho); // a costa
      c.fillStyle = T.terra; for (const [, e] of ufs) c.fill(e.caminho);
      if (perto > 0) {
        c.strokeStyle = T.municipio; c.lineWidth = 1 / cam.z;
        for (const [uf] of ufs) {
          const m = carregarMalha(uf);
          if (!m.partes.length) continue;
          c.globalAlpha = perto * m.a;
          m.partes.forEach((p, i) => { if (!aVista(p)) return; const tom = (i * 7) % 3; if (tom) { c.fillStyle = tom === 1 ? T.tom1 : T.tom2; c.fill(p.caminho); } c.stroke(p.caminho); });
        }
        c.globalAlpha = 1;
      }
      if (destaque) {
        const e = brasil.ufs.get(destaque.uf);
        c.globalAlpha = destaque.a * (destaque.cidade ? 0.25 : 0.8); c.fillStyle = T.realce; if (e) c.fill(e.caminho);
        if (destaque.cidade) { if (!destaque.caminho) destaque.caminho = acharMunicipio(destaque); if (destaque.caminho) { c.globalAlpha = destaque.a * 0.75; c.fill(destaque.caminho); } }
        c.globalAlpha = 1;
      }
      c.strokeStyle = T.divisa; c.lineWidth = Math.min(2.2, 0.9 + perto * 1.3) / cam.z; for (const [, e] of ufs) c.stroke(e.caminho);
      const eleito = destaque && !destaque.cidade && brasil.ufs.get(destaque.uf), apontado = sobreUf && brasil.ufs.get(sobreUf);
      if (apontado && apontado !== eleito) { c.fillStyle = T.realce; c.fill(apontado.caminho); c.strokeStyle = T.vizinha; c.lineWidth = 1.6 / cam.z; c.stroke(apontado.caminho); }
      if (eleito) { c.globalAlpha = destaque.a; c.strokeStyle = T.prova; c.lineWidth = 2 / cam.z; c.stroke(eleito.caminho); c.globalAlpha = 1; }
      naFolha();
    }
    if (cam.z > 110) {
      c.globalAlpha = Math.min(1, (cam.z - 110) / 60); c.fillStyle = T.cidade; c.beginPath();
      for (const o of todas) { const [x, y] = naTela(o); if (x < -4 || y < -4 || x > W + 4 || y > H + 4) continue; c.moveTo(x + 2, y); c.arc(x, y, 2, 0, 7); }
      c.fill();
    }
    c.globalAlpha = 1;
    if (raio.r > 0.01 && l && l.lat != null) {
      const [x, y] = naTela({ x: px(l.lon), y: py(l.lat) });
      c.beginPath(); c.arc(x, y, raio.r * cam.z, 0, 7);
      c.fillStyle = T.rotulo; c.strokeStyle = T.prova; c.lineWidth = 1.5;
      c.globalAlpha = 0.06; c.fill(); c.globalAlpha = 0.6; c.stroke(); c.globalAlpha = 1;
    }
    const escala = Math.max(0.62, Math.min(2.4, 0.45 + cam.z / 42)) * (W < 700 ? 0.82 : 1);
    if (l) { // fora do lugar buscado: apagadas, mas dá para tocar
      c.fillStyle = T.prova; c.globalAlpha = 0.24; c.beginPath();
      for (const o of cidades) { if (o.n || !o.fora) continue; const [x, y] = naTela(o), q = (1.8 + Math.sqrt(o.fora) * 0.9) * escala; if (x < -30 || y < -30 || x > W + 30 || y > H + 30) continue; c.moveTo(x + q, y); c.arc(x, y, q, 0, 7); }
      c.fill(); c.globalAlpha = 1;
    }
    c.fillStyle = T.prova; c.strokeStyle = T.realce; c.lineWidth = 1.5;
    const bola = (o, q) => {
      const [x, y] = ondeEsta(o);
      if (q < 0.1 || x < -60 || y < -60 || x > W + 60 || y > H + 60) return;
      c.beginPath(); c.arc(x, y, q, 0, 7); c.fill(); c.stroke();
    };
    for (const o of cidades.filter((q) => q.r >= 0.1).sort((a, b) => a.r - b.r)) bola(o, o.r); // as maiores por cima, com o número limpo
    for (const q of ondas) {
      if (t < q.t) continue;
      const k = Math.max(0, t - q.t) / 1100, [x, y] = naTela(q.o), e = 1 - (1 - k) ** 3;
      c.beginPath(); c.arc(x, y, q.o.r + e * 46, 0, 7);
      c.strokeStyle = T.prova; c.globalAlpha = 0.7 * (1 - k); c.lineWidth = 2.5; c.stroke(); c.globalAlpha = 1;
    }
    const foco = cabeca(linhaSobre || sobre || aberta || tocada);
    if (foco) { const [x, y] = naTela(foco); c.beginPath(); c.arc(x, y, Math.max(5, foco.r) + 4, 0, 7); c.strokeStyle = T.rotulo; c.lineWidth = 2; c.stroke(); }
    rotulos(foco);
    if (tocada && !estreito()) porCartao();
  }
  function rotulos(foco) { // só as maiores, sem um nome por cima do outro; de perto, o número de provas no ponto
    const f = folgas(), postos = [], numeros = [], max = W < 700 ? 16 : 34, esq = estreito() ? 4 : f.e - 20, fim = W - (aberta && !estreito() ? 444 : 4), teto = estreito() ? f.t - 10 : 14;
    const tam = W < 700 ? 13 : 15;
    c.textBaseline = "middle"; c.lineJoin = "round";
    const aVista = (o) => { const [x, y] = ondeEsta(o); return x > -20 && y > -20 && x < W + 20 && y < H + 20; };
    for (const o of cidades) o.nomeEm = null;
    const lista = cidades.filter((o) => (o.r > 0.6 || o === foco) && aVista(o)).sort((a, b) => (b === foco) - (a === foco) || b.soma - a.soma).slice(0, 260);
    const bolas = lista.map((o) => { const [x, y] = ondeEsta(o), q = o.r + 1; return { o, a: x - q, b: y - q, c: x + q, d: y + q }; });
    const bate = (k, cx) => k.a < cx.c && k.c > cx.a && k.b < cx.d && k.d > cx.b;
    for (const o of lista) {
      const [x, y] = ondeEsta(o), q = o.r;
      if (x < -20 || y < -20 || x > W + 20 || y > H + 20) continue;
      if (q > 7 && o.soma > 1 && !numeros.some((k) => Math.hypot(k.x - x, k.y - y) < k.q * 0.6 + q * 0.6)) {
        numeros.push({ x, y, q });
        c.font = `650 ${Math.min(16, Math.max(11, q * 0.78))}px "Instrument Sans", system-ui, sans-serif`; c.textAlign = "center"; c.fillStyle = T.numero; c.fillText(o.soma, x, y + 1); c.textAlign = "left"; }
      if (postos.length >= max) continue;
      c.font = `600 ${tam}px "Instrument Sans", system-ui, sans-serif`;
      const anel = o === foco ? 6 : 0, w = c.measureText(o.nome).width; // o anel da cidade escolhida pede mais espaço; à direita, à esquerda, embaixo ou em cima da bola
      const lugar = [[x + q + 7 + anel, y], [x - q - 7 - anel - w, y], [x - w / 2, y + q + 11], [x - w / 2, y - q - 11], [x, y + q + 11], [x - w, y + q + 11], [x, y - q - 11], [x - w, y - q - 11]].find(([v, u]) => {
        const cx = { a: v - 3, b: u - 8, c: v + w + 3, d: u + 8 };
        return cx.a > esq && cx.c < fim && !postos.some((k) => bate(k, cx)) && !bolas.some((k) => k.o !== o && bate(k, cx));
      });
      if (!lugar || lugar[1] < teto || lugar[1] > H - 14) continue;
      const [x0, y0] = lugar, cx = { a: x0 - 3, b: y0 - 10, c: x0 + w + 3, d: y0 + 10 };
      postos.push(cx);
      o.nomeEm = cx;
      c.globalAlpha = o === foco ? 1 : Math.min(1, o.r / 4);
      c.lineWidth = 4; c.strokeStyle = T.terra; c.strokeText(o.nome, x0, y0);
      c.fillStyle = T.rotulo; c.fillText(o.nome, x0, y0);
      c.globalAlpha = 1;
    }
    postos.push(...bolas); // nome nenhum passa por baixo de um ponto
    if (cam.z > 110) { // vizinhança: nome das outras cidades, bem claro
      c.font = `500 ${tam - 1}px "Instrument Sans", system-ui, sans-serif`;
      c.fillStyle = T.vizinha; c.globalAlpha = Math.min(1, (cam.z - 110) / 60);
      let k = 0;
      for (const o of cam.z > 330 ? [...regioes, ...todas] : todas) {
        const [x, y] = naTela(o);
        if (x < esq || y < teto || x > fim || y > H - 14 || porChave.get(o.nome + "|" + o.uf)?.r > 0.6) continue;
        const w = c.measureText(o.nome).width, cx = { a: x + 3, b: y - 11, c: x + w + 9, d: y + 11 };
        if (cx.c > fim || postos.some((q) => q.a < cx.c && q.c > cx.a && q.b < cx.d && q.d > cx.b)) continue;
        postos.push(cx); c.fillText(o.nome, x + 6, y);
        if (++k > 26) break;
      }
      c.globalAlpha = 1;
    }
  }

  // ---------- contornos (IBGE): cada anel vem como diferenças em milésimos de grau ----------
  function tracar(aneis) {
    const k = new Path2D(); let x0 = 99, y0 = 99, x1 = -99, y1 = -99;
    for (const a of aneis) {
      let lon = 0, lat = 0;
      for (let i = 0; i < a.length; i += 2) {
        lon += a[i]; lat += a[i + 1];
        const x = px(lon / 1000), y = py(lat / 1000);
        if (i) k.lineTo(x, y); else k.moveTo(x, y);
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
      k.closePath();
    }
    return { caminho: k, x0, y0, x1, y1 };
  }
  function carregarMalha(uf) {
    if (!malhas.has(uf)) {
      const m = { a: 1, partes: [] };
      malhas.set(uf, m);
      lerJson(`dados/mapa/${uf}.json`).then((l) => {
        m.partes = l.map(tracar);
        m.a = parado.matches ? 1 : 0;
        acordar();
      }).catch(() => {}); // sem os municípios, o mapa segue com os estados
    }
    return malhas.get(uf);
  }
  function acharMunicipio(o) {
    const m = carregarMalha(o.uf).partes.find((p) => o.x >= p.x0 && o.x <= p.x1 && o.y >= p.y0 && o.y <= p.y1 && aux.isPointInPath(p.caminho, o.x, o.y));
    return m ? m.caminho : null;
  }
  // capa da prova sem foto: o pedaço do mapa em volta da cidade
  Modelo.capa = (p) => {
    if (p.lat == null) return null;
    const m = document.createElement("canvas"), x = m.getContext("2d"), L = 440, A = 190, z = 105, d = Math.min(2, devicePixelRatio || 1);
    m.className = "mapinha";
    m.width = L * d; m.height = A * d;
    m.setAttribute("role", "img");
    m.setAttribute("aria-label", `${p.cidade} no mapa`);
    const ox = px(p.lon), oy = py(p.lat), ponto = (o) => [(o.x - ox) * z + L / 2, (o.y - oy) * z + A / 2];
    x.setTransform(d * z, 0, 0, d * z, d * (L / 2 - ox * z), d * (A / 2 - oy * z));
    if (brasil) { x.fillStyle = T.terra; x.fill(brasil.tudo); x.strokeStyle = T.divisa; x.lineWidth = 1.6 / z; x.stroke(brasil.tudo); }
    x.setTransform(d, 0, 0, d, 0, 0);
    const bola = (o, r) => { const [a, b] = ponto(o); if (a > -20 && b > -20 && a < L + 20 && b < A + 20) { x.moveTo(a + r, b); x.arc(a, b, r, 0, 7); } };
    x.fillStyle = T.cidade; x.beginPath(); for (const o of todas) bola(o, 2.2); x.fill();
    x.fillStyle = x.strokeStyle = T.prova;
    x.globalAlpha = 0.35; x.beginPath(); for (const o of cidades) if (o.n) bola(o, 4); x.fill();
    for (const [r, a] of [[62, 0.12], [38, 0.3]]) { x.globalAlpha = a; x.lineWidth = 1.5; x.beginPath(); x.arc(L / 2, A / 2, r, 0, 7); x.stroke(); }
    x.globalAlpha = 1; x.beginPath(); x.arc(L / 2, A / 2, 10, 0, 7); x.fill();
    return m;
  };

  // ---------- cartão da cidade tocada ----------
  const provasDe = (o) => { const t = criarTeste({ lugar: true }); return estado.provas.filter((p) => p.cidade === o.nome && p.uf === o.uf && t(p)).sort((a, b) => (a.data < b.data ? -1 : 1)); };
  function fecharCartao() { if (!tocada) return; tocada = null; cartao.hidden = true; document.body.classList.remove("com-cartao"); acordar(); }
  function abrirCartao(o) {
    const provas = provasDe(o);
    if (!provas.length) return;
    tocada = o;
    const topo = criar("header"), x = criar("button", "redondo"), ul = criar("ul");
    x.type = "button"; x.setAttribute("aria-label", "Fechar"); x.append(icone("fechar"));
    x.addEventListener("click", () => { fecharCartao(); tela.focus({ preventScroll: true }); });
    const nome = criar("h2", "", o.nome); nome.append(criar("small", "", ` ${o.uf} · ${nProvas(provas.length)}`));
    topo.append(nome, x);
    ul.append(...provas.slice(0, estreito() ? 2 : 3).map((p) => {
      const li = criar("li"), a = criar("a"), t = criar("span"), preco = p.preco_min ? reais.format(p.preco_min).replace(/,00$/, "") : gratuita(p) || p.preco_min === 0 ? "Grátis" : "";
      const kms = (p.km || []).length ? [...p.km].sort((q, w) => q - w).slice(0, 4).map(kmTexto).join(" · ") + " km" : "";
      a.href = "?prova=" + encodeURIComponent(p.id);
      t.append(criar("b", "", p.nome), criar("small", "", [kms, preco].filter(Boolean).join("  ·  ")));
      a.append(blocoData(p.data), t);
      a.addEventListener("click", (ev) => abrirPeloLink(ev, p, kmAte(p)));
      li.append(a);
      return li;
    }));
    cartao.replaceChildren(topo, ul);
    if (provas.length > ul.childElementCount) {
      const b = criar("button", "botao", `Ver as ${provas.length} provas`);
      b.type = "button";
      b.addEventListener("click", () => { aplicar({ lugar: { tipo: "cidade", cidade: o.nome, uf: o.uf, lat: o.lat, lon: o.lon }, raio: 0 }); Modelo.modo("lista"); });
      cartao.append(b);
    }
    cartao.hidden = false;
    document.body.classList.add("com-cartao");
    acordar();
  }
  function porCartao() { // no computador, o cartão acompanha o ponto
    const [x, y] = naTela(tocada), f = folgas(), w = cartao.offsetWidth, h = cartao.offsetHeight, dir = x + 26 + w < W - f.d + 40;
    cartao.style.transform = `translate(${Math.round(Math.max(f.e - 20, Math.min(W - w - 20, dir ? x + 26 : x - 26 - w)))}px, ${Math.round(Math.max(16, Math.min(H - h - 16, y - h / 2)))}px)`;
  }
  function abrirGrupo(o) { // várias cidades na mesma bolinha: aproxima até elas se separarem
    mexeu(); fecharCartao();
    if (aberta && !estreito()) fecharLado();
    const xs = o.grupo.map((q) => q.x), ys = o.grupo.map((q) => q.y), f = folgas(), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const cabe = Math.min(Math.max(80, W - f.e - f.d) / Math.max(0.02, (x1 - x0) * 1.3), Math.max(80, H - f.t - f.b) / Math.max(0.02, (y1 - y0) * 1.3)), z = Math.min(3200, Math.max(cam.z * 1.8, cabe));
    voar({ z, x: (x0 + x1) / 2 + (f.d - f.e) / 2 / z, y: (y0 + y1) / 2 + (f.b - f.t) / 2 / z });
    contarArea();
  }
  // de longe, tocar em um estado (fora das bolinhas) vai até ele e lista as provas
  function estadoEm(x, y) {
    if (!brasil || cam.z > 62) return null;
    const a = (x - W / 2) / cam.z + cam.x, b = (y - H / 2) / cam.z + cam.y;
    for (const [uf, e] of brasil.ufs) if (a >= e.x0 && a <= e.x1 && b >= e.y0 && b <= e.y1 && aux.isPointInPath(e.caminho, a, b)) return uf;
    return null;
  }
  function tocar(o) {
    if (o.grupo.length > 1) return abrirGrupo(o);
    mexeu();
    if (aberta && !estreito()) fecharLado();
    ondas.push({ o, t: performance.now() });
    const f = folgas(), z = Math.max(cam.z, 95), baixo = estreito() ? 120 : 0;
    voar({ z, x: o.x + (f.d - f.e) / 2 / z, y: o.y + (f.b + baixo - f.t) / 2 / z });
    contarArea();
    abrirCartao(o);
  }

  // ---------- provas na parte do mapa que está à vista ----------
  function vista() {
    const k = voo ? alvo : cam, f = folgas(), a = [(f.e - 20 - W / 2) / k.z + k.x, (f.t - 20 - H / 2) / k.z + k.y, (W - f.d + 20 - W / 2) / k.z + k.x, (H - f.b + 20 - H / 2) / k.z + k.y];
    return [lonDe(a[0]), latDe(a[3]), lonDe(a[2]), latDe(a[1])].map((v) => Math.round(v * 1000) / 1000);
  }
  function voltarAoPais() { // o mapa foi solto no mar: volta até a cidade mais próxima
    const f = folgas(), z = cam.z, x0 = cam.x + (f.e - W / 2) / z, x1 = cam.x + (W - f.d - W / 2) / z, y0 = cam.y + (f.t - H / 2) / z, y1 = cam.y + (H - f.b - H / 2) / z;
    let perto = null, dist = Infinity;
    for (const o of todas) { const dx = o.x < x0 ? o.x - x0 : o.x > x1 ? o.x - x1 : 0, dy = o.y < y0 ? o.y - y0 : o.y > y1 ? o.y - y1 : 0, d = Math.hypot(dx, dy); if (!d) return; if (d < dist) { dist = d; perto = [dx, dy]; } }
    if (!perto) return;
    const mx = Math.min(140 / z, (x1 - x0) / 3), my = Math.min(140 / z, (y1 - y0) / 3); // um pouco para dentro
    voar(prender({ z, x: cam.x + perto[0] + Math.sign(perto[0]) * mx, y: cam.y + perto[1] + Math.sign(perto[1]) * my }), 380);
  }
  let areaN = null;
  function contarArea() {
    const largo = !estreito(), valendo = livre && (largo || Modelo.atual !== "lista") && cidades.length;
    if (!valendo) { if (areaN !== null) { areaN = null; el.contagem.textContent = el.contagem.dataset.busca || el.contagem.textContent; } daqui.hidden = true; return; }
    const [a, b, d, e] = vista(), semL = estado.lugar;
    areaN = cidades.reduce((s, o) => s + (o.lon >= a && o.lon <= d && o.lat >= b && o.lat <= e ? (semL ? o.fora : o.n) : 0), 0);
    if (largo) { daqui.hidden = !areaN; daqui.textContent = areaN === 1 ? "Ver 1 prova daqui" : `Ver ${inteiro.format(areaN)} provas daqui`; } else el.contagem.textContent = `${nProvas(areaN)} aqui`;
  }
  const daqui = $("ver-area");
  daqui.addEventListener("click", () => Modelo.listarArea());
  Modelo.listarArea = () => { // "Ver lista" depois de mexer no mapa: só o que está à vista
    if (!livre || !areaN) return false;
    const v = vista();
    areaN = null; daqui.hidden = true;
    aplicar({ lugar: { tipo: "area", caixa: v } });
    Modelo.modo("lista");
    return true;
  };

  // ---------- dedo, mouse e teclado ----------
  const debaixo = (x, y, mouse) => {
    let melhor = null, dist = mouse ? 10 : 22;
    for (const o of cidades) { if (!o.soma && (o.n || !(estado.lugar && o.fora))) continue; const [a, b] = naTela(o), d = Math.hypot(a - x, b - y) - o.r + (o.n ? 0 : 4); if (d < dist) { dist = d; melhor = o; } }
    const folga = mouse ? 2 : 8; // o nome da cidade vale como o ponto
    return melhor || cidades.find((o) => o.nomeEm && x > o.nomeEm.a - folga && x < o.nomeEm.c + folga && y > o.nomeEm.b - folga && y < o.nomeEm.d + folga) || null;
  };
  function aproximar(fator, x = null, y = null, dura = 260) {
    const f = folgas();
    if (x === null) { x = (f.e + W - f.d) / 2; y = (f.t + H - f.b) / 2; }
    const base = voo && voo.curto ? alvo : cam, z = Math.min(3200, Math.max(zMin(), base.z * fator)), mx = (x - W / 2) / base.z + base.x, my = (y - H / 2) / base.z + base.y;
    mexeu();
    voar(prender({ z, x: mx - (x - W / 2) / z, y: my - (y - H / 2) / z }), dura);
  }
  const dedos = new Map();
  let volteando = 0;
  let gesto = null, ultimoToque = null;
  const local = (ev) => { const b = tela.getBoundingClientRect(); return [ev.clientX - b.left, ev.clientY - b.top]; };
  const pinca = () => { const [a, b] = [...dedos.values()]; return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, d: Math.max(10, Math.hypot(a[0] - b[0], a[1] - b[1])) }; };
  tela.addEventListener("pointerdown", (ev) => {
    if (ev.button) return;
    tela.setPointerCapture(ev.pointerId);
    dedos.set(ev.pointerId, local(ev));
    clearTimeout(Modelo.subida);
    inercia = null; dica.hidden = true;
    if (voo) { voo = null; Object.assign(alvo, cam); }
    if (dedos.size === 1) { const [x, y] = local(ev); gesto = { x, y, andou: false, vx: 0, vy: 0, t: ev.timeStamp }; } else if (dedos.size === 2) { gesto = { ...gesto, andou: true, p: pinca() }; mexeu(); }
  });
  tela.addEventListener("pointermove", (ev) => {
    const [x, y] = local(ev);
    if (!dedos.has(ev.pointerId)) { if (ev.pointerType === "mouse") apontar(x, y); return; }
    const [ax, ay] = dedos.get(ev.pointerId);
    dedos.set(ev.pointerId, [x, y]);
    if (!gesto) return;
    if (dedos.size >= 2 && gesto.p) {
      const n = pinca(), z = Math.min(3200, Math.max(zMin(), cam.z * n.d / gesto.p.d)), mx = (gesto.p.x - W / 2) / cam.z + cam.x, my = (gesto.p.y - H / 2) / cam.z + cam.y;
      cam.z = z; cam.x = mx - (n.x - W / 2) / z; cam.y = my - (n.y - H / 2) / z;
      gesto.p = n;
    } else {
      if (!gesto.andou) { if (Math.hypot(x - gesto.x, y - gesto.y) < 7) return; gesto.andou = true; mexeu(); tela.classList.add("pegando"); }
      const dt = Math.max(8, ev.timeStamp - gesto.t) / 1000;
      gesto.vx = gesto.vx * 0.6 + (x - ax) / dt * 0.4; gesto.vy = gesto.vy * 0.6 + (y - ay) / dt * 0.4; gesto.t = ev.timeStamp;
      cam.x -= (x - ax) / cam.z; cam.y -= (y - ay) / cam.z;
    }
    Object.assign(alvo, prender(cam));
    acordar();
  });
  const largar = (ev) => {
    if (!dedos.delete(ev.pointerId)) return;
    if (dedos.size) { gesto = { ...gesto, p: null, vx: 0, vy: 0, t: ev.timeStamp }; return; }
    const g = gesto;
    gesto = null;
    tela.classList.remove("pegando");
    if (!g || ev.type === "pointercancel") return contarArea();
    if (g.andou) {
      if (!parado.matches && ev.timeStamp - g.t < 60 && Math.hypot(g.vx, g.vy) > 120) { const k = Math.min(1, 1500 / Math.hypot(g.vx, g.vy)); inercia = { x: g.vx * k, y: g.vy * k }; acordar(); } else voltarAoPais(); // embalo com limite: um puxão não joga o mapa para longe
      return contarArea();
    }
    const o = debaixo(g.x, g.y, ev.pointerType === "mouse"), agora = ev.timeStamp;
    if (o) { ultimoToque = null; tocar(o); return; }
    if (ultimoToque && agora - ultimoToque.t < 320 && Math.hypot(ultimoToque.x - g.x, ultimoToque.y - g.y) < 30) { ultimoToque = null; aproximar(2.2, g.x, g.y, 320); return; }
    const uf = estadoEm(g.x, g.y);
    if (uf && !(estado.lugar && estado.lugar.tipo === "uf" && estado.lugar.uf === uf)) { sobreUf = null; dica.hidden = true; aplicar({ lugar: { tipo: "uf", uf } }); return; }
    ultimoToque = { t: agora, x: g.x, y: g.y };
    fecharCartao();
    if (Modelo.atual === "lista" && estreito()) Modelo.modo("mapa");
  };
  tela.addEventListener("pointerup", largar);
  tela.addEventListener("pointercancel", largar);
  tela.addEventListener("wheel", (ev) => { ev.preventDefault(); const [x, y] = local(ev); aproximar(Math.exp(-Math.max(-240, Math.min(240, ev.deltaY * (ev.deltaMode ? 30 : 1))) * (ev.ctrlKey ? 0.008 : 0.0028)), x, y, 200); }, { passive: false });
  tela.addEventListener("keydown", (ev) => {
    const passo = { ArrowLeft: [-90, 0], ArrowRight: [90, 0], ArrowUp: [0, -90], ArrowDown: [0, 90] }[ev.key];
    if (passo) { ev.preventDefault(); mexeu(); voar(prender({ z: alvo.z, x: alvo.x + passo[0] / alvo.z, y: alvo.y + passo[1] / alvo.z }), 200); clearTimeout(volteando); volteando = setTimeout(voltarAoPais, 700); }
    else if (ev.key === "+" || ev.key === "=") aproximar(1.7);
    else if (ev.key === "-") aproximar(1 / 1.7);
  });
  function apontar(x, y) {
    const o = debaixo(x, y, true), uf = o ? null : estadoEm(x, y);
    if (uf !== sobreUf) { sobreUf = uf; tela.classList.toggle("mao", !!(o || uf)); acordar(); }
    if (o !== sobre) { sobre = o; tela.classList.toggle("mao", !!(o || uf)); dica.hidden = !o || o === tocada; if (o) dica.replaceChildren(o.grupo.length > 1 ? `${o.nome} e mais ${o.grupo.length - 1} ${o.grupo.length > 2 ? "cidades" : "cidade"}` : `${o.nome} – ${o.uf}`, criar("small", "", nProvas(o.soma || o.fora))); acordar(); }
    if (o) { const [a, b] = naTela(o); dica.style.transform = `translate(${Math.min(W - dica.offsetWidth - 8, Math.max(8, a - dica.offsetWidth / 2))}px, ${Math.max(8, b - o.r - 58)}px)`; }
  }
  tela.addEventListener("pointerleave", () => { sobre = sobreUf = null; dica.hidden = true; acordar(); });
  $("mais-perto").addEventListener("click", () => aproximar(1.9));
  $("mais-longe").addEventListener("click", () => aproximar(1 / 1.9));
  volta.addEventListener("click", () => {
    if (!el.lado.hidden) fecharLado();
    fecharCartao();
    if (estado.lugar) { tirarLugar(); mudou(); clearTimeout(Modelo.subida); } // só o lugar sai; distância, mês e valor continuam
    livre = false; caixa = null;
    Modelo.modo("inicio"); enquadrar(false); contarArea();
    volta.hidden = true;
  });
  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && !ev.defaultPrevented && tocada && !document.querySelector("dialog[open]") && el.lado.hidden) fecharCartao(); });
  el.lista.addEventListener("pointerover", (ev) => {
    const li = ev.pointerType === "mouse" && ev.target.closest("[data-prova]"), p = li && estado.provas.find((x) => x.id === li.dataset.prova);
    const o = p ? porChave.get(p.cidade + "|" + p.uf) : null;
    if (o !== linhaSobre) { linhaSobre = o; if (o && !parado.matches) ondas = [{ o: cabeca(o), t: performance.now() }]; acordar(); }
  });
  el.lista.addEventListener("pointerleave", () => { linhaSobre = null; acordar(); });

  lerJson("dados/mapa/BR.json").then((l) => {
    brasil = { tudo: new Path2D(), ufs: new Map() };
    for (const [uf, aneis] of Object.entries(l)) { const e = tracar(aneis); brasil.ufs.set(uf, e); brasil.tudo.addPath(e.caminho); }
    acordar();
  });
  lerJson("dados/regioes.json").then((l) => { regioes = l.map(([nome, uf, lat, lon]) => ({ nome, uf, x: px(lon), y: py(lat) })); acordar(); }).catch(() => {});
  extras.then(([, l]) => { todas = l.map(([nome, uf, lat, lon]) => ({ nome, uf, x: px(lon), y: py(lat) })); acordar(); });
  new MutationObserver(() => { lerCores(); if (W) desenho(performance.now()); acordar(); }).observe(document.documentElement, { attributeFilter: ["data-tema"] });
  new ResizeObserver(tamanho).observe(tela.parentElement);
  document.fonts?.ready.then(acordar);
  tamanho();
  if (estado.provas.length) desenhar(); // as provas chegaram antes deste arquivo
})();
