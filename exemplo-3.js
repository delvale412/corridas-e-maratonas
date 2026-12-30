"use strict";
// Exemplo 3: a distância é uma rua em escala real (5 km é mesmo um oitavo de 42). A linha corre até onde você escolheu e as medalhas caem no varal.
Modelo.fichaSobDemanda = true;
Modelo.margem = () => 20;
Modelo.linha = ({ p, km }) => {
  const sit = situacao(p), li = criar("li", "p3"), { d, m, sem } = partesData(p.data);
  li.dataset.prova = p.id;
  const t = criar("div", "texto"), q = criar("p", "quando-e", `${d} de ${MESES[m - 1]} `), pe = criar("p", "pe");
  q.append(criar("span", "", SEMANA[sem]));
  t.append(q, tituloCom(p, km), linhaOnde(p, km, false));
  if (sit) t.appendChild(comIcone("p", "aviso " + sit, ...AVISO[sit]));
  else if (p.inscricoes_ate && diasAte(p.inscricoes_ate) <= 10) t.appendChild(criar("p", "prazo", textoPrazo(p)));
  const kms = [...new Set(p.km || [])].sort((a, b) => a - b);
  if (kms.length) {
    const tr = criar("div", "trilho"), lado = (k) => Math.min(100, k / 42.2 * 100), i = criar("i");
    i.style.width = lado(kms[kms.length - 1]) + "%";
    tr.append(i, ...kms.slice(0, 8).map((k) => { const s = criar("s"); s.style.left = Math.min(98, lado(k)) + "%"; return s; }));
    t.append(tr);
    pe.append(criar("span", "", kms.slice(0, 5).map(kmTexto).join(" · ") + " km"));
  }
  const preco = p.preco_min ? (p.preco_max && p.preco_max !== p.preco_min ? "desde " : "") + reais.format(p.preco_min).replace(/,00$/, "") : gratuita(p) || p.preco_min === 0 ? "Grátis" : "";
  if (preco) pe.append(criar("span", "", preco));
  if (pe.childElementCount) t.append(pe);
  li.append(t, miniatura(p), estrelaDe(p));
  return li;
};
(() => {
  const caixa = $("percurso"), svg = $("rota"), chao = svg.querySelector(".chao"), feito = svg.querySelector(".feito"), ramo = svg.querySelector(".ramo"), marcos = svg.querySelector(".marcos"), ponta = svg.querySelector(".ponta"), bolha = $("km"), varal = $("medalhas");
  const TOTAL = 42.2, KM = { "5K": 5, "10K": 10, "21K": 21.1, "42K": TOTAL }, parado = semMovimento;
  let L = 1, W = 0, H = 0, rodando = false, antes = 0, km = 0, vkm = 0, alvo = 0, inicio = 0, desenhado = parado.matches ? 1 : 0, pendulos = [], chave = "";
  const botoes = [...el.numeros.querySelectorAll(".numero")];
  const ponto = (k) => chao.getPointAtLength(L * Math.min(1, k / TOTAL));
  function medir() {
    W = caixa.clientWidth; H = caixa.clientHeight;
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    const x = (v) => (v * W).toFixed(1), y = (v) => (v * H).toFixed(1);
    let d, r;
    if (W < 700) {
      d = `M14 ${y(0.2)} H${x(0.76)} C${x(1.02)} ${y(0.2)} ${x(1.02)} ${y(0.5)} ${x(0.76)} ${y(0.5)} H${x(0.3)} C${x(0.0)} ${y(0.5)} ${x(0.0)} ${y(0.8)} ${x(0.3)} ${y(0.8)} H${W - 34}`;
      r = `M${x(0.12)} ${y(0.74)} C${x(0.1)} ${y(0.86)} ${x(0.12)} ${y(0.93)} ${x(0.24)} ${y(0.93)}`;
    } else {
      d = `M11 ${y(0.62)} C${x(0.1)} ${y(0.62)} ${x(0.12)} ${y(0.36)} ${x(0.22)} ${y(0.36)} S${x(0.34)} ${y(0.78)} ${x(0.46)} ${y(0.78)} S${x(0.58)} ${y(0.34)} ${x(0.7)} ${y(0.34)} S${x(0.84)} ${y(0.66)} ${x(0.955)} ${y(0.5)}`;
      r = "";
    }
    chao.setAttribute("d", d); feito.setAttribute("d", d);
    L = chao.getTotalLength();
    if (!r) { const a = ponto(13.2); r = `M${a.x} ${a.y} C${a.x - W * 0.01} ${a.y + H * 0.2} ${x(0.27)} ${y(0.86)} ${x(0.2)} ${y(0.84)}`; }
    ramo.setAttribute("d", r);
    marcos.replaceChildren(...Object.entries(KM).map(([f, k]) => {
      const c = document.createElementNS("http://www.w3.org/2000/svg", "circle"), q = ponto(k), b = botoes.find((n) => n.dataset.faixa === f);
      c.setAttribute("cx", q.x); c.setAttribute("cy", q.y); c.setAttribute("r", W < 700 ? 4 : 5.5);
      if (b) { b.style.left = Math.min(W - 34, q.x) + "px"; b.style.top = q.y + "px"; }
      return c;
    }));
    const t = botoes.find((n) => n.dataset.tipo === "trail"), f = ramo.getPointAtLength(ramo.getTotalLength());
    if (t) { t.style.left = f.x + "px"; t.style.top = f.y + "px"; if (W >= 700) { t.style.left = f.x - 8 + "px"; t.style.translate = "-100% -50%"; t.style.justifyItems = "end"; } else { t.style.translate = ""; t.style.justifyItems = ""; } }
    for (const e of [chao, feito]) e.style.strokeDasharray = `${L} ${L + 40}`;
    pintar(); acordar();
  }
  function pintar() {
    chao.style.strokeDashoffset = L * (1 - desenhado);
    const k = Math.max(0, km), q = ponto(k), some = k < 0.05;
    feito.style.strokeDashoffset = L * (1 - Math.min(1, k / TOTAL));
    feito.style.visibility = ponta.style.visibility = some ? "hidden" : "";
    ponta.setAttribute("cx", q.x); ponta.setAttribute("cy", q.y);
    bolha.hidden = some || Math.abs(alvo - km) < 0.35; // chegou: a placa da distância já diz o resto
    if (!bolha.hidden) {
      const txt = k.toFixed(1).replace(".", ",").replace(",0", "") + " km";
      if (bolha.textContent !== txt) bolha.textContent = txt;
      bolha.style.transform = `translate(${Math.min(W - 70, Math.max(0, q.x - bolha.offsetWidth / 2))}px, ${q.y + (W < 700 ? 14 : 22)}px)`;
    }
    // as distâncias aparecem quando a rua chega nelas
    [...marcos.children].forEach((c, i) => { const v = desenhado * TOTAL >= Object.values(KM)[i] - 0.4; c.style.opacity = v ? 1 : 0; });
  }
  function acordar() { if (!rodando) { rodando = true; antes = performance.now(); requestAnimationFrame(quadro); } }
  function quadro(t) {
    const dt = Math.min(0.032, Math.max(0.001, (t - antes) / 1000 || 0.016));
    antes = t;
    let vivo = false;
    if (desenhado < 1) { inicio = inicio || t; const x = Math.min(1, (t - inicio) / 1100); desenhado = 1 - (1 - x) ** 4; vivo = true; }
    const d = alvo - km;
    if (parado.matches) { km = alvo; vkm = 0; }
    else if (Math.abs(d) > 0.01 || Math.abs(vkm) > 0.05) { const w = 7; vkm += (d * w * w - 2 * w * vkm) * dt; km += vkm * dt; vivo = true; }
    else { km = alvo; vkm = 0; }
    pintar();
    for (const p of pendulos) { // pêndulo de verdade: gravidade, atrito e a queda com pequeno quique
      if (t < p.quando) { vivo = true; continue; }
      p.va += (-46 * Math.sin(p.a) - 1.9 * p.va) * dt; p.a += p.va * dt;
      p.vy += (-p.y * 190 - 19 * p.vy) * dt; p.y += p.vy * dt;
      if (Math.abs(p.a) < 0.002 && Math.abs(p.va) < 0.01 && Math.abs(p.y) < 0.2 && Math.abs(p.vy) < 1) { p.a = p.va = p.y = p.vy = 0; } else vivo = true;
      p.no.style.transform = p.a || p.y ? `translateY(${p.y.toFixed(1)}px) rotate(${p.a.toFixed(4)}rad)` : "";
    }
    if (vivo) requestAnimationFrame(quadro); else rodando = false;
  }
  Modelo.aoDesenhar = (r) => {
    alvo = Math.max(0, ...[...estado.faixas].map((f) => KM[f] || 0));
    ramo.classList.toggle("ligado", estado.tipos.has("trail"));
    const com = r.filter(({ p }) => linkSeguro(p.medalha_foto, true)).sort((a, b) => !!recorteDe(b.p, "medalha") - !!recorteDe(a.p, "medalha")).slice(0, 24), nova = com.map((x) => x.p.id).join();
    if (nova !== chave || !com.length) {
      chave = nova;
      const agora = performance.now();
      pendulos = [];
      varal.replaceChildren(...com.map(({ p, km: dist }, i) => {
        const li = criar("li"), b = criar("button", "medalha"), pen = criar("span", "pendulo"), disco = criar("span", "disco");
        b.type = "button";
        const img = novaImagem(p.medalha_foto, "");
        aoFalhar(img, p, "medalha", () => li.remove());
        disco.append(enquadrar(img, p, "medalha"));
        pen.append(criar("span", "fita"), disco);
        const { d, m } = partesData(p.data);
        b.append(pen, criar("b", "", p.nome), criar("small", "", `${d} ${MESES[m - 1].slice(0, 3)} · ${p.cidade}`));
        b.addEventListener("click", () => abrirFicha(p, dist));
        const q = { no: pen, a: 0, va: 0, y: 0, vy: 0, quando: 0 };
        if (!parado.matches && i < 9) { Object.assign(q, { y: -210, a: (i % 2 ? 1 : -1) * (0.2 - i * 0.012), quando: agora + 210 * (1 - 0.72 ** i) }); pen.style.transform = "translateY(-210px)"; }
        b.addEventListener("pointerenter", (ev) => { if (ev.pointerType === "mouse" && !parado.matches) { q.va += Math.max(-2.2, Math.min(2.2, -(ev.movementX || 3) * 0.16)); acordar(); } });
        pendulos.push(q);
        li.append(b);
        return li;
      }));
      varal.scrollLeft = 0;
      ultimo = 0;
      $("sem-medalha").hidden = com.length > 0;
      varal.hidden = !com.length;
    }
    acordar();
  };
  // empurrar o varal faz as medalhas balançarem
  let ultimo = 0;
  varal.addEventListener("scroll", () => {
    const d = varal.scrollLeft - ultimo;
    ultimo = varal.scrollLeft;
    if (parado.matches) return;
    for (const p of pendulos) p.va = Math.max(-3.4, Math.min(3.4, p.va + d * 0.022));
    acordar();
  }, { passive: true });
  new ResizeObserver(medir).observe(caixa);
})();
