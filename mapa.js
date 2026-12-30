"use strict";
// O mapa é a resposta. Cada ponto é uma cidade com prova; a busca acende os pontos e leva a câmera até lá.
Modelo.fichaSobDemanda = true;
Modelo.margem = () => (innerWidth < 1100 ? innerHeight * 0.46 + 10 : 76);
Modelo.linha = ({ p, km }, comData) => {
  const sit = situacao(p), li = criar("li", "p1");
  li.dataset.prova = p.id;
  const t = criar("div", "texto"), dados = criar("p", "dados");
  t.append(tituloCom(p, km), linhaOnde(p, km, comData));
  if ((p.km || []).length) dados.append(criar("span", "", [...p.km].sort((a, b) => a - b).slice(0, 5).map(kmTexto).join(" · ") + " km"));
  const preco = p.preco_min ? (p.preco_max && p.preco_max !== p.preco_min ? "a partir de " : "") + reais.format(p.preco_min).replace(/,00$/, "") : gratuita(p) || p.preco_min === 0 ? "Grátis" : "";
  if (preco) dados.append(criar("b", "", preco));
  if (dados.childElementCount) t.append(dados);
  if (p.data_incerta && !sit) t.appendChild(criar("p", "prazo", "Data a confirmar"));
  if (sit) t.appendChild(comIcone("p", "aviso " + sit, ...AVISO[sit]));
  else if (p.inscricoes_ate && diasAte(p.inscricoes_ate) <= 10) t.appendChild(criar("p", "prazo", textoPrazo(p)));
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
(() => {
  const tela = $("mapa-brasil"), c = tela.getContext("2d"), dica = $("dica"), volta = $("ver-brasil");
  const px = (lon) => lon + 75, py = (lat) => (6 - lat) * 1.03;
  const cam = { x: 20, y: 20, z: 10 }, alvo = { x: 20, y: 20, z: 10 };
  let voo = null, W = 0, H = 0, terra = [], todas = [], cidades = [], porChave = new Map(), rodando = false, antes = 0, primeira = true, sobre = null, linhaSobre = null, aberta = null, raio = { r: 0, a: 0 }, ondas = [];
  const parado = semMovimento;
  let T = {}; // cores do tema, lidas do CSS
  const lerCores = () => { const e = getComputedStyle(document.documentElement), v = (n) => e.getPropertyValue(n).trim(); T = { mag: v("--mag"), ponto: v("--ponto"), cidade: v("--cidade"), mar: v("--mar"), tinta: v("--tinta") }; };
  lerCores();
  const tamanho = () => {
    const d = Math.min(2, devicePixelRatio || 1), b = tela.getBoundingClientRect();
    W = b.width; H = b.height;
    tela.width = W * d; tela.height = H * d;
    c.setTransform(d, 0, 0, d, 0, 0);
    enquadrarCamera(true);
    acordar();
  };
  const naTela = (o) => [(o.x - cam.x) * cam.z + W / 2, (o.y - cam.y) * cam.z + H / 2];
  let caixa = null; // [x0, y0, x1, y1] do que precisa caber na tela
  function enquadrarCamera(jogo) {
    if (!W) return;
    const [x0, y0, x1, y1] = caixa || [1, 1, 41, 41], painel = aberta && W > 700 ? 440 : 0;
    const m = W < 700 ? 28 : painel ? 26 : 64, largura = Math.max(80, W - painel - m * 2), altura = Math.max(80, H - m * 2 - (W < 700 ? 20 : 0));
    alvo.z = Math.min(largura / Math.max(1.2, x1 - x0), altura / Math.max(1.2, y1 - y0));
    alvo.x = (x0 + x1) / 2 + painel / 2 / alvo.z;
    alvo.y = (y0 + y1) / 2 + (W < 700 ? 10 / alvo.z : 0);
    if (jogo) { Object.assign(cam, alvo); voo = null; }
    else if (Math.abs(alvo.z / cam.z - 1) > 0.002 || Math.hypot(alvo.x - cam.x, alvo.y - cam.y) * cam.z > 0.5) voo = { x: cam.x, y: cam.y, z: cam.z, t: performance.now(), dura: 650 + Math.min(550, 260 * Math.abs(Math.log(alvo.z / cam.z))) };
  }
  function montar() {
    porChave = new Map();
    for (const p of estado.provas) {
      if (p.lat == null) continue;
      const k = p.cidade + "|" + p.uf;
      if (!porChave.has(k)) porChave.set(k, { x: px(p.lon), y: py(p.lat), nome: p.cidade, uf: p.uf, lat: p.lat, lon: p.lon, n: 0, r: 0, v: 0, alvo: 0, quando: 0 });
    }
    cidades = [...porChave.values()];
  }
  Modelo.aoDesenhar = (r) => {
    Modelo.varal(r);
    if (!cidades.length) montar();
    const agora = performance.now(), ordem = new Map();
    for (const o of cidades) o.n = 0;
    r.forEach(({ p }, i) => { const o = porChave.get(p.cidade + "|" + p.uf); if (o) { if (!o.n) ordem.set(o, i); o.n++; } });
    const l = estado.lugar, vivos = cidades.filter((o) => o.n);
    // onda: parte do lugar buscado (ou do centro) para fora. Na chegada, os pontos acendem na ordem do calendário.
    const cx = l && l.lon != null ? px(l.lon) : vivos.reduce((s, o) => s + o.x, 0) / (vivos.length || 1), cy = l && l.lat != null ? py(l.lat) : vivos.reduce((s, o) => s + o.y, 0) / (vivos.length || 1);
    for (const o of cidades) {
      o.alvo = o.n ? 2.6 + Math.sqrt(o.n) * 1.55 : 0;
      o.quando = agora + (primeira ? 150 + 1300 * Math.sqrt((ordem.get(o) || 0) / (r.length || 1)) : Math.min(260, Math.hypot(o.x - cx, o.y - cy) * 12));
    }
    if (parado.matches) for (const o of cidades) { o.r = o.alvo; o.v = 0; }
    primeira = false;
    if (l && l.lat != null) { const g = Math.max(25, estado.raio) / 111 * 1.25; caixa = [cx - g, cy - g, cx + g, cy + g]; }
    else if (vivos.length && (l || vivos.length < 60)) {
      const xs = vivos.map((o) => o.x), ys = vivos.map((o) => o.y), f = 0.8;
      caixa = [Math.min(...xs) - f, Math.min(...ys) - f, Math.max(...xs) + f, Math.max(...ys) + f];
    } else caixa = null;
    volta.hidden = !caixa;
    enquadrarCamera(parado.matches);
    acordar();
  };
  Modelo.aoAbrir = (p) => { aberta = porChave.get(p.cidade + "|" + p.uf) || null; if (aberta) ondas.push({ o: aberta, t: performance.now() }); enquadrarCamera(parado.matches); acordar(); };
  Modelo.aoFechar = () => { aberta = null; enquadrarCamera(parado.matches); acordar(); };

  // capa da prova sem foto: o pedaço do mapa em volta da cidade
  Modelo.capa = (p) => {
    if (p.lat == null) return null;
    const m = document.createElement("canvas"), x = m.getContext("2d"), L = 440, A = 190, z = 105, d = Math.min(2, devicePixelRatio || 1);
    m.className = "mapinha";
    m.width = L * d; m.height = A * d;
    m.setAttribute("role", "img");
    m.setAttribute("aria-label", `${p.cidade} no mapa`);
    x.scale(d, d);
    const ox = px(p.lon), oy = py(p.lat), ponto = (o) => [(o.x - ox) * z + L / 2, (o.y - oy) * z + A / 2];
    const bola = (o, r) => { const [a, b] = ponto(o); if (a > -20 && b > -20 && a < L + 20 && b < A + 20) { x.moveTo(a + r, b); x.arc(a, b, r, 0, 7); } };
    x.fillStyle = T.cidade; x.beginPath(); for (const o of todas) bola(o, 2.2); x.fill();
    x.fillStyle = x.strokeStyle = T.mag;
    x.globalAlpha = 0.35; x.beginPath(); for (const o of cidades) if (o.n) bola(o, 4); x.fill();
    for (const [r, a] of [[62, 0.12], [38, 0.3]]) { x.globalAlpha = a; x.lineWidth = 1.5; x.beginPath(); x.arc(L / 2, A / 2, r, 0, 7); x.stroke(); }
    x.globalAlpha = 1; x.beginPath(); x.arc(L / 2, A / 2, 10, 0, 7); x.fill();
    return m;
  };

  function acordar() { if (!rodando) { rodando = true; antes = performance.now(); requestAnimationFrame(quadro); } }
  function quadro(t) {
    const dt = Math.min(0.032, Math.max(0.001, (t - antes) / 1000 || 0.016));
    antes = t;
    let vivo = false;
    // câmera: aproxima em volta do destino, que nunca sai da tela; mudar no meio parte de onde está
    if (voo) {
      const x = Math.min(1, Math.max(0, t - voo.t) / voo.dura), k = 1 - (1 - x) ** 4, z = Math.exp(Math.log(voo.z) + Math.log(alvo.z / voo.z) * k);
      const u = Math.abs(alvo.z / voo.z - 1) < 0.02 ? k : (1 / z - 1 / voo.z) / (1 / alvo.z - 1 / voo.z);
      cam.z = z; cam.x = voo.x + (alvo.x - voo.x) * u; cam.y = voo.y + (alvo.y - voo.y) * u;
      if (x >= 1) { Object.assign(cam, alvo); voo = null; }
      vivo = true;
    }
    for (const o of cidades) {
      if (t < o.quando) { if (o.r !== o.alvo) vivo = true; continue; }
      const d = o.alvo - o.r, w = 17;
      if (Math.abs(d) < 0.03 && Math.abs(o.v) < 0.05) { o.r = o.alvo; o.v = 0; continue; }
      o.v += (d * w * w - 1.25 * w * o.v) * dt;
      o.r = Math.max(0, o.r + o.v * dt);
      vivo = true;
    }
    const l = estado.lugar, rAlvo = l && l.lat != null ? Math.max(l.tipo === "perto" ? 25 : 0, estado.raio) / 111 : 0;
    raio.r += (rAlvo - raio.r) * Math.min(1, dt * 9);
    if (Math.abs(rAlvo - raio.r) > 0.004) vivo = true;
    ondas = ondas.filter((o) => t - o.t < 1100);
    if (ondas.length) vivo = true;
    desenho(t);
    if (vivo) requestAnimationFrame(quadro); else rodando = false;
  }
  function desenho(t) {
    c.clearRect(0, 0, W, H);
    const rt = Math.max(1.1, Math.min(3, cam.z * 0.115));
    c.fillStyle = T.ponto; c.globalAlpha = 1 - Math.min(1, Math.max(0, (cam.z - 45) / 70));
    c.beginPath();
    for (const o of terra) { const [x, y] = naTela(o); if (x < -5 || y < -5 || x > W + 5 || y > H + 5) continue; c.moveTo(x + rt, y); c.arc(x, y, rt, 0, 7); }
    c.fill(); c.globalAlpha = 1;
    // de perto aparecem todas as cidades do Brasil, bem claras, para dar a noção do lugar
    const perto = Math.min(1, Math.max(0, (cam.z - 45) / 70));
    if (perto > 0) {
      c.globalAlpha = perto; c.fillStyle = T.cidade; c.beginPath();
      for (const o of todas) { const [x, y] = naTela(o); if (x < -4 || y < -4 || x > W + 4 || y > H + 4) continue; c.moveTo(x + 2, y); c.arc(x, y, 2, 0, 7); }
      c.fill(); c.globalAlpha = 1;
    }
    const l = estado.lugar;
    if (raio.r > 0.02 && l && l.lat != null) {
      const [x, y] = naTela({ x: px(l.lon), y: py(l.lat) });
      c.beginPath(); c.arc(x, y, Math.max(0, raio.r) * cam.z, 0, 7);
      c.fillStyle = c.strokeStyle = T.mag; c.lineWidth = 1.5;
      c.globalAlpha = 0.08; c.fill(); c.globalAlpha = 0.6; c.stroke(); c.globalAlpha = 1;
    }
    const escala = Math.max(0.62, Math.min(2.1, 0.45 + cam.z / 42)) * (W < 700 ? 0.8 : 1);
    c.fillStyle = T.mag; c.strokeStyle = T.mar; c.lineWidth = 1;
    for (const o of cidades) {
      if (o.r < 0.1) continue;
      const [x, y] = naTela(o);
      if (x < -30 || y < -30 || x > W + 30 || y > H + 30) continue;
      c.globalAlpha = 0.86;
      c.beginPath(); c.arc(x, y, o.r * escala, 0, 7); c.fill();
      c.globalAlpha = 1; c.stroke();
    }
    for (const q of ondas) {
      const k = Math.max(0, t - q.t) / 1100, [x, y] = naTela(q.o), e = 1 - (1 - k) ** 3;
      c.beginPath(); c.arc(x, y, q.o.r * escala + e * 46, 0, 7);
      c.strokeStyle = T.mag; c.globalAlpha = 0.7 * (1 - k); c.lineWidth = 2.5; c.stroke(); c.globalAlpha = 1;
    }
    const foco = linhaSobre || sobre || aberta;
    if (foco) { const [x, y] = naTela(foco); c.beginPath(); c.arc(x, y, Math.max(4, foco.r * escala) + 5, 0, 7); c.strokeStyle = T.tinta; c.lineWidth = 2; c.stroke(); }
    nomes(escala, foco);
  }
  function nomes(escala, foco) { // só as maiores, sem um nome por cima do outro
    const postos = [], fim = aberta && W > 700 ? W - 444 : W, max = W < 700 ? 6 : cam.z < 30 ? 9 : 16;
    c.font = `600 ${W < 700 ? 13 : 15}px "Instrument Sans", system-ui, sans-serif`;
    c.textBaseline = "middle";
    const lista = cidades.filter((o) => o.r > 0.6 && o.n).sort((a, b) => (b === foco) - (a === foco) || b.n - a.n).slice(0, 60);
    for (const o of lista) {
      if (postos.length >= max) break;
      const [x, y] = naTela(o), w = c.measureText(o.nome).width, x0 = x + o.r * escala + 7;
      const cx = { a: x0 - 3, b: y - 11, c: x0 + w + 3, d: y + 11 };
      if (x < 4 || cx.c > fim - 4 || y < 14 || y > H - 14 || postos.some((q) => q.a < cx.c && q.c > cx.a && q.b < cx.d && q.d > cx.b)) continue;
      postos.push(cx);
      c.globalAlpha = Math.min(1, o.r / 4);
      c.lineWidth = 4; c.strokeStyle = T.mar; c.lineJoin = "round";
      c.strokeText(o.nome, x0, y);
      c.fillStyle = T.tinta; c.fillText(o.nome, x0, y);
      c.globalAlpha = 1;
    }
  }
  // tocar no ponto escolhe a cidade
  const debaixo = (ev) => {
    const b = tela.getBoundingClientRect(), mx = ev.clientX - b.left, my = ev.clientY - b.top;
    let melhor = null, dist = ev.pointerType === "mouse" ? 16 : 26;
    for (const o of cidades) { if (!o.n) continue; const [x, y] = naTela(o), d = Math.hypot(x - mx, y - my) - o.r * 0.6; if (d < dist) { dist = d; melhor = o; } }
    return melhor;
  };
  tela.addEventListener("pointermove", (ev) => {
    if (ev.pointerType !== "mouse") return;
    const o = debaixo(ev);
    if (o !== sobre) { sobre = o; tela.classList.toggle("mao", !!o); dica.hidden = !o; if (o) dica.replaceChildren(`${o.nome} – ${o.uf}`, criar("small", "", nProvas(o.n))); acordar(); }
    if (o) { const [x, y] = naTela(o); dica.style.transform = `translate(${Math.min(W - dica.offsetWidth - 8, Math.max(8, x - dica.offsetWidth / 2))}px, ${Math.max(8, y - o.r - 52)}px)`; }
  });
  tela.addEventListener("pointerleave", () => { sobre = null; dica.hidden = true; acordar(); });
  tela.addEventListener("click", (ev) => {
    const o = debaixo(ev);
    if (!o) return;
    dica.hidden = true; sobre = null;
    ondas.push({ o, t: performance.now() });
    aplicar({ lugar: { tipo: "cidade", cidade: o.nome, uf: o.uf, lat: o.lat, lon: o.lon }, raio: estado.raio || 50 });
  });
  volta.addEventListener("click", () => { limparTudo(); if (!el.lado.hidden) fecharLado(); mudou(); });
  el.lista.addEventListener("pointerover", (ev) => {
    const li = ev.pointerType === "mouse" && ev.target.closest("[data-prova]"), p = li && estado.provas.find((x) => x.id === li.dataset.prova);
    const o = p ? porChave.get(p.cidade + "|" + p.uf) : null;
    if (o !== linhaSobre) { linhaSobre = o; if (o && !parado.matches) ondas = [{ o, t: performance.now() }]; acordar(); }
  });
  el.lista.addEventListener("pointerleave", () => { linhaSobre = null; acordar(); });
  lerJson("dados/brasil-pontos.json").then((l) => { terra = l.map(([lon, lat]) => ({ x: px(lon), y: py(lat) })); acordar(); });
  extras.then(([, l]) => { todas = l.map(([, , lat, lon]) => ({ x: px(lon), y: py(lat) })); acordar(); });
  new MutationObserver(() => { lerCores(); acordar(); }).observe(document.documentElement, { attributeFilter: ["data-tema"] });
  new ResizeObserver(tamanho).observe(tela.parentElement);
  document.fonts?.ready.then(acordar);
})();
