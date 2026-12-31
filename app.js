"use strict";
// Página estática: lê dados/corridas.json e filtra no navegador.
// Todo texto vindo dos dados entra na página com textContent (nunca innerHTML).

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho",
  "agosto", "setembro", "outubro", "novembro", "dezembro"];
const SEMANA = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const UF_NOMES = {
  AC: "Acre", AL: "Alagoas", AM: "Amazonas", AP: "Amapá", BA: "Bahia", CE: "Ceará",
  DF: "Distrito Federal", ES: "Espírito Santo", GO: "Goiás", MA: "Maranhão",
  MG: "Minas Gerais", MS: "Mato Grosso do Sul", MT: "Mato Grosso", PA: "Pará",
  PB: "Paraíba", PE: "Pernambuco", PI: "Piauí", PR: "Paraná", RJ: "Rio de Janeiro",
  RN: "Rio Grande do Norte", RO: "Rondônia", RR: "Roraima", RS: "Rio Grande do Sul",
  SC: "Santa Catarina", SE: "Sergipe", SP: "São Paulo", TO: "Tocantins",
};
// Tipos de prova reconhecidos pelo nome (e pela distância, no caso de Ultra)
const TIPOS = [
  ["noturna", "Noturna", /noturn|night|\bnoite|luar/],
  ["trail", "Trail", /trail|trilha|montanha|mountain|\bcross\b|off.?road/],
  ["caminhada", "Caminhada", /caminhada/],
  ["kids", "Kids", /\bkids?\b|infantil|crianc|mirim/],
  ["pet", "Pet", /\bpet\b|\bdogs?\b|cachorr|\bcaes\b|canin/],
  ["feminina", "Feminina", /delas\b|mulher|feminin|ladies|girls|outubro rosa/],
  ["solidaria", "Solidária", /solidari|beneficen|do bem\b|doacao|social\b/],
  ["fimdeano", "Fim de ano", /natal|noel|santa claus|reveillon|virada|sao silvestre|natalin/],
  ["revezamento", "Revezamento", /revezamento|\bduplas?\b|equipes?\b/],
  ["obstaculos", "Obstáculos", /obstacul|\bocr\b|\bbravus\b|spartan|\bna lama\b/],
  ["ultra", "Ultra", null],
];
const TRIATLO = /triat|triath|triatl|duat[hl]|duath|aquat[hl]|aquarun|swim ?(?:and|&|e)? ?run|iron ?man|ironkids|\b70\.3\b|\btri ?day\b|trijipa/; // o mesmo teste do descobrir.py
const KIT_ICONES = {
  "Camiseta": "camiseta", "Medalha": "medalha", "Número de peito": "numero", "Chip": "relogio",
  "Sacola/mochila": "sacola", "Boné/viseira": "bone", "Squeeze/garrafa": "garrafa",
  "Hidratação": "gota", "Frutas/lanche": "fruta", "Seguro": "escudo", "Toalha": "certo", "Copo": "garrafa", "Meias": "certo",
};
// o que é cada item, em uma linha: [grupo, nome na tela, explicação]
const KIT_TEXTOS = {
  "Medalha": ["casa", "Medalha", "Para quem completa a prova"],
  "Camiseta": ["casa", "Camiseta", "A camiseta da prova; o tamanho é escolhido na inscrição"],
  "Squeeze/garrafa": ["casa", "Garrafa de água", "Garrafinha (squeeze) para levar água"],
  "Sacola/mochila": ["casa", "Sacola ou mochila", "Para carregar os itens do kit"],
  "Boné/viseira": ["casa", "Boné ou viseira", "Para correr protegido do sol"],
  "Copo": ["casa", "Copo", "Copo ou caneca da prova"],
  "Toalha": ["casa", "Toalha", "Toalha da prova"],
  "Meias": ["casa", "Meias", "Par de meias da prova"],
  "Número de peito": ["prova", "Número de peito", "Seu número na prova; vai preso na camiseta"],
  "Chip": ["prova", "Chip", "Marca o seu tempo da largada à chegada"],
  "Seguro": ["prova", "Seguro", "Seguro do atleta no dia da prova"],
  "Hidratação": ["prova", "Água", "Água ou isotônico no percurso ou na chegada"],
  "Frutas/lanche": ["prova", "Frutas ou lanche", "Para comer depois da prova"],
};
const itensDoKit = (p) => {
  const k = new Set(p.kit || []);
  if (linkSeguro(p.medalha_foto, true) || linkSeguro(p.medalha_instagram, true)) k.add("Medalha"); // a foto dela já apareceu
  return Object.keys(KIT_TEXTOS).filter((x) => k.has(x));
};
function oQueVem(p) {
  const tem = itensDoKit(p), s = secao("O que vem na inscrição");
  s.classList.add("vem");
  if (!tem.length) {
    s.append(criar("p", "vem-nota", linkSeguro(p.site) ? "A página da prova ainda não diz o que vem no kit. Confira antes de se inscrever." : "Ainda não achamos o que vem no kit desta prova."));
    return s;
  }
  const grupo = (titulo, itens) => {
    if (!itens.length) return;
    const ul = criar("ul", "vem-lista");
    ul.append(...itens.map((x) => {
      const li = criar("li"), t = criar("div");
      t.append(criar("b", "", KIT_TEXTOS[x][1]), criar("small", "", KIT_TEXTOS[x][2]));
      li.append(icone(KIT_ICONES[x] || "certo"), t);
      return li;
    }));
    s.append(criar("h4", "", titulo), ul);
  };
  grupo("Você leva para casa", tem.filter((x) => KIT_TEXTOS[x][0] === "casa"));
  grupo("Para usar na prova", tem.filter((x) => KIT_TEXTOS[x][0] === "prova"));
  const falta = [["Medalha", "medalha"], ["Camiseta", "camiseta"], ["Squeeze/garrafa", "garrafa"]].filter(([x]) => !tem.includes(x)).map(([, n]) => n);
  if (falta.length) s.append(criar("p", "vem-nota", `A página da prova não cita: ${falta.join(", ")}.`));
  s.append(criar("p", "vem-nota", "Pode mudar conforme o kit escolhido. Confira na inscrição."));
  return s;
}
// valor na lista; o botão de inscrição fica só na ficha da prova
function linhaValor(p) {
  const v = criar("p", "valor-linha");
  if (p.preco_min) {
    if (p.preco_max && p.preco_max !== p.preco_min) v.append(criar("small", "", "a partir de "));
    v.append(criar("b", "", reais.format(p.preco_min).replace(/,00$/, "")));
  } else if (gratuita(p) || p.preco_min === 0) v.append(criar("b", "", "Grátis"));
  else if (!situacao(p) && linkSeguro(p.site)) v.append(criar("small", "", "Valor na página da prova"));
  else return "";
  return v;
}
const TEMPO_CODIGOS = [
  [0, "sol", "céu limpo"], [2, "sol", "poucas nuvens"], [3, "nuvem", "nublado"], [48, "nuvem", "neblina"],
  [57, "chuva", "garoa"], [67, "chuva", "chuva"], [77, "nuvem", "neve"], [82, "chuva", "pancadas de chuva"],
  [86, "nuvem", "neve"], [99, "chuva", "tempestade"],
];
const POR_PAGINA = 40;
// ID do mecanismo de busca do Google (Programmable Search Engine) que procura só no
// Instagram. É público (não é senha). Vazio = a busca de fotos fica escondida.
const reais = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const inteiro = new Intl.NumberFormat("pt-BR");
const ordemAlfabetica = new Intl.Collator("pt-BR").compare; // criado uma vez só (rápido)

// cada visual pode trocar peças da tela (linha da lista, aviso de redesenho) sem mexer na busca
const Modelo = { fichaSobDemanda: true, modo() {} };
const $ = (id) => document.getElementById(id);
const el = {
  busca: $("f-busca"), sugestoes: $("sugestoes"), lugar: $("lugar"), perto: $("btn-perto"), msg: $("msg"),
  numeros: $("numeros"), quando: $("quando"), semanas: $("semanas"), raio: $("f-raio"), raioRotulo: $("raio-rotulo"),
  ordem: $("f-ordem"), contagem: $("contagem"), ativos: $("ativos"), situacoes: $("situacoes"), corpo: $("corpo"),
  lista: $("lista"), lado: $("lado"), tipo: $("f-tipo"), coleta: $("coleta"), tema: $("tema"),
  folha: $("folha"), ficha: $("ficha"), foto: $("foto"),
};

// lugar: null, { tipo: "uf", uf }, { tipo: "cidade", cidade, uf, lat, lon } ou { tipo: "perto", lat, lon }
const estado = {
  provas: [], indice: Busca.indice([]), vocabulario: new Map(),
  lugar: null, raio: 50, faixas: new Set(), tipos: new Set(), mes: "", quando: "", texto: "", valor: "", valorMin: "", kmMin: "", kmMax: "", so: new Set(),
  aba: "abertas", vista: "lista", ordem: "data", mostrando: POR_PAGINA, favoritas: new Set(), escolhida: null,
};
const telaLarga = matchMedia("(min-width: 1100px)");
const semMovimento = matchMedia("(prefers-reduced-motion: reduce)");

const semAcento = Busca.norm;

// ---------- peças de tela ----------
function criar(tag, classe, texto) {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texto !== undefined) e.textContent = texto;
  return e;
}
const SVG = "http://www.w3.org/2000/svg";
function icone(nome, classe = "ic") {
  const s = document.createElementNS(SVG, "svg"), u = document.createElementNS(SVG, "use");
  s.setAttribute("class", classe);
  s.setAttribute("aria-hidden", "true");
  u.setAttribute("href", "#i-" + nome);
  s.appendChild(u);
  return s;
}
function comIcone(tag, classe, nome, texto) {
  const e = criar(tag, classe);
  e.append(icone(nome), criar("span", "", texto));
  return e;
}
function linkExterno(href, classe, texto) {
  const a = criar("a", classe);
  a.append(criar("span", "", texto), icone("sai"));
  a.href = href;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  return a;
}
function botaoAcao(nome, texto, acao, classe) {
  const b = nome ? comIcone("button", classe || "acao", nome, texto) : criar("button", classe || "acao", texto);
  b.type = "button";
  b.addEventListener("click", acao);
  return b;
}

// ---------- armazenamento local (tema e favoritas; nada sai do aparelho) ----------
function ler(chave) { try { return localStorage.getItem(chave); } catch (e) { return null; } }
function gravar(chave, v) { try { localStorage.setItem(chave, v); } catch (e) { /* ignora */ } }
try { estado.favoritas = new Set(JSON.parse(ler("favoritas") || "[]")); } catch (e) { /* ignora */ }
// de cada favorita fica um retrato: serve para achá-la se o código mudar e para o histórico, quando ela sair do calendário
let guardadas = {};
try { guardadas = JSON.parse(ler("guardadas") || "{}") || {}; } catch (e) { /* ignora */ }
const retrato = (p) => ({ nome: p.nome, data: p.data, uf: p.uf, cidade: p.cidade, site: p.site || "", inscrito: !!(guardadas[p.id] && guardadas[p.id].inscrito) });
const inscrito = (p) => estado.favoritas.has(p.id) && !!(guardadas[p.id] && guardadas[p.id].inscrito);
function salvarFavoritas() {
  for (const id of Object.keys(guardadas)) if (!estado.favoritas.has(id)) delete guardadas[id];
  gravar("favoritas", JSON.stringify([...estado.favoritas]));
  gravar("guardadas", JSON.stringify(guardadas));
}
const tiradas = new Map(); // tirou a estrela sem querer: ao pôr de volta, o "inscrito" volta junto
function favoritar(p, sim, comInscricao) {
  if (sim) {
    estado.favoritas.add(p.id);
    guardadas[p.id] = { ...(tiradas.get(p.id) || {}), ...retrato(p), inscrito: comInscricao ?? !!((guardadas[p.id] || tiradas.get(p.id) || {}).inscrito) };
  } else {
    if (guardadas[p.id]) tiradas.set(p.id, guardadas[p.id]);
    estado.favoritas.delete(p.id);
  }
  salvarFavoritas();
  const id = CSS.escape(p.id);
  document.querySelectorAll(`[data-estrela="${id}"]`).forEach((x) => x.setAttribute("aria-pressed", String(estado.favoritas.has(p.id))));
  document.querySelectorAll(`[data-inscrito="${id}"]`).forEach((x) => x.setAttribute("aria-pressed", String(inscrito(p))));
  contarFavoritas();
}
function reconhecerFavoritas() { // o código da prova pode mudar de um dia para o outro: procura a mesma prova pelo retrato
  const porId = new Map(estado.provas.map((p) => [p.id, p]));
  const miolo = (nome, cidade) => { const fora = new Set([...Busca.palavras(cidade), "corrida", "run", "rua", "caminhada", "de", "da", "do", "e"]); return new Set(Busca.palavras(nome).filter((w) => !fora.has(w) && !/^\d/.test(w))); };
  for (const id of [...estado.favoritas]) {
    const g = guardadas[id];
    let p = porId.get(id);
    if (!p && g) {
      const a = miolo(g.nome, g.cidade);
      const parecida = (q) => { const b = miolo(q.nome, q.cidade), n = [...a].filter((w) => b.has(w)).length; return a.size && b.size ? n >= Math.min(a.size, b.size) / 2 : Busca.norm(q.nome) === Busca.norm(g.nome); };
      const mesmoSite = (q) => g.site && q.site === g.site && new URL(g.site).pathname.length > 7;
      p = estado.provas.find((q) => q.uf === g.uf && mesmoSite(q) && (q.data === g.data || parecida(q))) || estado.provas.find((q) => q.data === g.data && q.uf === g.uf && q.cidade === g.cidade && parecida(q));
      if (p) { estado.favoritas.delete(id); estado.favoritas.add(p.id); guardadas[p.id] = { inscrito: g.inscrito || !!(guardadas[p.id] || {}).inscrito }; }
    }
    if (p) guardadas[p.id] = retrato(p);
  }
  if (estado.favoritas.size) salvarFavoritas();
}
// provas em que a pessoa se inscreveu e que já não estão no calendário
function sumidas() {
  const vivas = new Set(estado.provas.filter((p) => p._aba).map((p) => p.id));
  return [...estado.favoritas].filter((id) => !vivas.has(id) && guardadas[id] && guardadas[id].inscrito && guardadas[id].nome).map((id) => ({ id, ...guardadas[id] })).sort((a, b) => (a.data < b.data ? 1 : -1));
}

// ---------- tema (o primeiro ajuste é feito no <head>, antes de desenhar) ----------
function aplicarTema(t) {
  document.documentElement.setAttribute("data-tema", t);
  const escuro = t === "escuro";
  el.tema.replaceChildren(icone(escuro ? "sol" : "lua"));
  el.tema.setAttribute("aria-label", escuro ? "Usar tema claro" : "Usar tema escuro");
  document.querySelector('meta[name="theme-color"]').content =
    getComputedStyle(document.documentElement).getPropertyValue("--mar").trim();
}
aplicarTema(document.documentElement.getAttribute("data-tema") || "claro");
el.tema.addEventListener("click", () => {
  const agora = trocarTema.novo || document.documentElement.getAttribute("data-tema"), novo = trocarTema.novo = agora === "escuro" ? "claro" : "escuro";
  gravar("tema", novo);
  trocarTema(novo);
});
// a cor nova se abre em círculo a partir do botão
function trocarTema(novo) {
  if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) { aplicarTema(novo); return; }
  const raiz = document.documentElement, b = el.tema.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2;
  const longe = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  raiz.classList.add("trocando");
  const troca = document.startViewTransition(() => aplicarTema(novo));
  trocarTema.atual = troca;
  troca.ready.then(() => raiz.animate(
    { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${longe}px at ${x}px ${y}px)`] },
    { duration: 520, easing: "cubic-bezier(.65, 0, .35, 1)", fill: "both", pseudoElement: "::view-transition-new(root)" })).catch(() => { /* trocou de novo no meio */ });
  troca.finished.finally(() => { if (trocarTema.atual === troca) raiz.classList.remove("trocando"); });
}

// ---------- datas e utilidades ----------
const p2 = (n) => String(n).padStart(2, "0");
function isoLocal(d) { return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; }
function hojeISO() { return isoLocal(new Date()); }
function somarDias(iso, n) {
  const [a, m, d] = iso.split("-").map(Number);
  return isoLocal(new Date(a, m - 1, d + n));
}
function diasAte(iso) {
  const [a, m, d] = iso.split("-").map(Number);
  const h = new Date(); h.setHours(0, 0, 0, 0);
  return Math.round((new Date(a, m - 1, d) - h) / 86400000);
}
function fimDeSemana() {
  const dia = new Date().getDay();
  if (dia === 0) return [hojeISO(), hojeISO()];
  const sabado = somarDias(hojeISO(), 6 - dia);
  return [sabado, somarDias(sabado, 1)];
}
function partesData(iso) {
  const [a, m, d] = iso.split("-").map(Number);
  return { a, m, d, sem: new Date(a, m - 1, d).getDay() };
}
function textoFalta(iso) {
  const n = diasAte(iso);
  if (n === -1) return "foi ontem";
  if (n < 0) return `foi há ${-n} dias`;
  if (n === 0) return "hoje";
  if (n === 1) return "amanhã";
  if (n < 7) return `em ${n} dias`;
  if (n < 14) return "semana que vem";
  return `em ${n} dias`;
}
function distanciaKm(lat1, lon1, lat2, lon2) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
  const x = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
function linkSeguro(url, soHttps) {
  try {
    const u = new URL(url);
    if (u.protocol === "https:" || (!soHttps && u.protocol === "http:")) return u.href;
  } catch (e) { /* inválido */ }
  return null;
}
// situação da prova: "realizada", "cancelada", "encerrada" (inscrições) ou "" (aberta)
function situacao(p) {
  const hoje = hojeISO();
  if (p.data < hoje || p.realizada) return "realizada";
  if (p.cancelada) return "cancelada";
  if (p.data === hoje || p.encerradas === true || (p.inscricoes_ate && p.inscricoes_ate < hoje)) return "encerrada";
  return "";
}
function encerrada(p) { return situacao(p) !== ""; }
function passou(p, hoje = hojeISO()) { return p.data < hoje || p.realizada === true; }
const AVISO = {
  realizada: ["certo", "Já aconteceu"],
  cancelada: ["proibido", "Cancelada ou adiada"],
  encerrada: ["cadeado", "Inscrições encerradas"],
};
function gratuita(p) { return p.gratuita === true || /gratuit|gr[aá]tis/i.test(p.nome); }
function precoBase(p) { return gratuita(p) && p.preco_min == null ? 0 : p.preco_min; }
function textoPreco(p) {
  if (p.preco_min == null) return gratuita(p) ? "Gratuita" : "";
  if (p.preco_max != null && p.preco_max !== p.preco_min) {
    return `${reais.format(p.preco_min)} a ${reais.format(p.preco_max)}`.replace(/,00/g, "");
  }
  return reais.format(p.preco_min);
}
function tiposDa(p) {
  if (p._tipos) return p._tipos;
  const nome = semAcento(`${p.nome} ${p.distancias || ""}`);
  const t = [];
  for (const [id, , re] of TIPOS) {
    if (re && re.test(nome)) t.push(id);
  }
  if ((p.km || []).some((k) => k > 42.5)) t.push("ultra");
  if (p.modalidade === "triatlo" || TRIATLO.test(nome)) { // nado, bike e corrida: tem botão próprio, junto das distâncias
    t.unshift("triatlo");
    p.faixas = [...p.faixas.filter((f) => f !== "outras"), "triatlo", ...(/iron ?man|ironkids|\b70\.3\b/.test(nome) ? ["ironman"] : [])];
  }
  for (const k of p.km || []) { const x = Busca.exata(k); if (x && !p.faixas.includes(x)) p.faixas.push(x); } // "15 km" acha as de 15 km
  p._tipos = t;
  return t;
}
const rotuloTipo = { triatlo: "Triatlo", ...Object.fromEntries(TIPOS.map(([id, rot]) => [id, rot])) };

// ---------- ações ----------
function baixarAgenda(p) {
  const limpa = (s) => String(s).replace(/[\\;,]/g, (c) => "\\" + c).replace(/[\r\n]+/g, " ");
  const d = p.data.replace(/-/g, "");
  const fim = somarDias(p.data, 1).replace(/-/g, "");
  const agora = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const local = [p.largada, `${p.cidade} - ${p.uf}`].filter(Boolean).join(", ");
  const link = linkSeguro(p.site) || linkSeguro(p.link) || "";
  const linhas = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//corridas-e-maratonas//pt-BR", "BEGIN:VEVENT",
    `UID:${p.id}@corridas-e-maratonas`, `DTSTAMP:${agora}`,
    `DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${fim}`,
    `SUMMARY:${limpa(p.nome)}`, `LOCATION:${limpa(local)}`,
    `DESCRIPTION:${limpa(`Distâncias: ${p.distancias || "a confirmar"}. Confirme no site do organizador. ${link}`)}`,
    link ? `URL:${link}` : "",
    "BEGIN:VALARM", "TRIGGER:-P1D", "ACTION:DISPLAY", `DESCRIPTION:${limpa("Amanhã: " + p.nome)}`, "END:VALARM",
    "END:VEVENT", "END:VCALENDAR",
  ].filter(Boolean);
  const blob = new Blob([linhas.join("\r\n")], { type: "text/calendar;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${p.id}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function enderecoDa(p) { return `${location.origin}${location.pathname}?prova=${encodeURIComponent(p.id)}`; }
async function compartilhar(p, botao) {
  const { d, m } = partesData(p.data);
  const preco = textoPreco(p);
  const url = enderecoDa(p);
  const texto = `${p.nome} – ${d} de ${MESES[m - 1]}, ${p.cidade}/${p.uf}` +
    (p.distancias ? ` · ${p.distancias}` : "") + (preco ? ` · ${preco}` : "");
  try {
    if (navigator.share) { await navigator.share({ title: p.nome, text: texto, url }); return; }
    await navigator.clipboard.writeText(`${texto}\n${url}`);
    const rotulo = botao.querySelector("span");
    rotulo.textContent = "Link copiado";
    setTimeout(() => { rotulo.textContent = "Enviar"; }, 1800);
  } catch (e) { /* cancelado */ }
}
// Previsão do tempo: só quando a pessoa toca no botão; usa a cidade da prova.
const cacheTempo = new Map();
async function previsao(p, caixa, botao) {
  botao.disabled = true;
  botao.querySelector("span").textContent = "Consultando…";
  try {
    const chave = `${p.lat},${p.lon},${p.data}`;
    let dia = cacheTempo.get(chave);
    if (!dia) {
      const q = new URLSearchParams({
        latitude: p.lat, longitude: p.lon, timezone: "America/Sao_Paulo",
        daily: "temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code",
        start_date: p.data, end_date: p.data,
      });
      const r = await fetch(`https://api.open-meteo.com/v1/forecast?${q}`, { referrerPolicy: "no-referrer" });
      if (!r.ok) throw new Error();
      const j = await r.json();
      dia = {
        max: j.daily.temperature_2m_max[0], min: j.daily.temperature_2m_min[0],
        chuva: j.daily.precipitation_probability_max[0], cod: j.daily.weather_code[0],
      };
      cacheTempo.set(chave, dia);
    }
    const [, nome, desc] = TEMPO_CODIGOS.find(([lim]) => dia.cod <= lim) || [0, "sol", ""];
    caixa.replaceChildren(icone(nome), criar("span", "", `${desc}, ${Math.round(dia.min)}° a ${Math.round(dia.max)}°` +
      (dia.chuva != null ? `, chuva ${dia.chuva}%` : "")));
    caixa.hidden = false;
    botao.remove();
  } catch (e) {
    botao.disabled = false;
    botao.querySelector("span").textContent = "Previsão do tempo";
    caixa.textContent = "Previsão indisponível agora. Tente de novo.";
    caixa.hidden = false;
  }
}
const TIPO_FOTO = { medalha: "Medalha", kit: "Kit", cartaz: "Cartaz da prova" };
function fotosDa(p) {
  return [["medalha", p.medalha_foto], ["kit", p.kit_foto], ["cartaz", p.cartaz]]
    .map(([tipo, url]) => [tipo, linkSeguro(url, true)])
    .filter(([, url]) => url);
}
// Medalha que aparece num canto do cartaz ou do kit: mostra só esse pedaço, ampliado.
// medalha_recorte = [largura da imagem, x, y], medidos em "lados do quadrado" do recorte.
function recorteDe(p, tipo) {
  const r = p.medalha_recorte;
  return tipo === "medalha" && Array.isArray(r) && r.length === 3 && r.every(Number.isFinite) && r[0] >= 1 ? r : null;
}
function posicionar(img, r) {
  img.style.width = r ? `${r[0] * 100}%` : "";
  img.style.left = r ? `${-r[1] * 100}%` : "";
  img.style.top = r ? `${-r[2] * 100}%` : "";
}
function enquadrar(img, p, tipo) {
  const r = recorteDe(p, tipo);
  if (!r) return img;
  const q = criar("span", "recorte");
  // só desloca depois de carregar: fora do quadro, o navegador não baixaria a foto "lazy"
  img.classList.add("esperando");
  img.addEventListener("load", () => { img.classList.remove("esperando"); posicionar(img, r); }, { once: true });
  q.appendChild(img);
  return q;
}
function novaImagem(url, alt) {
  const img = document.createElement("img");
  img.alt = alt;
  img.width = img.height = 300;
  img.loading = "lazy";
  img.decoding = "async";
  img.referrerPolicy = "no-referrer";
  img.src = url;
  return img;
}
// foto achada na busca: tenta a cópia reduzida do buscador antes de desistir
function aoFalhar(img, p, tipo, desistir) {
  img.addEventListener("error", () => {
    const reserva = tipo === "medalha" && linkSeguro(p.medalha_reserva, true);
    if (reserva && img.src !== reserva) img.src = reserva; else desistir();
  });
}

// ---------- janelas (filtros, prova e foto) ----------
function abrirJanela(d) {
  if (d.open) return;
  if (typeof d.showModal === "function") d.showModal(); else d.setAttribute("open", "");
}
document.querySelectorAll("dialog").forEach((d) => {
  d.addEventListener("click", (ev) => {
    if (ev.target === d || ev.target.closest("[data-fechar]")) d.close();
  });
  // no celular, puxar a folha para baixo pelo alto dela também fecha
  const alca = d.querySelector(".folha-topo");
  if (!alca) return;
  let inicio = null;
  alca.addEventListener("pointerdown", (ev) => {
    if (ev.pointerType !== "touch" || ev.target.closest("button")) return;
    inicio = { y: ev.clientY, t: ev.timeStamp };
    alca.setPointerCapture(ev.pointerId);
    d.classList.add("puxando");
  });
  alca.addEventListener("pointermove", (ev) => {
    if (inicio) d.style.translate = `0 ${Math.max(0, ev.clientY - inicio.y)}px`;
  });
  const soltar = (ev) => {
    if (!inicio) return;
    const dy = ev.clientY - inicio.y, v = dy / Math.max(1, ev.timeStamp - inicio.t);
    inicio = null;
    d.classList.remove("puxando");
    d.style.translate = "";
    if (ev.type === "pointerup" && (dy > 120 || (dy > 24 && v > 0.5))) d.close();
  };
  alca.addEventListener("pointerup", soltar);
  alca.addEventListener("pointercancel", soltar);
});

let passarFoto = () => {};
function abrirFoto(p, tipo, foto) {
  // miniaturas para trocar entre medalha, kit e cartaz
  const todas = fotosDa(p);
  $("foto-miniaturas").replaceChildren(...(todas.length > 1 ? todas.map(([t, u]) => {
    const b = botaoAcao("", "", () => abrirFoto(p, t, u), "mini");
    b.setAttribute("aria-pressed", String(t === tipo));
    b.replaceChildren(enquadrar(novaImagem(u, ""), p, t), criar("span", "", TIPO_FOTO[t]));
    return b;
  }) : []));
  const img = $("foto-img"), r = recorteDe(p, tipo);
  img.referrerPolicy = "no-referrer";
  $("foto-quadro").classList.toggle("recorte", !!r);
  $("foto-quadro").classList.toggle("clara", tipo === "medalha");
  passarFoto = (passo) => { const k = todas.findIndex(([t]) => t === tipo) + passo; if (todas[k]) abrirFoto(p, ...todas[k]); };
  posicionar(img, r);
  img.src = foto;
  img.alt = `${TIPO_FOTO[tipo]} – ${p.nome}`;
  $("foto-quadro").hidden = false;
  $("foto-post").replaceChildren();
  $("foto-titulo").textContent = `${TIPO_FOTO[tipo]} · ${p.nome}`;
  $("foto-nota").textContent = tipo === "medalha" && p.medalha_origem === "manual" ? "" : "Foto: site do organizador";
  abrirJanela(el.foto);
}

el.foto.addEventListener("keydown", (ev) => { const passo = { ArrowRight: 1, ArrowLeft: -1 }[ev.key]; if (passo) { ev.preventDefault(); passarFoto(passo); } });
{ // no celular, arrastar para o lado passa a foto
  let ini = null;
  $("foto-quadro").addEventListener("touchstart", (ev) => { ini = ev.touches.length === 1 ? [ev.touches[0].clientX, ev.touches[0].clientY] : null; }, { passive: true });
  $("foto-quadro").addEventListener("touchend", (ev) => {
    if (!ini) return;
    const dx = ev.changedTouches[0].clientX - ini[0], dy = ev.changedTouches[0].clientY - ini[1];
    ini = null;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.4) passarFoto(dx < 0 ? 1 : -1);
  }, { passive: true });
}
el.foto.addEventListener("close", () => $("foto-post").replaceChildren());

// Instagram: só o perfil da própria corrida. O endereço do perfil precisa ser o nome da prova;
// perfil de atleta, patrocinador, cronometragem ou de quem fez o site fica de fora.
const PERFIL_COMUM = "corrida corridas corre run runs runner runners running race maratona marathon meia half circuito trail ultra night noturna kids rua etapa edicao desafio festival treino treinao caminhada oficial brasil brazil br esporte esportes sport sports eventos evento de da do das dos".split(" ");
const PERFIL_FORA = /academia|prefeitura|crono|ticket|newbalance/; // empresas e serviços, não a corrida
function perfilDaProva(p) {
  const pal = (t) => semAcento(t || "").split(/[^a-z0-9]+/).filter((w) => w.length > 1);
  const nome = pal(p.nome), lugar = new Set([...pal(p.cidade), p.uf.toLowerCase()]);
  const fortes = nome.filter((w) => w.length > 2 && !/^\d+$/.test(w) && !PERFIL_COMUM.includes(w) && !lugar.has(w));
  for (const u of [].concat(p.instagram || [])) {
    const m = /^https:\/\/www\.instagram\.com\/([\w.]{4,30})\/$/.exec(u);
    if (!m) continue;
    const h = m[1].toLowerCase().replace(/[._]/g, "");
    const cobre = (lista) => { // quanto do endereço é explicado por essas palavras
      const c = [...h].map((x) => /\d/.test(x));
      for (const w of lista) for (let i = h.indexOf(w); i >= 0; i = h.indexOf(w, i + 1)) c.fill(true, i, i + w.length);
      return c.filter(Boolean).length / h.length;
    };
    if (PERFIL_FORA.test(h)) continue;
    const doNome = fortes.some((w) => h.includes(w)) && cobre([...nome, ...lugar, ...PERFIL_COMUM]) >= 0.8;
    const igual = h.length > 4 && cobre([...nome, "oficial"]) === 1; // o endereço é o próprio nome da prova
    if (doNome || igual) return m[1];
  }
  return "";
}
function quadroInstagram(titulo, caminho, classe) { // quadro oficial, público, sem login
  const q = document.createElement("iframe");
  q.className = "instagram-post" + (classe ? " " + classe : "");
  q.title = titulo;
  q.loading = "lazy";
  q.src = `https://www.instagram.com/${caminho}/embed/`;
  return q;
}

// ---------- a prova por inteiro (tudo dentro da página) ----------
function dataLonga(iso) {
  const { a, m, d, sem } = partesData(iso);
  return `${SEMANA[sem].slice(0, 3)}, ${d} de ${MESES[m - 1]} de ${a}`;
}
function secao(titulo, ...filhos) {
  const s = criar("section", "secao");
  s.append(criar("h3", "", titulo), ...filhos);
  return s;
}
function faixaFotos(p) { // capa da ficha: fotos da prova; sem foto, o mapa aproxima até a cidade
  const capa = criar("div", "capa"), faixa = criar("div", "faixa-fotos"), lista = fotosDa(p);
  const semFotos = () => {
    const m = Modelo.capa && Modelo.capa(p);
    if (m) { capa.className = "capa capa-mapa"; capa.replaceChildren(m); } else capa.remove();
  };
  for (const [t, url] of lista) {
    const b = criar("button", "quadro de-" + t);
    b.type = "button";
    b.setAttribute("aria-label", `Ampliar: ${TIPO_FOTO[t]}`);
    const im = novaImagem(url, `${TIPO_FOTO[t]} – ${p.nome}`);
    im.loading = "eager";
    aoFalhar(im, p, t, () => { b.remove(); if (!faixa.childElementCount) semFotos(); });
    if (!recorteDe(p, t)) { // a própria foto, desfocada, preenche as sobras
      const fundo = novaImagem(url, "");
      fundo.className = "quadro-fundo";
      fundo.setAttribute("aria-hidden", "true");
      fundo.addEventListener("error", () => fundo.remove());
      b.append(fundo);
    }
    b.append(enquadrar(im, p, t), criar("span", "quadro-nome", TIPO_FOTO[t]));
    if (lista.length === 1) im.addEventListener("load", () => {
      const r = recorteDe(p, t) ? 0 : im.naturalWidth / im.naturalHeight;
      if (r > 1.25) { b.style.height = "auto"; b.style.aspectRatio = Math.min(2.4, r); }
    });
    b.addEventListener("click", () => abrirFoto(p, t, im.src));
    faixa.appendChild(b);
  }
  if (lista.length) capa.append(faixa); else semFotos();
  if (lista.length > 1) passarFotos(capa, faixa);
  return capa.childElementCount ? capa : null;
}
function passarFotos(capa, faixa) { // uma foto inteira por vez, com setas e "1 de 3"
  const nav = criar("div", "passa-fotos"), nome = criar("b"), n = criar("span"), calmo = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const atual = () => {
    const x = faixa.getBoundingClientRect().left, d = [...faixa.children].map((q) => Math.abs(q.getBoundingClientRect().left - x));
    return d.indexOf(Math.min(...d));
  };
  const ir = (passo) => {
    const q = faixa.children[atual() + passo];
    if (q) faixa.scrollBy({ left: q.getBoundingClientRect().left - faixa.children[0].getBoundingClientRect().left - (faixa.children[atual()].getBoundingClientRect().left - faixa.children[0].getBoundingClientRect().left), behavior: calmo ? "auto" : "smooth" });
  };
  const volta = botaoAcao("seta", "", () => ir(-1), "volta"), vai = botaoAcao("seta", "", () => ir(1), "vai");
  volta.setAttribute("aria-label", "Foto anterior");
  vai.setAttribute("aria-label", "Próxima foto");
  const contar = () => {
    const total = faixa.childElementCount, i = atual();
    nav.hidden = total < 2;
    capa.classList.toggle("com-setas", total > 1);
    n.textContent = `${i + 1} de ${total}`;
    nome.textContent = faixa.children[i]?.querySelector(".quadro-nome")?.textContent || "";
    volta.disabled = i <= 0;
    vai.disabled = i >= total - 1;
  };
  faixa.addEventListener("scroll", contar, { passive: true });
  new MutationObserver(contar).observe(faixa, { childList: true });
  nav.append(nome, volta, n, vai);
  capa.append(nav);
  requestAnimationFrame(contar);
}
function blocoData(iso) { // folhinha: dia grande, mês e dia da semana
  const { d, m, sem } = partesData(iso), t = criar("time", "folhinha");
  t.dateTime = iso;
  t.append(criar("small", "", MESES[m - 1].slice(0, 3)), criar("b", "", String(d)), criar("small", "", SEMANA[sem].slice(0, 3)));
  return t;
}
function distanciasDe(p) { // "5/3km" vira 3 km e 5 km, em ordem
  const kms = [...new Set(p.km || [])].sort((a, b) => a - b);
  if (!kms.length) return null;
  const l = criar("ul", "distancias");
  l.append(...kms.map((k) => { const li = criar("li", "", kmTexto(k)); li.append(criar("small", "", " km")); return li; }));
  return l;
}
function provasPerto(p) { // outras opções na região, em datas próximas
  if (p.lat == null) return null;
  const t0 = new Date(p.data).getTime(), hoje = hojeISO();
  const r = estado.provas.filter((q) => q !== p && q._aba === "abertas" && q.lat != null && q.data >= hoje && !q.data_incerta)
    .map((q) => ({ q, km: distanciaKm(p.lat, p.lon, q.lat, q.lon), dias: Math.abs(new Date(q.data).getTime() - t0) / 86400000 }))
    .filter((x) => x.km <= 80 && x.dias <= 60).sort((a, b) => a.dias + a.km / 3 - b.dias - b.km / 3).slice(0, 4);
  if (!r.length) return null;
  const ul = criar("ul", "perto-daqui");
  ul.append(...r.map(({ q, km }) => {
    const li = criar("li"), a = criar("a"), t = criar("span");
    a.href = "?prova=" + encodeURIComponent(q.id);
    t.append(criar("b", "", q.nome), criar("small", "", `${q.cidade} – ${q.uf}${km >= 1 ? ` · a ${Math.round(km)} km` : ""}`));
    a.append(blocoData(q.data), t);
    a.addEventListener("click", (ev) => abrirPeloLink(ev, q, kmAte(q)));
    li.append(a);
    return li;
  }));
  return secao("Outras por perto", ul);
}
// alguns sites repetem o endereço ("Rua X, 1: Rua X, 1, Cidade"): fica só o mais completo
function enderecoLimpo(p) {
  const partes = (p.endereco || "").split(/:\s+/);
  const numero = (s) => semAcento(s).match(/\d+/)?.[0];
  return partes.length > 1 && partes.every((x) => numero(x) && numero(x) === numero(partes[0]))
    ? partes.reduce((a, b) => (b.length > a.length ? b : a)) : p.endereco;
}
function fatos(p, km) {
  const dl = criar("dl", "fatos");
  const linha = (nome, titulo, valor, extra) => {
    const d = criar("div");
    const dt = criar("dt");
    dt.append(icone(nome), document.createTextNode(titulo));
    const dd = criar("dd", "", valor);
    if (extra) dd.appendChild(criar("small", "", extra));
    d.append(dt, dd);
    dl.appendChild(d);
  };
  const lugar = (enderecoLimpo(p) || p.largada || "").replace(/,?\s*\d{5}-?\d{3}\b.*$/, "");
  if (lugar || km) linha("local", lugar ? "Local" : "Cidade", lugar || `${p.cidade} – ${p.uf}`,
    [lugar && !semAcento(lugar).includes(semAcento(p.cidade)) ? `${p.cidade} – ${p.uf}` : "", km ? `a ${Math.round(km)} km de ${estado.lugar && estado.lugar.cidade || "você"}` : ""].filter(Boolean).join(" · "));
  if (p.horario) linha("relogio", "Horário", p.horario);
  if (p.distancias && !(p.km || []).length) linha("numero", "Distâncias", p.distancias);
  if ((p.inscricoes_ate || abreDepois(p)) && !situacao(p)) linha("relogio", "Inscrições", textoPrazo(p).replace(/^Inscrições /, "").replace(/^./, (c) => c.toUpperCase()));
  if (p.organizador) linha("gente", "Organização", p.organizador);
  return dl.childElementCount ? dl : null;
}
function conferida(p) { // quando a página da prova foi lida pela última vez
  if (!linkSeguro(p.site) || passou(p)) return null;
  if (!p.conferida) return criar("p", "conferida", "Não conseguimos ler a página da prova. Confira os dados lá.");
  const { d, m } = partesData(p.conferida);
  return criar("p", "conferida", `Página da prova lida em ${p2(d)}/${p2(m)}.`);
}
function abrirFicha(p, km, sozinha) {
  estado.escolhida = p.id;
  const sit = situacao(p);
  const semData = p.data_incerta || p.cancelada;
  $("ficha-data").textContent = p.cancelada ? "" : p.data_incerta ? "Data a confirmar" : dataLonga(p.data);
  const corpo = $("ficha-corpo"), cabeca = criar("div", "ficha-cabeca"), nomes = criar("div"), titulo = criar("h2", "", p.nome);
  titulo.id = "ficha-titulo";
  const quando = sit || semData ? "" : textoFalta(p.data);
  nomes.append(titulo, criar("p", "ficha-onde", `${p.cidade} – ${p.uf}${quando ? ` · ${quando}` : ""}`));
  if (!semData) cabeca.append(blocoData(p.data));
  cabeca.append(nomes);

  const tempo = criar("p", "tempo");
  tempo.hidden = true;
  tempo.setAttribute("role", "status");
  const acoes = criar("div", "acoes"), falta = diasAte(p.data), guardar = estrelaDe(p);
  guardar.append(criar("span", "", "Favoritar"));
  guardar.setAttribute("aria-label", `Favoritar ${p.nome}`);
  acoes.append(guardar);
  if (sit !== "cancelada" && !p.data_incerta) {
    const eu = botaoAcao("certo", passou(p) ? "Já corri" : "Inscrito", () => {
      favoritar(p, true, !inscrito(p));
      if (estado.so.has("favoritas")) desenhar();
    });
    eu.dataset.inscrito = p.id;
    eu.setAttribute("aria-label", passou(p) ? `Já corri: ${p.nome}` : `Estou inscrito: ${p.nome}`);
    eu.setAttribute("aria-pressed", String(inscrito(p)));
    acoes.append(eu);
  }
  if (!sit && !p.data_incerta) acoes.appendChild(botaoAcao("agenda", "Agenda", () => baixarAgenda(p)));
  const comp = botaoAcao("enviar", "Enviar", () => compartilhar(p, comp));
  acoes.appendChild(comp);
  if (p.lat != null && !sit && falta >= 0 && falta <= 15) {
    const bt = botaoAcao("sol", "Previsão", () => previsao(p, tempo, bt));
    acoes.appendChild(bt);
  }
  const partes = [faixaFotos(p), cabeca, etiquetas(p), acoes, tempo, oQueVem(p), fatos(p, km), conferida(p)];

  // medalha: só da página da prova ou do Instagram da própria corrida
  const post = linkSeguro(p.medalha_instagram, true);
  const site = linkSeguro(p.site);
  const perfil = perfilDaProva(p);
  if (!p.medalha_foto && !post && !perfil) {
    const v = criar("div", "sem-medalha");
    v.append(icone("medalha"), criar("p", "", "Ainda sem foto da medalha"));
    partes.push(secao("Medalha", v));
  }
  if (post && /^https:\/\/www\.instagram\.com\/(p|reel)\/[\w-]+\/$/.test(post)) partes.push(secao("Medalha no Instagram", quadroInstagram(`Medalha no Instagram – ${p.nome}`, post.slice(26, -1))));
  if (perfil) partes.push(secao("Instagram da corrida", quadroInstagram(`Instagram da corrida – ${p.nome}`, perfil, "perfil")));
  if (p.foto_no_site && site && !p.medalha_foto) partes.push(linkExterno(site, "acao", "Fotos no site da prova"));

  const onde = enderecoLimpo(p) || (p.largada ? `${p.largada}, ${p.cidade} - ${p.uf}` : `${p.cidade} - ${p.uf}`);
  const mapa = document.createElement("iframe");
  mapa.className = "mapa";
  mapa.title = `Mapa: ${onde}`;
  mapa.loading = "lazy";
  mapa.referrerPolicy = "no-referrer";
  const q = p.local_lat != null ? `${p.local_lat},${p.local_lon}` : onde;
  mapa.src = `https://maps.google.com/maps?q=${encodeURIComponent(q)}&z=${p.endereco || p.largada ? 15 : 12}&output=embed`;
  partes.push(secao("Onde fica", mapa));

  partes.push(provasPerto(p));
  const pag = linkSeguro(p.link, true);
  if (pag && p.origem && !site) partes.push(linkExterno(pag, "fonte-link", "Ver no calendário"));
  if (pag && !p.origem) partes.push(linkExterno(pag, "fonte-link", site ? "Ver no CorridasBR" : "Página da prova"));
  corpo.replaceChildren(...partes.filter(Boolean));

  // pé: valor e inscrição sempre à mão
  const pe = $("ficha-pe");
  const preco = textoPreco(p);
  pe.replaceChildren();
  const valor = criar("div", "pe-valor");
  if (preco) valor.append(criar("strong", "", preco));
  const obs = sit ? (sit === "cancelada" ? "" : AVISO[sit][1]) : p.inscricoes_ate || abreDepois(p) ? textoPrazo(p)
    : preco && p.preco_max && p.preco_max !== p.preco_min ? "Varia por distância, kit ou lote" : preco ? "" : site ? "Valor no site da prova" : "Link de inscrição ainda não encontrado";
  if (obs) valor.append(criar("small", "", obs));
  pe.appendChild(valor);
  if (site) pe.appendChild(linkExterno(site, sit ? "botao claro" : "botao", sit ? "Página da prova" : "Inscrição"));

  if (telaLarga.matches) {
    el.lado.hidden = false;
    el.corpo.classList.add("com-prova");
  } else {
    if (!el.ficha.open) history.pushState({ prova: p.id }, "", enderecoDa(p));
    abrirJanela(el.ficha);
  }
  corpo.scrollTop = 0;
  marcarEscolhida();
  if (telaLarga.matches && !sozinha) { mostrarInteira(p.id); corpo.focus({ preventScroll: true }); } // o teclado segue dentro da prova; Esc volta à lista
  if (Modelo.aoAbrir) Modelo.aoAbrir(p);
}
// no computador, fechar a ficha que fica ao lado
el.lado.addEventListener("click", (ev) => { if (ev.target.closest("[data-fechar]")) fecharLado(); });
document.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && Modelo.fichaSobDemanda && !el.lado.hidden && !document.querySelector("dialog[open]") && !ev.defaultPrevented) { ev.preventDefault(); fecharLado(); } });
function fecharLado() {
  el.lado.hidden = true;
  el.corpo.classList.remove("com-prova");
  const id = estado.escolhida;
  estado.escolhida = null;
  marcarEscolhida();
  if (Modelo.aoFechar) Modelo.aoFechar();
  el.lista.querySelector(`[data-prova="${CSS.escape(id || "")}"] .abrir`)?.focus({ preventScroll: true });
}
function mostrarInteira(id) { // a prova tocada estava pela metade na lista: rola até ela caber
  const li = el.lista.querySelector(`[data-prova="${CSS.escape(id)}"]`), cx = $("rolagem");
  if (!li) return;
  const a = li.getBoundingClientRect(), b = cx.getBoundingClientRect();
  if (a.bottom < b.top || a.top > b.bottom) return;
  li.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}
function marcarEscolhida() {
  el.lista.querySelectorAll("[data-prova]").forEach((li) => {
    const sim = telaLarga.matches && li.dataset.prova === estado.escolhida;
    li.classList.toggle("escolhida", sim);
    const a = li.querySelector(".abrir");
    if (sim) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current");
  });
}
// a mesma ficha mora ao lado da lista (computador) ou na janela (celular)
function acomodarFicha() {
  if (telaLarga.matches) {
    if (el.ficha.open) el.ficha.close();
    el.lado.appendChild($("ficha-caixa"));
    if (estado.provas.length) desenhar();
  } else {
    el.lado.hidden = true;
    el.corpo.classList.remove("com-prova");
    el.ficha.appendChild($("ficha-caixa"));
    marcarEscolhida();
  }
}
telaLarga.addEventListener("change", acomodarFicha);
// o botão "voltar" do celular fecha a prova, sem sair da página
el.ficha.addEventListener("close", () => {
  if (!telaLarga.matches) $("ficha-corpo").replaceChildren(); // desliga mapa e busca
  if (history.state && history.state.prova) history.back();
});
window.addEventListener("popstate", () => { // um passo por vez: foto, prova, lista, mapa
  if (el.foto.open) {
    el.foto.close();
    const p = el.ficha.open && estado.provas.find((x) => x.id === estado.escolhida);
    if (p) { history.pushState({ prova: p.id }, "", enderecoDa(p)); return; }
  }
  if (el.ficha.open) el.ficha.close();
  else if (Modelo.atual === "lista" && !telaLarga.matches && !(history.state && history.state.lista)) Modelo.modo("mapa");
  gravarEndereco();
});
function abrirPeloLink(ev, p, km) {
  if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.button) return; // nova aba continua funcionando
  ev.preventDefault();
  abrirFicha(p, km);
}

// ---------- filtro ----------
let hojeAtual = "";
function prepararDia() { // guarda a situação de cada prova uma vez por dia
  const hoje = hojeISO();
  if (hojeAtual === hoje) return;
  hojeAtual = hoje;
  const corte = somarDias(hoje, -60); // as já realizadas ficam 60 dias
  for (const p of estado.provas) {
    const s = situacao(p);
    p._aba = p.data < corte ? "" : s === "realizada" ? "realizadas" : s ? "encerradas" : "abertas";
    p._junto = s === "encerrada" && p.data > hoje && p.faixas.includes("ironman"); // são poucas e esgotam em minutos: aparecem com as abertas, com o aviso
  }
}
function periodo() { // [desde, até] do filtro rápido de datas
  const q = estado.quando;
  if (q === "fds") return fimDeSemana();
  if (q === "7" || q === "30") return [hojeISO(), somarDias(hojeISO(), Number(q))];
  if (/^\d{4}-\d\d-\d\d$/.test(q)) return [q, somarDias(q, 1)];
  if (q[0] === "d") return [q.slice(1), q.slice(1)]; // um dia só
  if (q[0] === "p") { const [a, b] = q.slice(1).split("_"); return [a || "0", b || "9"]; } // de uma data até outra
  return null;
}
function kmAte(p, l = estado.lugar) {
  return l && l.lat != null && p.lat != null ? distanciaKm(l.lat, l.lon, p.lat, p.lon) : null;
}
function noLugar(p, l, raio) {
  if (!l) return true;
  if (l.tipo === "uf") return p.uf === l.uf;
  if (l.tipo === "area") { const [a, b, c, d] = l.caixa; return p.lat != null && p.lon >= a && p.lat >= b && p.lon <= c && p.lat <= d; }
  if (l.tipo === "cidade" && p.uf === l.uf && p.cidade === l.cidade) return true;
  if (!raio && l.tipo === "cidade") return false;
  const km = kmAte(p, l);
  return km !== null && km <= (raio || 25);
}
// "menos" = filtros a ignorar; serve para contar quantas provas cada opção teria
function criarTeste(menos = {}, troca = {}) {
  const e = { ...estado, ...troca };
  const per = menos.quando ? null : periodo(), termos = e.texto && !menos.texto ? Busca.termosDe(e.texto) : null;
  const max = e.valor === "" || menos.valor ? null : Number(e.valor);
  const min = e.valorMin === "" || menos.valor ? null : Number(e.valorMin);
  const porKm = e.kmMin !== "" || e.kmMax !== "", deKm = Number(e.kmMin || 0), ateKm = e.kmMax === "" ? Infinity : Number(e.kmMax);
  const soFav = e.so.has("favoritas");
  return (p) => {
    if (soFav && !estado.favoritas.has(p.id)) return false;
    if (menos.aba || soFav ? !p._aba : p._aba !== e.aba && !(p._junto && e.aba === "abertas")) return false;
    if (!menos.faixas && e.faixas.size && !p.faixas.some((f) => e.faixas.has(f))) return false;
    if (!menos.tipos && e.tipos.size && !tiposDa(p).some((t) => (!menos.trail || t !== "trail") && e.tipos.has(t)) && !(menos.trail && e.tipos.size === 1 && e.tipos.has("trail"))) return false;
    if (!menos.quando && e.mes && !per && p.data.slice(0, 7) !== e.mes) return false;
    if (per && (p.data < per[0] || p.data > per[1])) return false;
    if (termos && !Busca.bate(p._busca, termos)) return false;
    if (e.so.has("medalha") && !p.medalha_foto) return false;
    if (e.so.has("valor") && p.preco_min == null && !gratuita(p)) return false;
    if (e.so.has("kit") && !(p.kit && p.kit.length)) return false;
    if (max !== null) { const v = precoBase(p); if (v == null || v > max) return false; }
    if (min !== null) { const v = precoBase(p); if (v == null || Math.max(v, p.preco_max || 0) < min) return false; }
    if (porKm && !(p.km || []).some((k) => k >= deKm && k <= ateKm)) return false;
    return menos.lugar || noLugar(p, e.lugar, e.raio);
  };
}
const contar = (menos, troca) => { const t = criarTeste(menos, troca); let n = 0; for (const p of estado.provas) if (t(p)) n++; return n; };
// no mesmo dia: primeiro as que têm mais para mostrar (medalha, valor); treinos por último
const riqueza = (p) => (p.medalha_foto ? 4 : 0) + (p.preco_min != null ? 2 : 0) + (p.cartaz ? 1 : 0) - (/\btrein(o|ao|oes)\b/.test(p._busca) ? 8 : 0);
function filtrar() {
  const t = criarTeste();
  const r = estado.provas.filter(t).map((p) => ({ p, km: kmAte(p) }));
  const sinal = estado.aba === "realizadas" && !estado.so.has("favoritas") ? -1 : 1;
  const porData = (a, b) => (a.p.data < b.p.data ? -sinal : a.p.data > b.p.data ? sinal : riqueza(b.p) - riqueza(a.p) || ordemAlfabetica(a.p.nome, b.p.nome));
  if (estado.ordem === "distancia" && estado.lugar && estado.lugar.lat != null) r.sort((a, b) => (a.km ?? 1e9) - (b.km ?? 1e9) || porData(a, b));
  else if (estado.ordem === "preco") {
    const v = (x) => precoBase(x.p) ?? Infinity;
    r.sort((a, b) => (v(a) === v(b) ? 0 : v(a) - v(b)) || porData(a, b));
  } else r.sort(porData);
  return r;
}

// ---------- a escolha em palavras ----------
const nomeMes = (ym) => { const [a, m] = ym.split("-").map(Number); return MESES[m - 1] + (a !== new Date().getFullYear() && m === new Date().getMonth() + 1 ? ` de ${a}` : ""); };
function textoFds(sab) {
  const a = partesData(sab), b = partesData(somarDias(sab, 1));
  return a.m === b.m ? `${a.d} e ${b.d} de ${MESES[a.m - 1]}` : `${a.d} de ${MESES[a.m - 1]} e ${b.d} de ${MESES[b.m - 1]}`;
}
function nomeLugar(l = estado.lugar) {
  return !l ? "" : l.tipo === "uf" ? UF_NOMES[l.uf] : l.tipo === "cidade" ? `${l.cidade} – ${l.uf}` : l.tipo === "area" ? "Área do mapa" : "Perto de mim";
}
function textoQuando(q = estado.quando, mes = estado.mes) {
  if (q === "fds") return "Este fim de semana";
  if (q === "7" || q === "30") return `Próximos ${q} dias`;
  if (q[0] === "p") { const [a, b] = q.slice(1).split("_").map((v) => v && v.slice(8) + "/" + v.slice(5, 7)); return a && b ? `De ${a} a ${b}` : a ? `A partir de ${a}` : `Até ${b}`; }
  if (q[0] === "d") { const x = partesData(q.slice(1)), n = diasAte(q.slice(1)); return (n === 0 ? "Hoje, " : n === 1 ? "Amanhã, " : "") + `${x.d} de ${MESES[x.m - 1]}`; }
  if (q) return textoFds(q);
  return mes ? nomeMes(mes) : "";
}
const NOME_FAIXA = { "5K": "5K", "10K": "10K", "21K": "21K", "42K": "42K", triatlo: "Triatlo", ironman: "Ironman", outras: "Outras distâncias" };
const NOME_SO = { medalha: "Com foto da medalha", valor: "Com valor", kit: "Com kit", favoritas: "Favoritas" };
function escolhas() { // [texto, como tirar]
  const r = [];
  if (estado.lugar) r.push([nomeLugar() + (estado.lugar.tipo !== "uf" && estado.lugar.tipo !== "area" && estado.raio ? ` e até ${estado.raio} km` : ""), () => tirarLugar()]);
  if (estado.texto) r.push([`“${estado.texto}”`, () => { estado.texto = ""; }]);
  for (const f of estado.faixas) r.push([NOME_FAIXA[f] || f, () => estado.faixas.delete(f)]);
  for (const t of estado.tipos) r.push([rotuloTipo[t] || t, () => estado.tipos.delete(t)]);
  if (textoQuando()) r.push([textoQuando(), () => { estado.mes = ""; estado.quando = ""; }]);
  if (estado.kmMin !== "" || estado.kmMax !== "") r.push([estado.kmMin === "" ? `Até ${estado.kmMax} km` : estado.kmMax === "" ? `${estado.kmMin} km ou mais` : `De ${estado.kmMin} a ${estado.kmMax} km`, () => { estado.kmMin = estado.kmMax = ""; }]);
  if (estado.valor !== "" || estado.valorMin !== "") r.push([estado.valor === "0" ? "Grátis" : estado.valorMin === "" ? `Até R$ ${estado.valor}` : estado.valor === "" ? `R$ ${estado.valorMin} ou mais` : `De R$ ${estado.valorMin} a R$ ${estado.valor}`, () => { estado.valor = estado.valorMin = ""; }]);
  for (const s of estado.so) r.push([NOME_SO[s] || s, () => (s === "favoritas" ? verFavoritas(false) : estado.so.delete(s))]);
  return r;
}
let buscaAntes = null;
function verFavoritas(sim) { // abre as favoritas do Brasil todo e, ao sair, devolve a busca que estava na tela
  if (sim === estado.so.has("favoritas")) return;
  if (sim) {
    const { lugar, mes, quando, texto, valor, valorMin, kmMin, kmMax, aba, ordem } = estado;
    buscaAntes = { lugar, mes, quando, texto, valor, valorMin, kmMin, kmMax, aba, ordem, faixas: new Set(estado.faixas), tipos: new Set(estado.tipos), so: new Set(estado.so) };
    limparTudo();
    estado.so.add("favoritas");
  } else {
    estado.so.delete("favoritas");
    if (buscaAntes) Object.assign(estado, buscaAntes);
    buscaAntes = null;
  }
}
function limparTudo() {
  tirarLugar();
  Object.assign(estado, { mes: "", quando: "", texto: "", valor: "", valorMin: "", kmMin: "", kmMax: "", aba: "abertas", ordem: "data" });
  estado.faixas.clear(); estado.tipos.clear(); estado.so.clear();
}
function tirarLugar() {
  estado.lugar = null;
  if (estado.ordem === "distancia") estado.ordem = "data";
}

// ---------- endereço da página guarda a busca ----------
function lerEndereco() {
  const q = new URLSearchParams(location.search);
  const lista = (k) => (q.get(k) || "").split(",").filter(Boolean);
  const uf = q.get("uf") || "", cidade = q.get("cidade") || "";
  if (uf && UF_NOMES[uf] && cidade) {
    const c = estado.indice.lista.find((x) => x.uf === uf && x.nome === cidade);
    estado.lugar = { tipo: "cidade", cidade, uf, lat: c ? c.lat : null, lon: c ? c.lon : null };
    estado.raio = [0, 10, 25, 50, 100, 200].includes(Number(q.get("raio") || 0)) ? Number(q.get("raio") || 0) : 50;
  } else if (UF_NOMES[uf]) estado.lugar = { tipo: "uf", uf };
  const area = (q.get("area") || "").split(",").map(Number);
  if (area.length === 4 && area.every(Number.isFinite)) estado.lugar = { tipo: "area", caixa: area };
  // link antigo com data que já passou: abre sem a data, em vez de vazio
  const velha = (v) => q.get("ver") !== "realizadas" && v < hojeISO().slice(0, v.length);
  const mes = q.get("mes") || "", quando = q.get("quando") || "";
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(mes) && !velha(mes)) estado.mes = mes;
  if (/^(fds|7|30)$/.test(quando) || (/^d?\d{4}-\d\d-\d\d$/.test(quando) && !isNaN(new Date(quando.replace("d", ""))) && !velha(somarDias(quando.replace("d", ""), quando[0] === "d" ? 0 : 1)))) estado.quando = quando;
  if (/^p(\d{4}-\d\d-\d\d)?_(\d{4}-\d\d-\d\d)?$/.test(quando) && quando !== "p_" && !(quando.split("_")[1] && velha(quando.split("_")[1]))) estado.quando = quando;
  for (const [k, campo] of [["valormin", "valorMin"], ["kmde", "kmMin"], ["kmate", "kmMax"]]) if (/^\d{1,4}$/.test(q.get(k) || "")) estado[campo] = String(Number(q.get(k)));
  estado.texto = (q.get("q") || "").slice(0, 80);
  if (/^\d{1,4}$/.test(q.get("valor") || "")) estado.valor = String(Number(q.get("valor")));
  if (["preco"].includes(q.get("ordem"))) estado.ordem = "preco";
  if (["encerradas", "realizadas"].includes(q.get("ver"))) estado.aba = q.get("ver");
  if (["fotos", "galeria"].includes(q.get("vista"))) estado.vista = "fotos";
  lista("dist").filter((x) => NOME_FAIXA[x] || /^[1-9]\d{0,2}K$/.test(x)).forEach((x) => estado.faixas.add(x));
  lista("tipo").filter((x) => rotuloTipo[x]).forEach((x) => estado.tipos.add(x));
  lista("so").filter((x) => NOME_SO[x]).forEach((x) => estado.so.add(x));
}
function gravarEndereco() {
  if (el.ficha.open) return; // o endereço é o da prova aberta
  const q = new URLSearchParams(), l = estado.lugar;
  if (l && l.uf) q.set("uf", l.uf);
  if (l && l.tipo === "cidade") { q.set("cidade", l.cidade); if (estado.raio) q.set("raio", estado.raio); }
  if (l && l.tipo === "area") q.set("area", l.caixa.join(","));
  if (estado.texto) q.set("q", estado.texto);
  if (estado.faixas.size) q.set("dist", [...estado.faixas].join(","));
  if (estado.tipos.size) q.set("tipo", [...estado.tipos].join(","));
  if (estado.quando) q.set("quando", estado.quando); else if (estado.mes) q.set("mes", estado.mes);
  if (estado.valor !== "") q.set("valor", estado.valor);
  if (estado.valorMin !== "") q.set("valormin", estado.valorMin);
  if (estado.kmMin !== "") q.set("kmde", estado.kmMin);
  if (estado.kmMax !== "") q.set("kmate", estado.kmMax);
  if (estado.so.size) q.set("so", [...estado.so].join(","));
  if (estado.aba !== "abertas") q.set("ver", estado.aba);
  if (estado.ordem === "preco") q.set("ordem", "preco");
  if (estado.vista === "fotos") q.set("vista", "fotos");
  const novo = location.pathname + (q.toString() ? "?" + q : "");
  if (novo !== location.pathname + location.search) history.replaceState(history.state, "", novo);
}

// ---------- campo de busca com sugestões ----------
let opcoes = [], ativa = -1;
function fecharSugestoes() {
  el.sugestoes.hidden = true;
  el.busca.setAttribute("aria-expanded", "false");
  el.busca.removeAttribute("aria-activedescendant");
}
function destacar(i) {
  ativa = i;
  el.sugestoes.querySelectorAll("[role=option]").forEach((li, k) => {
    li.setAttribute("aria-selected", String(k === i));
    if (k === i) { el.busca.setAttribute("aria-activedescendant", li.id); li.scrollIntoView({ block: "nearest" }); }
  });
}
const nProvas = (n) => (n === 1 ? "1 prova" : `${inteiro.format(n)} provas`);
function descrever(r) { // "Meia maratona · Curitiba – PR · março"
  return [r.texto && `“${r.texto}”`, ...r.faixas.map((f) => ({ "21K": "Meia maratona", "42K": "Maratona", triatlo: "Triatlo", ironman: "Ironman" }[f] || f)), ...r.tipos.map((t) => rotuloTipo[t]),
    r.gratis && "Grátis", r.valor && `Até R$ ${r.valor}`, ...r.so.map((x) => NOME_SO[x]), r.lugar && nomeLugar(r.lugar), (r.mes || r.quando) && textoQuando(r.quando, r.mes)].filter(Boolean).join(" · ");
}
function trocaDe(r) { // como o estado fica depois de aceitar a frase escrita
  const t = { texto: r.texto, lugar: r.lugar || estado.lugar };
  if (r.lugar && r.lugar.tipo === "cidade" && !estado.raio) t.raio = 50;
  if (r.faixas.length) t.faixas = new Set(r.faixas);
  if (r.tipos.length) t.tipos = new Set(r.tipos);
  if (r.mes) Object.assign(t, { mes: r.mes, quando: "" });
  if (r.quando) Object.assign(t, { quando: r.quando, mes: "" });
  if (r.gratis) Object.assign(t, { valor: "0", valorMin: "" }); else if (r.valor) t.valor = r.valor;
  if (r.so.length) t.so = new Set([...estado.so, ...r.so].filter((x) => x !== "favoritas"));
  return t;
}
function contarCom(troca) { // conta como ficaria, sem mudar a tela
  const antes = { ...estado };
  Object.assign(estado, { so: new Set([...estado.so].filter((x) => x !== "favoritas")) }, troca);
  const n = contar();
  Object.assign(estado, antes);
  return n;
}
function aplicar(troca) {
  estado.so.delete("favoritas");
  buscaAntes = null;
  Object.assign(estado, troca);
  el.busca.value = "";
  el.msg.textContent = "";
  fecharSugestoes();
  mudou();
}
function sugerir() {
  const texto = el.busca.value.trim();
  opcoes = [];
  const grupos = [];
  const opcaoLugar = (l, sub, n) => ({ ic: "local", titulo: nomeLugar(l), sub, n, agir: () => aplicar({ lugar: l, texto: "" }) });
  if (!texto) {
    const contagem = {};
    for (const p of estado.provas) if (p._aba === "abertas") { const k = p.cidade + "|" + p.uf; contagem[k] = (contagem[k] || 0) + 1; }
    grupos.push(["", [{ ic: "mira", titulo: "Perto de mim", sub: "", agir: () => { fecharSugestoes(); pertoDeMim(); } }]]);
    grupos.push(["Cidades com mais provas", Object.entries(contagem).sort((a, b) => b[1] - a[1]).slice(0, 7).map(([k]) => {
      const [cidade, uf] = k.split("|"), c = estado.indice.lista.find((x) => x.nome === cidade && x.uf === uf);
      const l = { tipo: "cidade", cidade, uf, lat: c ? c.lat : null, lon: c ? c.lon : null };
      return opcaoLugar(l, "", contarCom({ lugar: l, texto: "" }));
    }).sort((a, b) => b.n - a.n)]);
  } else {
    const hoje = hojeISO();
    let r = Busca.interpretar(texto, estado.indice, hoje), corrigido = "";
    const cidades = Busca.cidadesCom(texto, estado.indice, 4), ufs = Busca.estadosCom(texto);
    const vale = (x) => Busca.partes(x) || (x.texto && contarCom({ ...trocaDe(x) }));
    if (!cidades.length && !ufs.length && !(Busca.partes(r) && !r.texto)) { // já entendeu tudo: não há o que corrigir
      const c = Busca.corrigir(texto, estado.vocabulario);
      if (c) { const rc = Busca.interpretar(c, estado.indice, hoje); if (vale(rc)) { r = rc; corrigido = c; } }
    }
    const soLugar = Busca.partes(r) === 1 && r.lugar && !r.texto;
    if (Busca.partes(r) && !soLugar) {
      const opcao = (x) => { const t = trocaDe(x); return { ic: "busca", titulo: descrever(x), sub: "", n: contarCom(t), agir: () => aplicar(t) }; };
      let o = opcao(r);
      if (!o.n && r.texto) { const semPalavra = opcao({ ...r, texto: "" }); if (semPalavra.n) o = semPalavra; } // uma palavra a mais não pode zerar a busca
      grupos.push([corrigido ? "Você quis dizer" : "", [o]]);
    }
    if (/(^|\s)(perto|proxim[oa]s?)(\s+d[eo]|$)/.test(semAcento(texto))) grupos.push(["", [{ ic: "mira", titulo: "Perto de mim", sub: "", agir: () => { el.busca.value = ""; fecharSugestoes(); pertoDeMim(); } }]]);
    const lugares = [];
    if (soLugar && r.lugar.tipo === "uf") lugares.push(opcaoLugar(r.lugar, "Estado inteiro", contarCom({ lugar: r.lugar, texto: "" })));
    if (soLugar && r.lugar.tipo === "cidade" && !cidades.some((c) => c.nome === r.lugar.cidade && c.uf === r.lugar.uf)) { // apelido: "bh", "floripa"
      lugares.push(opcaoLugar(r.lugar, estado.raio ? `e até ${estado.raio} km` : "", contarCom({ lugar: r.lugar, texto: "" })));
    }
    for (const c of cidades) {
      const l = { tipo: "cidade", cidade: c.nome, uf: c.uf, lat: c.lat, lon: c.lon };
      lugares.push(opcaoLugar(l, estado.raio ? `e até ${estado.raio} km` : "", contarCom({ lugar: l, texto: "" })));
    }
    for (const u of ufs.slice(0, 2)) if (!(soLugar && r.lugar.uf === u && r.lugar.tipo === "uf")) lugares.push(opcaoLugar({ tipo: "uf", uf: u }, "Estado inteiro", contarCom({ lugar: { tipo: "uf", uf: u }, texto: "" })));
    if (lugares.length) grupos.push(["Lugares", lugares]);
    // provas com todas as palavras no nome
    const termos = Busca.termosDe(corrigido || texto);
    const achadas = termos.length ? estado.provas.filter((p) => p._aba && Busca.bate(p._nome, termos)) : [];
    const peso = { abertas: 0, encerradas: 1, realizadas: 2 };
    achadas.sort((a, b) => peso[a._aba] - peso[b._aba] || (a.data < b.data ? -1 : 1));
    if (achadas.length) {
      const itens = achadas.slice(0, 4).map((p) => {
        const { d, m } = partesData(p.data), s = situacao(p);
        return { ic: "medalha", titulo: p.nome, sub: `${d} ${MESES[m - 1].slice(0, 3)} · ${p.cidade} – ${p.uf}${s ? " · " + AVISO[s][1] : ""}`,
          agir: () => { fecharSugestoes(); el.busca.value = ""; el.busca.blur(); abrirFicha(p, kmAte(p)); } };
      });
      const nome = corrigido || texto, soAqui = { texto: nome, lugar: null, faixas: new Set(), tipos: new Set(), mes: "", quando: "" };
      const n = contarCom(soAqui);
      if (achadas.length > 1 && n > 1) itens.unshift({ ic: "busca", titulo: `Todas com “${nome}”`, sub: "", n, agir: () => aplicar(soAqui) });
      grupos.push(["Provas", itens]);
      const g = grupos[0]; // a frase não daria nada, mas há prova com esse nome: ela vem primeiro
      if (g[0] !== "Provas" && g[1][0].n === 0 && g[1].length === 1) grupos.push(grupos.shift());
    }
  }
  const filhos = [];
  for (const [titulo, itens] of grupos) {
    if (!itens.length) continue;
    if (titulo) { const g = criar("li", "grupo", titulo); g.setAttribute("role", "presentation"); filhos.push(g); }
    for (const o of itens) {
      const li = criar("li"), k = opcoes.push(o) - 1, meio = criar("div");
      li.id = "op-" + k;
      li.setAttribute("role", "option");
      li.setAttribute("aria-selected", "false");
      meio.style.minWidth = 0;
      meio.append(Object.assign(criar("b", "", o.titulo), { style: "display:block" }));
      if (o.sub) meio.append(criar("small", "", o.sub));
      li.append(icone(o.ic), meio, criar("small", "", o.n != null ? nProvas(o.n) : ""));
      li.addEventListener("pointermove", () => { if (ativa !== k) destacar(k); });
      li.addEventListener("click", () => o.agir());
      filhos.push(li);
    }
  }
  if (!opcoes.length) { const v = criar("li", "grupo", "Nada com esse nome. Tente a cidade ou parte do nome."); v.setAttribute("role", "presentation"); filhos.push(v); }
  el.sugestoes.replaceChildren(...filhos);
  el.sugestoes.hidden = false;
  el.busca.setAttribute("aria-expanded", "true");
  ativa = -1;
  if (texto && opcoes.length) destacar(0);
  el.sugestoes.scrollTop = 0;
}
let esperaBusca;
el.busca.addEventListener("input", () => { clearTimeout(esperaBusca); esperaBusca = setTimeout(sugerir, 90); });
el.busca.addEventListener("focus", () => { if (estado.provas.length) sugerir(); });
el.busca.addEventListener("click", () => { if (el.sugestoes.hidden && estado.provas.length) sugerir(); });
el.busca.addEventListener("keydown", (ev) => {
  if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
    ev.preventDefault();
    if (el.sugestoes.hidden) { sugerir(); return; }
    if (opcoes.length) destacar((ativa + (ev.key === "ArrowDown" ? 1 : -1) + opcoes.length) % opcoes.length);
  } else if (ev.key === "Enter") {
    ev.preventDefault();
    clearTimeout(esperaBusca);
    const escolhida = ativa; // a lista pode estar atrasada em relação ao que foi digitado
    const antes = opcoes[escolhida]?.titulo;
    if (el.busca.value.trim() || !el.sugestoes.hidden) sugerir();
    const i = antes ? Math.max(0, opcoes.findIndex((o) => o.titulo === antes)) : 0;
    if (el.busca.value.trim() && opcoes[i]) { opcoes[i].agir(); el.busca.blur(); }
  } else if (ev.key === "Escape") { ev.preventDefault(); if (el.sugestoes.hidden) el.busca.value = ""; else fecharSugestoes(); }
  else if (ev.key === "Backspace" && !el.busca.value && estado.lugar) { tirarLugar(); mudou(); sugerir(); }
});
el.sugestoes.addEventListener("pointerdown", (ev) => { if (ev.pointerType === "mouse") ev.preventDefault(); }); // não tira o cursor do campo
document.addEventListener("pointerdown", (ev) => { if (!ev.target.closest(".caixa-busca")) fecharSugestoes(); });
el.busca.addEventListener("blur", (ev) => { if (ev.relatedTarget && !ev.relatedTarget.closest(".caixa-busca")) fecharSugestoes(); });

function pertoDeMim() {
  if (!navigator.geolocation) { el.msg.textContent = "Seu navegador não oferece localização. Digite sua cidade."; return; }
  el.msg.textContent = "Procurando sua localização…";
  const pedir = (tentativa) => navigator.geolocation.getCurrentPosition((pos) => {
    aplicar({ lugar: { tipo: "perto", lat: pos.coords.latitude, lon: pos.coords.longitude }, raio: estado.raio || 50, texto: "" });
  }, (erro) => {
    // o aparelho às vezes falha na primeira leitura; só desiste na segunda (ou se a pessoa não permitir)
    if (erro.code !== 1 && tentativa === 1) { setTimeout(() => pedir(2), 400); return; }
    el.msg.textContent = erro.code === 1 ? "Localização não permitida. Digite sua cidade no campo." : "Não consegui sua localização. Digite sua cidade no campo.";
    el.busca.focus();
  }, { enableHighAccuracy: false, timeout: 12000, maximumAge: 600000 });
  pedir(1);
}
el.perto.addEventListener("click", () => pertoDeMim());

// ---------- desenho dos filtros ----------
function mostrarLugar() {
  const l = estado.lugar;
  el.lugar.hidden = !l;
  if (l) {
    const b = criar("button");
    b.type = "button";
    b.setAttribute("aria-label", `Tirar ${nomeLugar()}`);
    b.appendChild(icone("fechar"));
    b.addEventListener("click", () => { tirarLugar(); mudou(); el.busca.focus(); });
    const nome = criar("button", "nome", nomeLugar());
    nome.type = "button";
    nome.setAttribute("aria-label", `Trocar ${nomeLugar()}`);
    nome.addEventListener("click", () => { el.busca.focus(); sugerir(); });
    el.lugar.replaceChildren(nome, b);
  }
  el.perto.hidden = !!l;
  el.busca.placeholder = l ? "Cidade ou prova" : "Cidade ou nome da prova";
  el.raioRotulo.hidden = !l || l.tipo === "uf" || l.lat == null;
  el.raio.value = String(estado.raio);
  el.raio.options[0].hidden = !!l && l.tipo === "perto";
  el.ordem.querySelector('[value="distancia"]').hidden = !l || l.lat == null;
  el.ordem.value = estado.ordem;
}
function mostrarNumeros() {
  const t = criarTeste({ faixas: true }), n = {};
  for (const p of estado.provas) if (t(p)) for (const f of p.faixas) n[f] = (n[f] || 0) + 1;
  const tt = criarTeste({ trail: true });
  n.trail = 0;
  for (const p of estado.provas) if (tiposDa(p).includes("trail") && tt(p)) n.trail++;
  el.numeros.querySelectorAll(".numero").forEach((b) => {
    const { faixa, tipo } = b.dataset, q = n[faixa || tipo] || 0;
    b.querySelector("small").textContent = inteiro.format(q);
    b.setAttribute("aria-pressed", String(faixa ? estado.faixas.has(faixa) : estado.tipos.has(tipo)));
    b.setAttribute("aria-label", `${b.querySelector("strong").textContent}, ${nProvas(q)}`);
    b.classList.toggle("vaga", !q);
  });
  el.numeros.classList.toggle("filtrando", estado.faixas.size > 0 || estado.tipos.has("trail"));
}
function botaoData(rotulo, n, ligado, dados) {
  const b = criar("button", "data" + (n ? "" : " vaga"));
  b.type = "button";
  Object.assign(b.dataset, dados);
  b.setAttribute("aria-pressed", String(ligado));
  b.setAttribute("aria-label", `${rotulo}, ${nProvas(n)}`);
  b.append(criar("b", "", rotulo), criar("small", "", inteiro.format(n)));
  return b;
}
// no computador os meses ficam em uma linha, sem nenhum pela metade; "Meses" abre os outros
let mesesAbertos = false;
function arrumarMeses() {
  const b = $("mais-meses"), q = el.quando;
  q.classList.remove("todos");
  q.scrollTop = 0;
  const cabe = q.scrollHeight <= q.clientHeight + 2, sel = q.querySelector('[aria-pressed="true"]'), topo = q.firstElementChild;
  const escondido = sel && sel.offsetTop > topo.offsetTop + 4;
  const abrir = !cabe && (mesesAbertos || escondido);
  q.classList.toggle("todos", !!abrir);
  b.hidden = cabe;
  b.setAttribute("aria-expanded", String(!!abrir));
  for (const x of q.children) x.inert = !cabe && !abrir && x.offsetTop > topo.offsetTop + 4; // mês escondido não recebe o Tab
}
$("mais-meses").addEventListener("click", () => { mesesAbertos = $("mais-meses").getAttribute("aria-expanded") !== "true"; arrumarMeses(); });
addEventListener("resize", () => arrumarMeses());
function mostrarQuando() {
  const t = criarTeste({ quando: true }), porDia = {}, porMes = {};
  for (const p of estado.provas) if (t(p)) { porDia[p.data] = (porDia[p.data] || 0) + 1; const m = p.data.slice(0, 7); porMes[m] = (porMes[m] || 0) + 1; }
  const doFds = (s) => (porDia[s] || 0) + (porDia[somarDias(s, 1)] || 0);
  const filhos = [], rolado = el.quando.scrollLeft;
  const fav = estado.so.has("favoritas");
  const todos = new Set(estado.provas.filter((p) => (fav ? p._aba && estado.favoritas.has(p.id) : p._aba === estado.aba)).map((p) => p.data.slice(0, 7)));
  if (estado.aba !== "realizadas") {
    const [sab, dom] = fimDeSemana(), prox = somarDias(dom, 6);
    const nEste = sab === dom ? porDia[sab] || 0 : doFds(sab);
    filhos.push(botaoData("Este fim de semana", nEste, estado.quando === "fds", { quando: "fds" }),
      botaoData("Próximo", doFds(prox), estado.quando === prox, { quando: prox }), criar("span", "corte"));
  }
  const anoAtual = new Date().getFullYear();
  for (const ym of [...todos].sort()) {
    const [a, m] = ym.split("-").map(Number);
    const repete = [...todos].some((x) => x !== ym && x.slice(5) === ym.slice(5)); // dezembro deste ano e do outro
    const nome = MESES[m - 1].slice(0, 3) + (m === 1 || repete || filhos.length === 0 || a < anoAtual ? ` ${a}` : "");
    filhos.push(botaoData(nome, porMes[ym] || 0, estado.mes === ym && !estado.quando || (/^\d{4}/.test(estado.quando) && estado.mes === ym), { mes: ym }));
  }
  el.quando.replaceChildren(...filhos);
  el.quando.scrollLeft = rolado;
  arrumarMeses();

  // mês escolhido: os fins de semana dele
  const semanas = [];
  if (estado.mes) {
    const [a, m] = estado.mes.split("-").map(Number);
    let sab = isoLocal(new Date(a, m - 1, 1));
    while (partesData(sab).sem !== 6) sab = somarDias(sab, 1);
    if (partesData(sab).d === 7) sab = somarDias(sab, -7); // domingo dia 1º
    for (; sab.slice(0, 7) <= estado.mes; sab = somarDias(sab, 7)) {
      if (estado.aba !== "realizadas" && somarDias(sab, 1) < hojeISO()) continue;
      const n = doFds(sab), b = criar("button", "chip", `${partesData(sab).d} e ${partesData(somarDias(sab, 1)).d}`);
      b.type = "button";
      b.dataset.quando = sab;
      b.setAttribute("aria-pressed", String(estado.quando === sab));
      b.append(" ", criar("small", "", inteiro.format(n)));
      semanas.push(b);
    }
  }
  el.semanas.hidden = !semanas.length;
  el.semanas.replaceChildren(criar("span", "", "Fim de semana"), ...semanas);
}
// entre as que vêm e as que já foram, a data escolhida não serve: sai junto
const soltaData = (aba) => (aba === "realizadas") !== (estado.aba === "realizadas");
function mostrarEscolhas() {
  const itens = escolhas().slice(estado.lugar ? 1 : 0).filter(([t]) => t !== NOME_SO.favoritas); // o lugar já aparece no campo de busca, e as favoritas têm botão próprio
  el.ativos.hidden = !itens.length;
  el.ativos.replaceChildren(...itens.map(([texto, tirar]) => {
    const b = criar("button", "ativo");
    b.type = "button";
    b.setAttribute("aria-label", `Tirar: ${texto}`);
    b.append(criar("span", "", texto), icone("fechar"));
    b.addEventListener("click", () => { tirar(); mudou(); (el.ativos.querySelector("button") || el.lista).focus({ preventScroll: true }); });
    return b;
  }));
  if (itens.length + (estado.lugar ? 1 : 0) > 1) el.ativos.appendChild(botaoAcao("", "Limpar tudo", () => { limparTudo(); mudou(); el.lista.focus({ preventScroll: true }); }, "ativo limpa"));
  // situação, com quantas há em cada uma
  const t = criarTeste({ aba: true }), semData = criarTeste({ aba: true, quando: true }), n = { abertas: 0, encerradas: 0, realizadas: 0 };
  for (const p of estado.provas) if (p._aba && (soltaData(p._aba) ? semData : t)(p)) n[p._aba]++;
  el.situacoes.hidden = estado.so.has("favoritas");
  const nomes = { abertas: "Abertas", encerradas: "Encerradas", realizadas: "Já aconteceram" };
  el.situacoes.querySelectorAll("button").forEach((b) => {
    b.replaceChildren(nomes[b.dataset.aba], " ", criar("b", "", inteiro.format(n[b.dataset.aba])));
    b.setAttribute("aria-pressed", String(b.dataset.aba === estado.aba));
  });
  document.querySelectorAll(".chip[data-so], .chip[data-tipo], .chip[data-valor]").forEach((b) => {
    const { so, tipo, valor } = b.dataset;
    b.setAttribute("aria-pressed", String(so ? estado.so.has(so) : tipo ? estado.tipos.has(tipo) : estado.valor === valor));
  });
  // em "Mais filtros", quantas provas de cada tipo há na busca de agora
  const deTipo = criarTeste({ tipos: true }), nt = {};
  for (const p of estado.provas) if (deTipo(p)) for (const x of tiposDa(p)) nt[x] = (nt[x] || 0) + 1;
  el.tipo.querySelectorAll("[data-tipo]").forEach((b) => {
    const q = nt[b.dataset.tipo] || 0;
    b.querySelector("small").textContent = inteiro.format(q);
    b.disabled = !q && !estado.tipos.has(b.dataset.tipo);
  });
  for (const [id, v] of [["f-valor-de", estado.valorMin], ["f-valor-ate", estado.valor], ["f-km-de", estado.kmMin], ["f-km-ate", estado.kmMax]]) if ($(id) !== document.activeElement) $(id).value = v;
  const per = estado.quando[0] === "p" ? estado.quando.slice(1).split("_") : ["", ""];
  ["f-data-de", "f-data-ate"].forEach((id, i) => { const c = $(id); if (c !== document.activeElement) c.value = per[i]; c.min = estado.aba === "realizadas" ? "" : hojeISO(); c.max = estado.aba === "realizadas" ? hojeISO() : ""; });
  const extras = (estado.valor !== "" || estado.valorMin !== "" ? 1 : 0) + (estado.kmMin !== "" || estado.kmMax !== "" ? 1 : 0) + (per[0] || per[1] ? 1 : 0) + ["valor", "kit"].filter((x) => estado.so.has(x)).length + [...estado.tipos].filter((x) => x !== "trail").length;
  $("btn-filtros").querySelector("span").textContent = extras ? `Mais filtros (${extras})` : "Mais filtros";
  $("btn-filtros").setAttribute("aria-pressed", String(extras > 0));
  $("btn-vista").setAttribute("aria-pressed", String(estado.vista === "fotos"));
  $("favoritas").setAttribute("aria-pressed", String(estado.so.has("favoritas")));
  contarFavoritas();
}
function contarFavoritas() {
  const n = estado.provas.filter((p) => estado.favoritas.has(p.id) && p._aba).length + sumidas().length;
  $("n-favoritas").textContent = n ? String(n) : "";
  return n;
}
function criarTipos() {
  const n = {};
  for (const p of estado.provas) if (p._aba === "abertas") for (const t of tiposDa(p)) n[t] = (n[t] || 0) + 1;
  el.tipo.replaceChildren(...TIPOS.filter(([id]) => n[id]).map(([id, rot]) => {
    const b = criar("button", "chip", rot);
    b.type = "button";
    b.dataset.tipo = id;
    b.append(" ", criar("small", "", inteiro.format(n[id])));
    return b;
  }));
}

// ---------- lista ----------
const abreDepois = (p) => p.inscricoes_de && p.inscricoes_de > hojeISO();
function textoPrazo(p) {
  if (abreDepois(p)) { const [, m, d] = p.inscricoes_de.split("-"); return `Inscrições abrem em ${d}/${m}`; }
  const [, m, d] = p.inscricoes_ate.split("-").map(Number);
  return diasAte(p.inscricoes_ate) === 0 ? "Inscrições só até hoje" : `Inscrições até ${p2(d)}/${p2(m)}`;
}
function estrelaDe(p) {
  const b = criar("button", "estrela");
  b.type = "button";
  b.dataset.estrela = p.id;
  b.appendChild(icone("estrela"));
  b.setAttribute("aria-label", `Favorita: ${p.nome}`);
  b.setAttribute("aria-pressed", String(estado.favoritas.has(p.id)));
  b.addEventListener("click", () => {
    favoritar(p, !estado.favoritas.has(p.id));
    if (estado.favoritas.has(p.id) && !matchMedia("(prefers-reduced-motion: reduce)").matches)
      b.firstElementChild.animate({ scale: [.7, 1.18, 1] }, { duration: 260, easing: "cubic-bezier(.23, 1, .32, 1)" });
    if (estado.so.has("favoritas")) desenhar();
  });
  return b;
}
const kmTexto = (k) => String(Math.round(k * 10) / 10).replace(".", ",");
// a placa mostra a distância de verdade: prova de 8 km fica na coluna dos 10K, mas escrita "8K"
const CENTRO = { "5K": 5, "10K": 10, "21K": 21, "42K": 42 };
function placa(p, f) {
  const km = (p.km || []).filter((k) => Busca.faixaDe(k) === f).sort((a, b) => Math.abs(a - CENTRO[f]) - Math.abs(b - CENTRO[f]))[0];
  return criar("span", "placa p" + CENTRO[f], km ? `${Math.floor(km + 0.25)}K` : f);
}
function casas(p) { // 5, 10, 21 e 42 sempre na mesma coluna
  const c = criar("div", "casas"), boas = p.faixas.filter((f) => CENTRO[f]);
  if (!boas.length) {
    const km = (p.km || []).slice(0, 3).map(kmTexto);
    c.appendChild(criar("span", "outra", km.length ? km.join(" / ") + " km" : ""));
    return c;
  }
  for (const f of ["5K", "10K", "21K", "42K"]) c.appendChild(boas.includes(f) ? placa(p, f) : criar("i"));
  return c;
}
function etiquetas(p) {
  const et = criar("div", "etiquetas"), sit = situacao(p), d = distanciasDe(p);
  if (sit) et.appendChild(comIcone("span", "aviso " + sit, ...AVISO[sit]));
  if (d) et.appendChild(d);
  for (const t of tiposDa(p)) et.appendChild(criar("span", "tipo", rotuloTipo[t]));
  return et.childElementCount ? et : null;
}
// na lista: medalha, kit ou cartaz; sem foto, fica vazio (sem caixa cinza)
function miniatura(p, pular = 0) {
  const foto = fotosDa(p)[pular];
  if (!foto) return (Modelo.semFoto && Modelo.semFoto(p)) || criar("div", "foto-prova nada");
  const [tipo, url] = foto, caixa = criar("div", "foto-prova de-" + tipo);
  const img = novaImagem(url, `${TIPO_FOTO[tipo]} – ${p.nome}`);
  aoFalhar(img, p, tipo, () => caixa.replaceWith(miniatura(p, pular + 1)));
  caixa.appendChild(enquadrar(img, p, tipo));
  return caixa;
}
function tituloCom(p, km) {
  const h = criar("h4"), a = criar("a", "abrir", p.nome);
  if (estado.vista === "fotos" || estado.ordem !== "data") { h.setAttribute("role", "heading"); h.setAttribute("aria-level", "3"); } // sem o título do mês em cima
  a.href = "?prova=" + encodeURIComponent(p.id);
  a.addEventListener("click", (ev) => abrirPeloLink(ev, p, km));
  h.appendChild(a);
  return h;
}
function linhaOnde(p, km, comData) {
  const o = criar("p", "onde"), { d, m, sem } = partesData(p.data);
  if (comData) o.append(criar("b", "", `${SEMANA[sem].slice(0, 3)}, ${d} ${MESES[m - 1].slice(0, 3)}`), " · ");
  o.append(`${p.cidade} – ${p.uf}`);
  if (km !== null && Math.round(km) > 0) o.append(` · ${Math.round(km)} km`);
  const tipos = tiposDa(p).slice(0, 2).map((t) => rotuloTipo[t]);
  if (tipos.length) o.append(` · ${tipos.join(", ")}`);
  return o;
}
function linhaProva({ p, km }, comData) {
  if (Modelo.linha) return Modelo.linha({ p, km }, comData);
  const sit = situacao(p), li = criar("li", "prova" + (sit ? " fechada" : ""));
  li.dataset.prova = p.id;
  const texto = criar("div", "texto");
  texto.append(tituloCom(p, km), linhaOnde(p, km, comData));
  if (sit) texto.appendChild(comIcone("p", "aviso " + sit, ...AVISO[sit]));
  else if (abreDepois(p) || (p.inscricoes_ate && diasAte(p.inscricoes_ate) <= 10)) texto.appendChild(criar("p", "prazo", textoPrazo(p)));
  const valor = criar("p", "valor");
  if (p.preco_min != null) {
    if (p.preco_max != null && p.preco_max !== p.preco_min) valor.append(criar("small", "", "a partir de"));
    valor.append(p.preco_min === 0 ? "Grátis" : reais.format(p.preco_min).replace(/,00$/, ""));
  } else if (gratuita(p)) valor.textContent = "Grátis";
  li.append(texto, casas(p), valor, miniatura(p), estrelaDe(p));
  return li;
}
function cartaoFoto({ p, km }) {
  const li = criar("li");
  li.dataset.prova = p.id;
  li.append(miniatura(p), tituloCom(p, km), linhaOnde(p, km, true));
  const s = situacao(p);
  if (s) li.appendChild(comIcone("p", "aviso " + s, ...AVISO[s]));
  li.append(casas(p), linhaValor(p), estrelaDe(p));
  return li;
}
let porMes = new Map();
function desenharPorDia(itens) {
  const blocos = [];
  let mes = "", dia = "", ul = null;
  for (const x of itens) {
    const ym = x.p.data.slice(0, 7);
    if (ym !== mes) {
      const [a, m] = ym.split("-").map(Number), h = criar("h3", "mes-nome", MESES[m - 1][0].toUpperCase() + MESES[m - 1].slice(1) + " ");
      h.appendChild(criar("span", "", String(a)));
      if (porMes.get(ym)) h.appendChild(criar("small", "", nProvas(porMes.get(ym))));
      blocos.push(h);
      mes = ym;
    }
    if (x.p.data !== dia) {
      dia = x.p.data;
      const { d, sem } = partesData(dia), s = criar("section", "dia"), topo = criar("header", "dia-topo"), num = criar("time", "", String(d));
      num.dateTime = dia;
      topo.append(num, criar("span", "", SEMANA[sem]));
      ul = criar("ul");
      s.append(topo, ul);
      blocos.push(s);
    }
    ul.appendChild(linhaProva(x, false));
  }
  return blocos;
}
// favoritas: a próxima com contagem regressiva, depois inscritas, as que quer correr e o histórico
function desenharFavoritas(itens, idas) {
  const hoje = hojeISO(), blocos = [], vem = itens.filter((x) => x.p.data >= hoje && !passou(x.p));
  const certas = vem.filter((x) => !x.p.cancelada && !x.p.data_incerta), prox = certas.find((x) => inscrito(x.p)) || certas[0];
  if (prox) {
    const { p, km } = prox, n = diasAte(p.data), { d, m } = partesData(p.data), a = criar("a", "falta"), num = criar("span", "falta-dias"), t = criar("span", "falta-prova");
    a.href = "?prova=" + encodeURIComponent(p.id);
    a.addEventListener("click", (ev) => abrirPeloLink(ev, p, km));
    if (n > 1) num.append(criar("b", "", inteiro.format(n)), criar("small", "", "dias")); else num.append(criar("b", "dia", n ? "Amanhã" : "Hoje"));
    t.append(criar("small", "", inscrito(p) ? "Sua próxima prova" : "Próxima favorita"), criar("strong", "", p.nome), criar("small", "", `${d} de ${MESES[m - 1]} · ${p.cidade} – ${p.uf}`));
    a.append(num, t);
    blocos.push(a);
  }
  if (vem.length > 1) blocos.push(botaoAcao("comparar", "Comparar provas", abrirComparar, "acao comparar-abre"));
  const grupo = (titulo, lista, antigas = []) => {
    if (!lista.length && !antigas.length) return;
    const s = criar("section", "grupo-fav"), h = criar("h3", "mes-nome", titulo), ul = criar("ul");
    h.append(criar("small", "", nProvas(lista.length + antigas.length)));
    ul.append(...lista.map((x) => linhaProva(x, true)), ...antigas.map((g) => {
      const li = criar("li", "guardada"), t = criar("div"), { a, m, d } = partesData(g.data);
      t.append(criar("b", "", g.nome), criar("small", "", `${d} de ${MESES[m - 1]} de ${a} · ${g.cidade} – ${g.uf}`));
      li.append(t, estrelaDe(g));
      return li;
    }));
    s.append(h, ul);
    blocos.push(s);
  };
  const foram = itens.filter((x) => !vem.includes(x)).reverse();
  grupo("Inscrito", vem.filter((x) => inscrito(x.p)), idas.filter((g) => g.data >= hoje));
  grupo("Quero correr", vem.filter((x) => !inscrito(x.p)));
  grupo("Já corri", foram.filter((x) => inscrito(x.p)), idas.filter((g) => g.data < hoje));
  grupo("Já aconteceram", foram.filter((x) => !inscrito(x.p)));
  return blocos;
}
// ---------- comparar favoritas lado a lado ----------
let comparando = [];
function abrirComparar() {
  const hoje = hojeISO(), lista = estado.provas.filter((p) => estado.favoritas.has(p.id) && p._aba && p.data > hoje).sort((a, b) => (a.data < b.data ? -1 : 1));
  comparando = comparando.filter((id) => lista.some((p) => p.id === id));
  for (const p of lista) if (comparando.length < (telaLarga.matches ? 3 : 2) && !comparando.includes(p.id)) comparando.push(p.id);
  desenharComparar(lista);
  abrirJanela($("comparar"));
}
function desenharComparar(lista) {
  const max = telaLarga.matches ? 4 : innerWidth < 360 ? 2 : 3, caixa = $("comparar-escolha");
  caixa.hidden = lista.length <= 2;
  caixa.replaceChildren(...lista.map((p) => {
    const sim = comparando.includes(p.id), b = criar("button", "chip", p.nome);
    b.type = "button";
    b.dataset.comparar = p.id;
    b.setAttribute("aria-pressed", String(sim));
    b.disabled = !sim && comparando.length >= max;
    b.addEventListener("click", () => {
      comparando = sim ? comparando.filter((id) => id !== p.id) : [...comparando, p.id];
      desenharComparar(lista);
      caixa.querySelector(`[data-comparar="${CSS.escape(p.id)}"]`).focus({ preventScroll: true });
    });
    return b;
  }));
  const ps = lista.filter((p) => comparando.includes(p.id)), tab = $("comparar-tabela");
  tab.style.setProperty("--colunas", ps.length || 1);
  const linha = (titulo, celula) => {
    const tr = criar("tr"), th = criar("th", "", titulo);
    tr.setAttribute("role", "row");
    th.scope = "row";
    th.setAttribute("role", "rowheader");
    tr.append(th, ...ps.map((p) => { const td = criar("td"); td.setAttribute("role", "cell"); td.append(...[celula(p)].flat().filter(Boolean)); return td; }));
    return tr;
  };
  const nada = () => criar("span", "sem", "Não informado");
  const valores = ps.map(precoBase).filter((v) => v != null), menor = valores.length > 1 && new Set(valores).size > 1 ? Math.min(...valores) : null;
  tab.replaceChildren(...(ps.length ? [
    linha("Prova", (p) => {
      const a = criar("a", "", p.nome);
      a.href = "?prova=" + encodeURIComponent(p.id);
      a.addEventListener("click", (ev) => { if (!(ev.metaKey || ev.ctrlKey || ev.shiftKey)) $("comparar").close(); abrirPeloLink(ev, p, kmAte(p)); });
      return [miniatura(p), a];
    }),
    linha("Quando", (p) => { const { d, m, sem } = partesData(p.data); return [`${d} de ${MESES[m - 1]}`, criar("small", "", `${SEMANA[sem]}, ${textoFalta(p.data)}`)]; }),
    linha("Onde", (p) => { const km = kmAte(p); return [`${p.cidade} – ${p.uf}`, km >= 1 && criar("small", "", `a ${Math.round(km)} km`)]; }),
    linha("Distâncias", (p) => ((p.km || []).length ? [...p.km].sort((a, b) => a - b).map(kmTexto).join(" · ") + " km" : p.distancias || nada())),
    linha("Valor", (p) => { const v = textoPreco(p); return v ? [v, menor !== null && precoBase(p) === menor && criar("small", "melhor", "Menor valor")] : nada(); }),
    linha("Vem no kit", (p) => { const k = itensDoKit(p); if (!k.length) return nada(); const ul = criar("ul"); ul.append(...k.map((x) => criar("li", "", KIT_TEXTOS[x][1]))); return ul; }),
    linha("Inscrições", (p) => { const s = situacao(p); return s ? AVISO[s][1].replace("Inscrições e", "E") : abreDepois(p) || p.inscricoes_ate ? textoPrazo(p).replace(/^Inscrições ./, (x) => x.slice(-1).toUpperCase()) : "Abertas"; }),
  ] : [criar("caption", "nota", "Escolha as provas acima.")]));
}
// nada encontrado: conta o que apareceria afrouxando cada escolha e mostra as mais perto
function semResultado() {
  const v = criar("div", "vazio");
  if (estado.so.has("favoritas") && contarFavoritas()) {
    v.append(criar("h3", "", "Nenhuma favorita com esse filtro"), botaoAcao("", "Ver todas as favoritas", () => { limparTudo(); estado.so.add("favoritas"); mudou(); }, "botao"));
    v.lastChild.style.marginTop = "18px";
    return v;
  }
  if (estado.so.has("favoritas")) {
    v.append(criar("h3", "", "Nenhuma favorita ainda"), criar("p", "", "Toque na estrela de uma prova para guardar aqui."),
      botaoAcao("", "Ver todas as provas", () => { verFavoritas(false); mudou(); }, "botao"));
    v.lastChild.style.marginTop = "18px";
    return v;
  }
  v.append(criar("h3", "", fechadasDaBusca().length ? "Nenhuma com inscrição aberta" : "Nenhuma prova com essa busca"));
  const saidas = criar("div", "saidas"), l = estado.lugar;
  const por = (texto, troca) => {
    const n = contarCom(troca);
    if (!n) return;
    const b = criar("button");
    b.type = "button";
    b.append(criar("span", "", texto), criar("small", "", nProvas(n)));
    b.addEventListener("click", () => aplicar(troca));
    saidas.appendChild(b);
  };
  if (l && l.lat != null) for (const r of [100, 200]) if (r > estado.raio && saidas.childElementCount < 1) por(`Até ${r} km de ${l.cidade || "você"}`, { raio: r });
  if (l && l.tipo === "area") por("Todo o Brasil", { lugar: null });
  if (l && l.tipo === "cidade") por(`${UF_NOMES[l.uf]} inteiro`, { lugar: { tipo: "uf", uf: l.uf } });
  if (estado.mes || estado.quando) por("Em qualquer data", { mes: "", quando: "" });
  if (estado.faixas.size) por("Qualquer distância", { faixas: new Set() });
  if (estado.tipos.size) por("Qualquer tipo de prova", { tipos: new Set() });
  if (estado.kmMin !== "" || estado.kmMax !== "") por("Sem limite de km", { kmMin: "", kmMax: "" });
  if (estado.valor !== "" || estado.valorMin !== "") por("Qualquer valor", { valor: "", valorMin: "" });
  if (estado.so.size) por("Sem exigir foto, valor ou kit", { so: new Set() });
  if (estado.texto) por(`Sem “${estado.texto}”`, { texto: "" });
  if (!saidas.childElementCount) por("Qualquer distância e data", { faixas: new Set(), tipos: new Set(), mes: "", quando: "" });
  if (!saidas.childElementCount && l && l.tipo === "cidade") por(`Todas em ${UF_NOMES[l.uf]}`, { lugar: { tipo: "uf", uf: l.uf }, faixas: new Set(), tipos: new Set(), mes: "", quando: "", texto: "", valor: "", valorMin: "", kmMin: "", kmMax: "", so: new Set() });
  if (saidas.childElementCount) v.append(criar("p", "", "Afrouxe um pouco:"), saidas);
  else v.append(botaoAcao("", "Limpar busca", () => { limparTudo(); mudou(); }, "botao"));
  if (l && l.lat != null) {
    const t = criarTeste({ lugar: true });
    const perto = estado.provas.filter(t).map((p) => ({ p, km: kmAte(p) })).filter((x) => x.km !== null).sort((a, b) => a.km - b.km).slice(0, 4);
    if (perto.length) {
      const ul = criar("ul");
      ul.append(...perto.map((x) => linhaProva(x, true)));
      v.append(criar("h4", "", "As mais próximas"), ul);
    }
  }
  return v;
}
// quem procura uma cidade ou uma prova também vê, no fim, as que já fecharam a inscrição
function fechadasDaBusca() {
  if (estado.aba !== "abertas" || estado.so.has("favoritas") || !escolhas().length) return [];
  const t = criarTeste({}, { aba: "encerradas" }), hoje = hojeISO();
  return estado.provas.filter((p) => !p._junto && p.data >= hoje && t(p)).sort((a, b) => (a.data < b.data ? -1 : 1));
}
function blocoFechadas(lista) {
  const s = criar("section", "fechadas"), ul = criar("ul");
  ul.append(...lista.slice(0, 5).map((p) => linhaProva({ p, km: kmAte(p) }, true)));
  s.append(criar("h3", "", "Já fecharam a inscrição"), ul);
  if (lista.length > 5) s.append(botaoAcao("", `Ver as ${lista.length}`, () => { estado.aba = "encerradas"; mudou(); }, "botao claro mais"));
  return s;
}
function desenhar() {
  prepararDia();
  gravarEndereco();
  mostrarLugar();
  mostrarNumeros();
  mostrarQuando();
  mostrarEscolhas();
  let r = filtrar();
  const fotos = estado.vista === "fotos";
  if (fotos) r = r.filter((x) => fotosDa(x.p).length);
  const idas = estado.so.has("favoritas") && !fotos && escolhas().length === 1 ? sumidas() : [];
  const total = nProvas(r.length) + (fotos ? " com foto" : ""), esgotadas = estado.aba === "abertas" ? r.filter((x) => x.p._junto).length : 0;
  el.contagem.textContent = estado.so.has("favoritas") ? (r.length + idas.length === 1 ? "1 favorita" : `${r.length + idas.length} favoritas`)
    : !esgotadas || r.length >= 60 ? total
      : `${total}${esgotadas < r.length ? `, ${esgotadas}` : ""} ${esgotadas === 1 ? "esgotada" : "esgotadas"}`;
  el.contagem.dataset.busca = el.contagem.textContent; // o mapa do celular troca o texto e depois devolve este
  $("ver-provas").textContent = r.length ? `Ver ${total}` : "Nenhuma prova";
  const mostrar = r.slice(0, estado.mostrando);
  porMes = new Map();
  for (const { p } of r) porMes.set(p.data.slice(0, 7), (porMes.get(p.data.slice(0, 7)) || 0) + 1);
  let blocos;
  if (!r.length && !idas.length) blocos = [semResultado()];
  else if (fotos) { const ul = criar("ul", "mural"); ul.append(...mostrar.map(cartaoFoto)); blocos = [ul]; }
  else if (estado.so.has("favoritas") && estado.ordem === "data") blocos = desenharFavoritas(mostrar, idas);
  else if (estado.ordem === "data") blocos = desenharPorDia(mostrar);
  else { const ul = criar("ul"); ul.style.paddingTop = "14px"; ul.append(...mostrar.map((x) => linhaProva(x, true))); blocos = [ul]; }
  const fechadas = fotos || r.length > mostrar.length ? [] : fechadasDaBusca();
  if (fechadas.length) { if (r.length) blocos.push(blocoFechadas(fechadas)); else blocos.unshift(blocoFechadas(fechadas)); }
  if (r.length > mostrar.length) blocos.push(botaoAcao("", `Mostrar mais ${Math.min(POR_PAGINA, r.length - mostrar.length)}`, () => {
    const antes = estado.mostrando;
    estado.mostrando += POR_PAGINA;
    desenhar();
    el.lista.querySelectorAll("a.abrir")[antes]?.focus({ preventScroll: true });
  }, "botao claro mais"));
  el.lista.replaceChildren(...blocos);
  if (Modelo.aoDesenhar) Modelo.aoDesenhar(r, mostrar.length);
  // no computador, a ficha ao lado nunca fica vazia
  if (telaLarga.matches) {
    if (Modelo.fichaSobDemanda) marcarEscolhida();
    else if (!r.length) { el.lado.hidden = true; el.corpo.classList.remove("com-prova"); }
    else if (el.lado.hidden || !r.some((x) => x.p.id === estado.escolhida)) abrirFicha(r[0].p, r[0].km, true);
    else marcarEscolhida();
  }
}
function mudou() {
  estado.mostrando = POR_PAGINA;
  desenhar();
  const cx = $("rolagem"), d = $("resto").getBoundingClientRect().top - cx.getBoundingClientRect().top;
  if (d < 0) cx.scrollTop += d; // busca nova começa do alto da lista
}
function irParaLista() { Modelo.modo("lista"); }

// ---------- eventos ----------
document.addEventListener("click", (ev) => {
  const b = ev.target.closest(".chip[data-so], .chip[data-tipo], .chip[data-valor], .chip[data-quando], .numero, .data, #situacoes button");
  if (!b) return;
  const alterna = (conj, v) => { if (conj.has(v)) conj.delete(v); else conj.add(v); };
  const { faixa, so, tipo, quando, mes, valor, aba } = b.dataset;
  if (aba) { if (soltaData(aba)) { estado.mes = ""; estado.quando = ""; } estado.aba = aba; }
  else {
    if (so === "favoritas") verFavoritas(!estado.so.has(so));
    else if (faixa) alterna(estado.faixas, faixa);
    else if (so) alterna(estado.so, so);
    else if (tipo) alterna(estado.tipos, tipo);
    else if (valor !== undefined) { estado.valor = estado.valor === valor && estado.valorMin === "" ? "" : valor; estado.valorMin = ""; }
    else if (mes) { const mesmo = estado.mes === mes && !estado.quando; estado.mes = mesmo ? "" : mes; estado.quando = ""; }
    else if (quando) { estado.quando = estado.quando === quando ? "" : quando; if (b.classList.contains("data")) estado.mes = ""; }
  }
  const foco = b.closest("#quando, #semanas") && (mes ? `[data-mes="${mes}"]` : `[data-quando="${quando}"]`);
  mudou();
  if (foco) (el.quando.querySelector(foco) || el.semanas.querySelector(foco))?.focus({ preventScroll: true });
});
el.raio.addEventListener("change", () => { estado.raio = Number(el.raio.value); mudou(); });
el.ordem.addEventListener("change", () => { estado.ordem = el.ordem.value; mudou(); });
$("btn-vista").addEventListener("click", () => { estado.vista = estado.vista === "fotos" ? "lista" : "fotos"; mudou(); });
$("btn-filtros").addEventListener("click", () => abrirJanela(el.folha));
// valor, distância e data por faixa: vale enquanto a pessoa digita
let esperaFaixa;
$("folha").addEventListener("input", (ev) => {
  const c = ev.target, campo = c.dataset.faixaDe;
  if (!campo) return;
  if (campo !== "data") { c.value = c.value.replace(/\D/g, "").slice(0, 4); estado[campo] = c.value === "" ? "" : String(Number(c.value)); }
  else {
    const v = [$("f-data-de"), $("f-data-ate")].map((x) => (/^20\d\d-/.test(x.value) ? x.value : ""));
    estado.quando = v[0] || v[1] ? `p${v[0]}_${v[1]}` : "";
    estado.mes = "";
  }
  clearTimeout(esperaFaixa);
  esperaFaixa = setTimeout(mudou, 250);
});
$("folha").addEventListener("focusout", (ev) => { // "de" maior que "até": troca os dois
  if (!ev.target.dataset.faixaDe || (ev.relatedTarget && ev.relatedTarget.closest(".faixa") === ev.target.closest(".faixa"))) return; // ainda está preenchendo a faixa
  for (const [a, b] of [["valorMin", "valor"], ["kmMin", "kmMax"]]) if (estado[a] !== "" && estado[b] !== "" && Number(estado[a]) > Number(estado[b])) [estado[a], estado[b]] = [estado[b], estado[a]];
  if (estado.quando[0] === "p") { const [a, b] = estado.quando.slice(1).split("_"); if (a && b && a > b) estado.quando = `p${b}_${a}`; }
  clearTimeout(esperaFaixa);
  mudou();
});
$("limpar-mais").addEventListener("click", () => { estado.valor = estado.valorMin = estado.kmMin = estado.kmMax = ""; if (estado.quando[0] === "p") estado.quando = ""; for (const s of ["medalha", "valor", "kit"]) estado.so.delete(s); estado.tipos.clear(); mudou(); });
$("favoritas").addEventListener("click", () => {
  verFavoritas(!estado.so.has("favoritas"));
  mudou();
  if (estado.so.has("favoritas")) irParaLista();
});
// ---------- início ----------
const lerJson = (u) => fetch(u).then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
const extras = Promise.all([lerJson("dados/vitrine.json").catch(() => null), lerJson("dados/cidades.json").catch(() => [])]);
function montarIndice(cidades) { // cidades do Brasil, mais as que só aparecem nas provas
  const n = new Map(), chave = (nome, uf) => Busca.norm(nome) + "|" + uf;
  for (const p of estado.provas) {
    const k = chave(p.cidade, p.uf), c = n.get(k) || { nome: p.cidade, uf: p.uf, lat: p.lat ?? null, lon: p.lon ?? null, n: 0 };
    c.n++;
    n.set(k, c);
  }
  const lista = [...n.values()].map((c) => [c.nome, c.uf, c.lat, c.lon, c.n]);
  for (const c of cidades) if (!n.has(chave(c[0], c[1]))) lista.push([c[0], c[1], c[2], c[3], 0]);
  estado.indice = Busca.indice(lista);
}
// a mesma prova cadastrada duas vezes (mesmo dia, cidade e página): fica a mais completa
const trocadas = new Map();
function semRepetidas(provas) {
  const vistas = new Map(), sobra = new Set();
  const cheia = (p) => (p.medalha_foto ? 8 : 0) + (p.preco_min != null ? 4 : 0) + Object.keys(p).length / 100;
  for (const p of provas) {
    const site = linkSeguro(p.site);
    if (!site || new URL(site).pathname.length < 8) continue;
    const k = [p.data, p.uf, p.cidade, site.replace(/[?&]utm_.*$/, ""), p.distancias].join("|"), outra = vistas.get(k);
    if (!outra) { vistas.set(k, p); continue; }
    const [fica, sai] = cheia(p) > cheia(outra) ? [p, outra] : [outra, p];
    vistas.set(k, fica);
    sobra.add(sai);
    trocadas.set(sai.id, fica.id);
    if (estado.favoritas.has(sai.id)) { estado.favoritas.delete(sai.id); estado.favoritas.add(fica.id); if (guardadas[sai.id]) guardadas[fica.id] = guardadas[sai.id]; salvarFavoritas(); }
  }
  return provas.filter((p) => !sobra.has(p));
}
acomodarFicha();
mostrarLugar();
lerJson("dados/corridas.json")
  .then((dados) => {
    estado.provas = semRepetidas(Array.isArray(dados.provas) ? dados.provas : []);
    const v = estado.vocabulario;
    for (const p of estado.provas) { // prepara uma vez o texto de busca e os tipos
      const nome = Busca.palavras(p.nome), resto = Busca.palavras(`${p.cidade} ${p.uf} ${UF_NOMES[p.uf] || ""} ${p.organizador || ""}`);
      p._nome = " " + nome.join(" ") + " " + Busca.palavras(p.cidade).join(" ");
      p._busca = " " + nome.join(" ") + " " + resto.join(" ");
      for (const w of [...nome, ...Busca.palavras(p.cidade)]) v.set(w, (v.get(w) || 0) + 1);
      tiposDa(p);
    }
    montarIndice([]);
    const dt = new Date(dados.coletado_em);
    if (!isNaN(dt)) {
      el.coleta.textContent = "Atualizado em " +
        dt.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) + ".";
    }
    const fonte = linkSeguro(dados.fonte && dados.fonte.url, true);
    if (fonte) $("fonte").href = fonte;
    const pedida = new URLSearchParams(location.search).get("prova");
    lerEndereco();
    prepararDia();
    reconhecerFavoritas();
    criarTipos();
    desenhar();
    if (pedida) {
      const p = estado.provas.find((x) => x.id === (trocadas.get(pedida) || pedida));
      if (p) abrirFicha(p, null);
      else el.msg.textContent = "Essa prova saiu do calendário.";
    }
    extras.then(([vit, cidades]) => {
      // fotos boas de medalha escolhidas pelo vitrine.py
      const porId = new Map(estado.provas.map((p) => [p.id, p])), mudaram = new Set();
      for (const m of (vit && vit.medalhas) || []) { const p = porId.get(m.id), u = linkSeguro(m.foto, true); if (!p || !u) continue; p._escolhida = true; if (!p.medalha_foto) { p.medalha_foto = u; mudaram.add(p.id); } }
      if (mudaram.size) {
        desenhar();
        const aberta = mudaram.has(estado.escolhida) && (telaLarga.matches || el.ficha.open) && porId.get(estado.escolhida);
        if (aberta) abrirFicha(aberta, kmAte(aberta), true);
      }
      if (Array.isArray(cidades)) montarIndice(cidades);
      const l = estado.lugar;
      if (l && l.tipo === "cidade" && l.lat == null) { // link para cidade sem prova: agora dá para medir a distância
        const c = estado.indice.lista.find((x) => x.uf === l.uf && x.nome === l.cidade);
        if (c) { l.lat = c.lat; l.lon = c.lon; desenhar(); }
      }
    });
  })
  .catch((e) => {
    console.error(e);
    el.contagem.textContent = "Não consegui carregar as provas";
    el.lista.replaceChildren(botaoAcao("", "Tentar de novo", () => location.reload(), "botao"));
  });
