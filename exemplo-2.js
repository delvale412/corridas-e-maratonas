"use strict";
// Exemplo 2: o ano é uma altimetria. A altura de cada semana é a quantidade de provas; o corredor está sempre na data que você está lendo.
Modelo.fichaSobDemanda = true;
Modelo.margem = () => (innerWidth < 760 ? 176 : 232);
Modelo.linha = ({ p, km }, comData) => {
  const sit = situacao(p), li = criar("li", "p2");
  li.dataset.prova = p.id;
  const t = criar("div", "texto"), v = criar("p", "valor");
  t.append(tituloCom(p, km), linhaOnde(p, km, comData));
  if ((p.km || []).length) t.append(criar("p", "km", [...p.km].sort((a, b) => a - b).slice(0, 5).map(kmTexto).join(" · ") + " km"));
  if (sit) t.appendChild(comIcone("p", "aviso " + sit, ...AVISO[sit]));
  else if (p.inscricoes_ate && diasAte(p.inscricoes_ate) <= 10) t.appendChild(criar("p", "prazo", textoPrazo(p)));
  if (p.preco_min) { if (p.preco_max && p.preco_max !== p.preco_min) v.append(criar("small", "", "a partir de")); v.append(reais.format(p.preco_min).replace(/,00$/, "")); }
  else if (gratuita(p) || p.preco_min === 0) v.textContent = "Grátis";
  li.append(t, v, miniatura(p), estrelaDe(p));
  return li;
};
(() => {
  const cena = $("cena"), tela = $("relevo"), c = tela.getContext("2d"), meses = $("meses"), placar = $("placar");
  const DIA = 86400000, ms = (iso) => { const [a, m, d] = iso.split("-").map(Number); return new Date(a, m - 1, d, 12).getTime(); };
  let W = 0, H = 0, ini = 0, fim = 1, alturas = new Float32Array(56), alvo = new Float32Array(56), vel = new Float32Array(56);
  let dias = [], res = [], rodando = false, antes = 0, entrada = 1, arrastando = false, sol = 0, pronto = false;
  const cor = { x: -60, v: 0, fase: 0, corre: 0, lado: 1 };
  const N = 56, parado = semMovimento;
  const larguraUtil = () => { const m = W < 760 ? 22 : 56; return [m, W - m]; };
  const xDe = (t) => { const [a, b] = larguraUtil(); return a + (b - a) * (t - ini) / (fim - ini); };
  const tDe = (x) => { const [a, b] = larguraUtil(); return ini + (fim - ini) * Math.min(1, Math.max(0, (x - a) / (b - a))); };
  const alturaMax = () => (W < 760 ? 62 : 100), base = () => H - 40;

  function medir() {
    const d = Math.min(2, devicePixelRatio || 1);
    W = cena.clientWidth; H = cena.clientHeight;
    tela.width = W * d; tela.height = H * d;
    c.setTransform(d, 0, 0, d, 0, 0);
    porMeses(); medirDias(); acordar();
  }
  // curva suave passando pelas semanas
  const y01 = (x) => {
    const [a, b] = larguraUtil(), u = Math.min(N - 1.001, Math.max(0, (x - a) / (b - a) * (N - 1))), i = Math.floor(u), f = u - i, s = f * f * (3 - 2 * f);
    return alturas[i] * (1 - s) + alturas[i + 1] * s;
  };
  const yDe = (x) => base() - 10 - y01(x) * alturaMax();

  Modelo.aoDesenhar = (r) => {
    res = r; pronto = true;
    const doMesmo = estado.provas.filter((p) => p._aba === estado.aba);
    let a = Infinity, b = -Infinity;
    for (const p of doMesmo) { const t = ms(p.data); if (t < a) a = t; if (t > b) b = t; }
    ini = a - 3 * DIA; fim = b + 3 * DIA;
    const soma = new Float32Array(N);
    for (const { p } of r) soma[Math.round((ms(p.data) - ini) / (fim - ini) * (N - 1))]++;
    const suave = Array.from(soma, (v, i) => (v * 2 + (soma[i - 1] || 0) + (soma[i + 1] || 0)) / 4), max = Math.max(...suave, 0.001);
    alvo = Float32Array.from(suave, (v) => (r.length ? Math.pow(v / max, 0.62) : 0));
    if (parado.matches) alturas.set(alvo);
    porMeses();
    requestAnimationFrame(medirDias);
    acordar();
  };
  function porMeses() {
    if (!res) return;
    const lista = [];
    const d = new Date(ini); d.setDate(1); d.setHours(12);
    for (; d.getTime() < fim; d.setMonth(d.getMonth() + 1)) {
      const meio = Math.max(ini + 4 * DIA, d.getTime() + 15 * DIA);
      if (d.getTime() + 26 * DIA < ini || meio > fim) continue;
      const b = criar("button", "", MESES[d.getMonth()].slice(0, W < 760 ? 1 : 3).toUpperCase());
      if (W >= 760) b.textContent = MESES[d.getMonth()].slice(0, 3);
      b.type = "button";
      b.dataset.ym = `${d.getFullYear()}-${p2(d.getMonth() + 1)}`;
      b.setAttribute("aria-label", `Ir para ${MESES[d.getMonth()]} de ${d.getFullYear()}`);
      b.style.left = `${xDe(meio)}px`;
      const primeiro = Math.max(ini, d.getTime() - 12 * 3600000);
      b.addEventListener("click", () => irPara(primeiro, true));
      if (lista.length && xDe(meio) - parseFloat(lista[lista.length - 1].style.left) < (W < 760 ? 18 : 34)) lista.pop();
      lista.push(b);
    }
    meses.replaceChildren(...lista);
  }
  function medirDias() {
    dias = [...el.lista.querySelectorAll(".dia")].map((s) => ({ y: s.getBoundingClientRect().top + scrollY, t: ms(s.querySelector("time").dateTime) }));
    acordar();
  }
  const presa = () => parseFloat(getComputedStyle(cena).getPropertyValue("--presa")) || 212;
  let linhaDeLeitura = 0;
  function dataNaTela() {
    if (!dias.length) return res.length ? ms(res[0].p.data) : ini + 3 * DIA;
    const y = scrollY + linhaDeLeitura;
    let i = 0, f = dias.length - 1;
    if (y <= dias[0].y) return dias[0].t;
    while (i < f) { const m = (i + f + 1) >> 1; if (dias[m].y <= y) i = m; else f = m - 1; }
    const q = dias[i + 1];
    return q ? dias[i].t + (q.t - dias[i].t) * (y - dias[i].y) / (q.y - dias[i].y) : dias[i].t;
  }
  function irPara(t, suave) {
    const sinal = estado.aba === "realizadas" ? -1 : 1, k = res.findIndex((x) => sinal * (ms(x.p.data) - t) >= 0);
    if (k < 0 && !res.length) return;
    const i = k < 0 ? res.length - 1 : k;
    if (i >= estado.mostrando) { estado.mostrando = res.length + 1; desenhar(); medirDias(); }
    const alvoT = ms(res[i].p.data), d = dias.find((x) => x.t === alvoT);
    if (d) scrollTo({ top: d.y - presa() - 6, behavior: suave && !parado.matches && Math.abs(d.y - scrollY) < 6000 ? "smooth" : "auto" });
  }

  function acordar() { if (!rodando) { rodando = true; antes = performance.now(); requestAnimationFrame(quadro); } }
  function quadro(t) {
    const dt = Math.min(0.032, Math.max(0.001, (t - antes) / 1000 || 0.016));
    antes = t;
    let vivo = false;
    for (let i = 0; i < N; i++) { // o relevo sobe do começo para o fim do ano, como uma onda só
      const w = 11 - i * 0.07, d = alvo[i] - alturas[i];
      vel[i] += (d * w * w - 1.7 * w * vel[i]) * dt;
      alturas[i] += vel[i] * dt;
      if (Math.abs(d) > 0.002 || Math.abs(vel[i]) > 0.01) vivo = true; else { alturas[i] = alvo[i]; vel[i] = 0; }
    }
    const hoje = dataNaTela(), dest = pronto ? xDe(hoje) : -60; // sem os dados ainda não há para onde correr
    // corredor: acelera até a data que está sendo lida e para lá
    const d = dest - cor.x, w = 6.5;
    cor.v += (d * w * w - 2 * w * cor.v) * dt;
    if (parado.matches) { cor.x = dest; cor.v = 0; } else cor.x += cor.v * dt;
    const anda = Math.abs(cor.v);
    cor.corre += (Math.min(1, anda / 34) - cor.corre) * Math.min(1, dt * 10);
    if (anda > 6) cor.lado = Math.sign(cor.v);
    cor.fase += (Math.min(19, 7 + anda * 0.045) * cor.corre) * dt;
    if (Math.abs(d) > 0.3 || anda > 0.6 || cor.corre > 0.02) vivo = true;
    const sAlvo = !pronto ? 0 : Math.min(1, Math.max(0, (hoje - ini) / (fim - ini)));
    sol += (sAlvo - sol) * Math.min(1, dt * 5);
    if (Math.abs(sAlvo - sol) > 0.002) vivo = true;
    if (entrada > 0.003) { entrada += (0 - entrada) * Math.min(1, dt * 2.6); vivo = true; } else entrada = 0;
    desenho(hoje);
    if (vivo) requestAnimationFrame(quadro); else rodando = false;
  }
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const mistura = (a, b, k) => { const x = hex(a), y = hex(b); return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * k)).join(" ")})`; };
  const ruido = (x, s) => Math.sin(x * 0.0061 + s) * 0.5 + Math.sin(x * 0.0137 + s * 2.3) * 0.3 + Math.sin(x * 0.031 + s * 5.1) * 0.12;
  function desenho(hoje) {
    const dia = Math.pow(sol, 0.8);
    const g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, mistura("#f6a583", "#9fd3da", dia));
    g.addColorStop(0.55, mistura("#ffcfa0", "#d9ecdf", dia));
    g.addColorStop(1, mistura("#ffe9c6", "#fff1d2", dia));
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    // sol nasce atrás da serra e sobe com o ano
    const sx = W * (W < 760 ? 0.76 : 0.74), sy = H - 96 - (W < 760 ? 60 : 130) - sol * (W < 760 ? 60 : 190) + entrada * 190, sr = W < 760 ? 40 : 74;
    c.fillStyle = mistura("#fff3cf", "#fffbe8", dia); c.beginPath(); c.arc(sx, sy, sr, 0, 7); c.fill();
    // serras do fundo andam mais devagar que o corredor: dá profundidade
    const p = cor.x / (W || 1);
    [[0.2, 62, 0.9, 26, 1.3], [0.45, 34, 2.7, 60, 3.4]].forEach(([k, amp, s, anda, f]) => {
      c.fillStyle = mistura(dia > 0.5 ? "#e9c9ac" : "#ffc79c", "#35161f", k * (1 - dia * 0.12));
      c.beginPath(); c.moveTo(0, H);
      for (let x = 0; x <= W + 8; x += 8) c.lineTo(x, base() - alturaMax() * (0.92 - k * 0.72) - ruido((x + p * anda + 300) * (W < 760 ? 1.9 : 1), s + f) * amp * (W < 760 ? 0.55 : 1) + entrada * (60 + k * 80));
      c.lineTo(W, H); c.fill();
    });
    // a serra da frente é o calendário
    c.fillStyle = "#35161f"; c.beginPath(); c.moveTo(0, H + 2); c.lineTo(0, yDe(0));
    for (let x = 0; x <= W + 3; x += 3) c.lineTo(x, yDe(x));
    c.lineTo(W, H + 2); c.fill();
    // o trecho já percorrido acende
    const [a] = larguraUtil();
    if (cor.x > a) {
      c.beginPath(); c.moveTo(a, yDe(a));
      for (let x = a; x < cor.x; x += 3) c.lineTo(x, yDe(x));
      c.lineTo(cor.x, yDe(cor.x));
      c.strokeStyle = "#ffc857"; c.lineWidth = 3; c.lineCap = "round"; c.lineJoin = "round"; c.stroke();
    }
    corredor();
    const dt = new Date(hoje), aqui = `${dt.getFullYear()}-${p2(dt.getMonth() + 1)}`;
    for (const b of meses.children) b.classList.toggle("aqui", b.dataset.ym === aqui);
    const preso = scrollY > H - presa() - 4 || arrastando;
    placar.hidden = !preso;
    if (preso) {
      const txt = `${dt.getDate()} ${MESES[dt.getMonth()].slice(0, 3)}`;
      if (placar.textContent !== txt) placar.textContent = txt;
      const w = placar.offsetWidth, dir = cor.x + 26 + w < W - 8;
      placar.style.transform = `translate(${dir ? cor.x + 24 : cor.x - 24 - w}px, ${Math.max(H - presa() + 8, yDe(cor.x) - 50)}px)`;
    }
  }
  function corredor() {
    const e = W < 760 ? 0.95 : 1.3, f = cor.fase, k = cor.corre, x = cor.x;
    const inclina = Math.atan2(yDe(x + 8) - yDe(x - 8), 16) * 0.35 * cor.lado * cor.corre;
    const pe = (fi) => { // [quadril→joelho, joelho→pé]
      const coxa = (0.12 + 0.78 * Math.sin(fi)) * k + (1 - k) * (fi === f ? 0.07 : -0.07), dobra = (0.22 + 1.45 * Math.pow(Math.max(0, Math.cos(fi + 0.35)), 1.3)) * k + 0.04 * (1 - k);
      return [coxa, coxa - dobra];
    };
    const sobe = k * 3.2 * Math.abs(Math.cos(f));
    c.save();
    c.translate(x, yDe(x) + 1.5); c.scale(e * cor.lado, e); c.rotate(inclina);
    c.translate(0, -25 - sobe);
    c.lineCap = "round"; c.lineJoin = "round";
    const membro = (x0, y0, a1, l1, a2, l2, larg, cr, pezinho) => {
      const x1 = x0 + Math.sin(a1) * l1, y1 = y0 + Math.cos(a1) * l1, x2 = x1 + Math.sin(a2) * l2, y2 = y1 + Math.cos(a2) * l2;
      c.strokeStyle = cr; c.lineWidth = larg; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.lineTo(x2, y2); c.stroke();
      if (pezinho) { c.strokeStyle = pezinho; c.lineWidth = 4; c.beginPath(); c.moveTo(x2, y2); c.lineTo(x2 + Math.cos(a2 * 0.8) * 5, y2 - Math.sin(a2 * 0.8) * 5 + 0.5); c.stroke(); }
    };
    const lean = 0.17 * k + 0.02, ox = Math.sin(lean) * 17, oy = -Math.cos(lean) * 17; // ombro
    const braco = (fi, cr) => { const b = -0.85 * Math.sin(fi) * k; membro(ox, oy + 1.5, b, 8.5, b + 1.55 * k + 0.12, 8, 3.7, cr); };
    const [c2, j2] = pe(f + Math.PI), [c1, j1] = pe(f);
    braco(f + Math.PI, "#8d4a3c");
    membro(0, 0, c2, 12, j2, 12.5, 4.7, "#8d4a3c", "#c65a34");
    membro(0, 0, c1, 12, j1, 12.5, 5, "#b5674f", "#ff7a45");
    c.strokeStyle = "#fff6ec"; c.lineWidth = 9.5; c.beginPath(); c.moveTo(0, -3); c.lineTo(ox * 0.95, oy + 3); c.stroke();
    c.strokeStyle = "#35161f"; c.lineWidth = 8; c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.sin(c1) * 4, Math.cos(c1) * 4); c.moveTo(0, 0); c.lineTo(Math.sin(c2) * 4, Math.cos(c2) * 4); c.stroke();
    c.fillStyle = "#b5674f"; c.beginPath(); c.arc(ox + 2.5, oy - 8, 5.6, 0, 7); c.fill();
    c.fillStyle = "#35161f"; c.beginPath(); c.arc(ox + 1.6, oy - 9.4, 5.7, Math.PI * 0.86, Math.PI * 1.98); c.fill();
    braco(f, "#b5674f");
    c.restore();
  }
  // arrastar pelo relevo leva a lista até a data
  const arrasta = (ev) => { const r = tela.getBoundingClientRect(); irPara(tDe(ev.clientX - r.left), false); };
  tela.addEventListener("pointerdown", (ev) => {
    if (ev.button || ev.clientY < tela.getBoundingClientRect().bottom - alturaMax() - 70) return;
    arrastando = true; tela.setPointerCapture(ev.pointerId);
    const topoAntes = scrollY; arrasta(ev);
    if (topoAntes === scrollY) acordar();
  });
  tela.addEventListener("pointermove", (ev) => { if (arrastando) arrasta(ev); });
  for (const e of ["pointerup", "pointercancel"]) tela.addEventListener(e, () => { arrastando = false; acordar(); });
  const ler = () => { linhaDeLeitura = Math.min(innerHeight * 0.42, presa() + 60 + Math.min(1, scrollY / 400) * 20); };
  addEventListener("scroll", () => { ler(); acordar(); }, { passive: true });
  ler();
  new ResizeObserver(medir).observe(cena);
  new ResizeObserver(medirDias).observe(el.lista);
})();
