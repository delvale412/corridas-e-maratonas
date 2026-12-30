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
  ["ultra", "Ultra", null],
];
const KIT_ICONES = {
  "Camiseta": "camiseta", "Medalha": "medalha", "Número de peito": "numero", "Chip": "relogio",
  "Sacola/mochila": "sacola", "Boné/viseira": "bone", "Squeeze/garrafa": "garrafa",
  "Hidratação": "gota", "Frutas/lanche": "fruta", "Seguro": "escudo",
};
const TEMPO_CODIGOS = [
  [0, "sol", "céu limpo"], [2, "sol", "poucas nuvens"], [3, "nuvem", "nublado"], [48, "nuvem", "neblina"],
  [57, "chuva", "garoa"], [67, "chuva", "chuva"], [77, "nuvem", "neve"], [82, "chuva", "pancadas de chuva"],
  [86, "nuvem", "neve"], [99, "chuva", "tempestade"],
];
const POR_PAGINA = 40;
// ID do mecanismo de busca do Google (Programmable Search Engine) que procura só no
// Instagram. É público (não é senha). Vazio = a busca de fotos fica escondida.
const GOOGLE_CX = "f2f287ea21d7c4f69";
const reais = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const inteiro = new Intl.NumberFormat("pt-BR");
const ordemAlfabetica = new Intl.Collator("pt-BR").compare; // criado uma vez só (rápido)

const $ = (id) => document.getElementById(id);
const el = {
  uf: $("f-uf"), cidade: $("f-cidade"), mes: $("f-mes"), busca: $("f-busca"), tipo: $("f-tipo"),
  valor: $("f-valor"), perto: $("btn-perto"), raio: $("f-raio"), raioRotulo: $("raio-rotulo"),
  ordem: $("f-ordem"), msg: $("perto-msg"), contagem: $("contagem"), lista: $("lista"),
  coleta: $("coleta"), tema: $("tema"), resumo: $("resumo"), painel: $("painel"), ativos: $("ativos"),
  nFiltros: $("n-filtros"), foto: $("foto"), folha: $("folha"), ficha: $("ficha"), topo: $("topo"),
};

const estado = {
  provas: [], faixas: new Set(), so: new Set(), tipos: new Set(), quando: "",
  vista: "lista", minhaPos: null, mostrando: POR_PAGINA, favoritas: new Set(),
};

const semAcento = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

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
function salvarFavoritas() { gravar("favoritas", JSON.stringify([...estado.favoritas])); }

// ---------- tema (o primeiro ajuste é feito no <head>, antes de desenhar) ----------
function aplicarTema(t) {
  document.documentElement.setAttribute("data-tema", t);
  const escuro = t === "escuro";
  el.tema.replaceChildren(icone(escuro ? "sol" : "lua"));
  el.tema.setAttribute("aria-label", escuro ? "Usar tema claro" : "Usar tema escuro");
  document.querySelector('meta[name="theme-color"]').content =
    getComputedStyle(document.documentElement).getPropertyValue("--parede").trim();
}
const escuroNoAparelho = matchMedia("(prefers-color-scheme: dark)");
aplicarTema(document.documentElement.getAttribute("data-tema") || "claro");
escuroNoAparelho.addEventListener("change", (e) => {
  if (!["claro", "escuro"].includes(ler("tema"))) aplicarTema(e.matches ? "escuro" : "claro");
});
el.tema.addEventListener("click", () => {
  const novo = document.documentElement.getAttribute("data-tema") === "escuro" ? "claro" : "escuro";
  aplicarTema(novo);
  gravar("tema", novo);
});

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
function opcao(valor, texto) {
  const o = document.createElement("option");
  o.value = valor;
  o.textContent = texto;
  return o;
}
function preencher(select, itens, primeiro) {
  const atual = select.value;
  select.replaceChildren(opcao("", primeiro));
  for (const [v, t] of itens) select.appendChild(opcao(v, t));
  if ([...select.options].some((o) => o.value === atual)) select.value = atual;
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
    return `${reais.format(p.preco_min)} a ${reais.format(p.preco_max)}`;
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
  p._tipos = t;
  return t;
}
const rotuloTipo = Object.fromEntries(TIPOS.map(([id, rot]) => [id, rot]));

// "42K", "21K"... ou os quilômetros da maior distância
function maiorDistancia(p) {
  const f = ["42K", "21K", "10K", "5K"].find((x) => p.faixas.includes(x));
  const k = Math.max(0, ...(p.km || []));
  if (f && k <= 42.5) return f;
  return k ? `${String(Math.round(k * 10) / 10).replace(".", ",")}K` : "";
}

// ---------- endereço da página guarda os filtros ----------
function lerEndereco() {
  const q = new URLSearchParams(location.search);
  const lista = (k) => (q.get(k) || "").split(",").filter(Boolean);
  return {
    uf: q.get("uf") || "", cidade: q.get("cidade") || "", mes: q.get("mes") || "",
    busca: q.get("q") || "", valor: q.get("valor") || "", quando: q.get("quando") || "",
    ordem: q.get("ordem") || "", vista: q.get("vista") || "",
    faixas: lista("dist"), so: lista("so"), tipos: lista("tipo"),
  };
}
function gravarEndereco() {
  if (el.ficha.open) return; // o endereço é o da prova aberta
  const q = new URLSearchParams();
  if (el.uf.value) q.set("uf", el.uf.value);
  if (el.cidade.value) q.set("cidade", el.cidade.value);
  if (el.mes.value) q.set("mes", el.mes.value);
  if (el.busca.value.trim()) q.set("q", el.busca.value.trim());
  if (el.valor.value) q.set("valor", el.valor.value);
  if (estado.quando) q.set("quando", estado.quando);
  if (estado.faixas.size) q.set("dist", [...estado.faixas].join(","));
  if (estado.tipos.size) q.set("tipo", [...estado.tipos].join(","));
  if (estado.so.size) q.set("so", [...estado.so].join(","));
  if (el.ordem.value === "preco") q.set("ordem", "preco");
  if (estado.vista === "galeria") q.set("vista", "galeria");
  const novo = location.pathname + (q.toString() ? "?" + q : "");
  if (novo !== location.pathname + location.search) history.replaceState(null, "", novo);
}
// o mesmo filtro pode ter botão em mais de um lugar (lateral e filtros rápidos)
function marcarChips() {
  const ligado = {
    faixa: (v) => estado.faixas.has(v), so: (v) => estado.so.has(v),
    tipo: (v) => estado.tipos.has(v), quando: (v) => estado.quando === v,
  };
  for (const [attr, teste] of Object.entries(ligado)) {
    document.querySelectorAll(`.chip[data-${attr}]`).forEach((b) =>
      b.setAttribute("aria-pressed", String(teste(b.dataset[attr]))));
  }
}
// etiquetas dos filtros ligados, cada uma com o seu X
function mostrarAtivos() {
  const itens = [];
  const add = (texto, tirar) => itens.push([texto, tirar]);
  if (el.uf.value) add(UF_NOMES[el.uf.value] || el.uf.value, () => { el.uf.value = ""; el.cidade.value = ""; atualizarOpcoes(); });
  if (el.cidade.value) add(el.cidade.value, () => { el.cidade.value = ""; });
  if (el.mes.value) add(el.mes.selectedOptions[0].textContent, () => { el.mes.value = ""; });
  if (el.valor.value) add(el.valor.value === "0" ? "Gratuitas" : `Até R$ ${el.valor.value}`, () => { el.valor.value = ""; });
  const rotulo = (attr, v) => document.querySelector(`#painel .chip[data-${attr}="${CSS.escape(v)}"]`)?.dataset.rotulo ||
    document.querySelector(`#painel .chip[data-${attr}="${CSS.escape(v)}"]`)?.textContent || v;
  for (const f of estado.faixas) add(rotulo("faixa", f), () => estado.faixas.delete(f));
  if (estado.quando) add(rotulo("quando", estado.quando), () => { estado.quando = ""; });
  for (const s of estado.so) add(rotulo("so", s), () => estado.so.delete(s));
  for (const t of estado.tipos) add(rotulo("tipo", t), () => estado.tipos.delete(t));
  if (estado.minhaPos) add("Perto de mim", () => desligarPerto(""));
  el.nFiltros.hidden = !itens.length;
  el.nFiltros.textContent = String(itens.length);
  el.ativos.hidden = !itens.length;
  el.ativos.replaceChildren(...itens.map(([texto, tirar]) => {
    const b = criar("button", "ativo");
    b.type = "button";
    b.setAttribute("aria-label", `Tirar filtro: ${texto}`);
    b.append(criar("span", "", texto), icone("fechar"));
    b.addEventListener("click", () => { 
      tirar();
      marcarChips();
      mudou();
      (el.ativos.querySelector("button") || el.lista).focus({ preventScroll: true });
    });
    return b;
  }));
  if (itens.length > 1) {
    const b = criar("button", "ativo limpa", "Limpar tudo");
    b.type = "button";
    b.addEventListener("click", limparFiltros);
    el.ativos.appendChild(b);
  }
}

// ---------- filtros ----------
let cacheFuturas = { dia: "", lista: [] };
function futuras() {
  const hoje = hojeISO();
  if (cacheFuturas.dia !== hoje) {
    // tudo fica na lista, com aviso: inscrição encerrada, cancelada e já realizada
    // (as realizadas, só dos últimos 60 dias)
    const corte = somarDias(hoje, -60);
    cacheFuturas = { dia: hoje, lista: estado.provas.filter((p) => p.data >= corte) };
  }
  return cacheFuturas.lista;
}
function atualizarOpcoes() {
  const base = futuras();
  const ufs = [...new Set(base.map((p) => p.uf))].sort();
  preencher(el.uf, ufs.map((u) => [u, `${u} – ${UF_NOMES[u] || u}`]), "Todos");
  const daUf = base.filter((p) => !el.uf.value || p.uf === el.uf.value);
  const cidades = [...new Set(daUf.map((p) => p.cidade))]
    .sort(ordemAlfabetica);
  preencher(el.cidade, cidades.map((c) => [c, c]), "Todas");
  const meses = [...new Set(base.map((p) => p.data.slice(0, 7)))].sort();
  preencher(el.mes, meses.map((ym) => {
    const [a, m] = ym.split("-").map(Number);
    return [ym, `${MESES[m - 1]} de ${a}`];
  }), "Todos");
}
function criarChipsTipo() {
  const contagem = {};
  for (const p of futuras()) for (const t of tiposDa(p)) contagem[t] = (contagem[t] || 0) + 1;
  el.tipo.replaceChildren(...TIPOS.filter(([id]) => contagem[id]).map(([id, rot]) => {
    const b = criar("button", "chip", rot);
    b.type = "button";
    b.dataset.tipo = id;
    b.dataset.rotulo = rot;
    b.setAttribute("aria-pressed", "false");
    b.append(" ", criar("small", "", inteiro.format(contagem[id])));
    return b;
  }));
}
function filtrar() {
  const uf = el.uf.value, cidade = el.cidade.value, mes = el.mes.value;
  const termo = semAcento(el.busca.value.trim());
  const perto = estado.minhaPos;
  const raio = Number(el.raio.value);
  const valorMax = el.valor.value === "" ? null : Number(el.valor.value);
  let ate = null, desde = null;
  if (estado.quando === "fds") [desde, ate] = fimDeSemana();
  else if (estado.quando === "7") ate = somarDias(hojeISO(), 7);
  else if (estado.quando === "30") ate = somarDias(hojeISO(), 30);
  let r = futuras().filter((p) => {
    if (uf && p.uf !== uf) return false;
    if (cidade && p.cidade !== cidade) return false;
    if (mes && p.data.slice(0, 7) !== mes) return false;
    if (desde && p.data < desde) return false;
    if (ate && p.data > ate) return false;
    if (estado.faixas.size && !p.faixas.some((f) => estado.faixas.has(f))) return false;
    if (estado.tipos.size && !tiposDa(p).some((t) => estado.tipos.has(t))) return false;
    if (termo && !p._busca.includes(termo)) return false;
    if (estado.so.has("medalha") && !p.medalha_foto) return false;
    if (estado.vista === "galeria" && !fotosDa(p).length) return false;
    if (estado.so.has("valor") && p.preco_min == null && !gratuita(p)) return false;
    if (estado.so.has("kit") && !(p.kit && p.kit.length)) return false;
    if (estado.so.has("abertas") && encerrada(p)) return false;
    if (estado.so.has("favoritas") && !estado.favoritas.has(p.id)) return false;
    if (valorMax !== null) {
      const v = precoBase(p);
      if (v == null || v > valorMax) return false;
    }
    return true;
  });
  r = r.map((p) => ({
    p, fechada: encerrada(p),
    km: perto && p.lat != null ? distanciaKm(perto.lat, perto.lon, p.lat, p.lon) : null,
  }));
  if (perto) r = r.filter((x) => x.km !== null && x.km <= raio);
  // próximas primeiro (da mais perto para a mais longe); as já realizadas no fim (mais recente primeiro)
  const hoje = hojeISO();
  const porData = (a, b) => {
    const pa = passou(a.p, hoje), pb = passou(b.p, hoje);
    if (pa !== pb) return pa ? 1 : -1;
    // no mesmo dia, as que ainda têm inscrição aberta primeiro
    const c = a.p.data < b.p.data ? -1 : a.p.data > b.p.data ? 1 : a.fechada - b.fechada || ordemAlfabetica(a.p.nome, b.p.nome);
    return pa ? -c : c;
  };
  if (perto && el.ordem.value === "distancia") {
    r.sort((a, b) => passou(a.p, hoje) - passou(b.p, hoje) || a.km - b.km || porData(a, b));
  } else if (el.ordem.value === "preco") {
    const v = (x) => { const b = precoBase(x.p); return b == null ? Infinity : b; };
    r.sort((a, b) => passou(a.p, hoje) - passou(b.p, hoje) || v(a) - v(b) || porData(a, b));
  } else {
    r.sort(porData);
  }
  return r;
}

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
    setTimeout(() => { rotulo.textContent = "Compartilhar"; }, 1800);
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
  posicionar(img, r);
  img.src = foto;
  img.alt = `${TIPO_FOTO[tipo]} – ${p.nome}`;
  $("foto-titulo").textContent = `${TIPO_FOTO[tipo]} · ${p.nome}`;
  $("foto-nota").textContent = tipo === "medalha" && p.medalha_origem === "busca"
    ? `Foto encontrada na internet${p.medalha_fonte ? " (" + p.medalha_fonte + ")" : ""}; pode ser de outra edição.`
    : tipo === "medalha" && p.medalha_origem === "manual" ? "" : "Foto: site do organizador";
  abrirJanela(el.foto);
}

// Quadro oficial de busca do Google (só Instagram), carregado só quando alguém pede
let googlePronto = null;
function carregarGoogle() {
  if (!googlePronto) {
    googlePronto = new Promise((ok, erro) => {
      window.__gcse = { parsetags: "explicit", callback: ok };
      const sc = document.createElement("script");
      sc.src = `https://cse.google.com/cse.js?cx=${encodeURIComponent(GOOGLE_CX)}`;
      sc.async = true;
      sc.onerror = () => { googlePronto = null; erro(new Error("sem conexão com o Google")); };
      document.head.appendChild(sc);
    });
  }
  return googlePronto;
}
// "medalha" obrigatória + nome sem o número da edição + ano; nome genérico ganha a cidade
const NOME_GENERICO = /^(corridas?|maratona|meia|circuito|night|run|running|etapa|edicao|caminhada|rustica|pedestre|noturna|trail|kids|desafio|prova|treinao|natal|d[aeo]s?|em|n[ao]|\d.*)$/;
function termoMedalha(p) {
  const nome = p.nome.replace(/\d+\s*[ªºa°]?\s*(edi[çc][ãa]o|etapa)/gi, " ").replace(/^\s*\d+\s*[ªº°]\s*/, "")
    .replace(/["\-–—]/g, " ").replace(/\b20\d\d\b/g, " ").replace(/\s+/g, " ").trim();
  const proprias = semAcento(nome).split(" ").filter((w) => w.length > 1 && !NOME_GENERICO.test(w));
  return `"medalha" ${nome} ${p.data.slice(0, 4)}${proprias.length < 2 ? " " + p.cidade : ""}`;
}
let contadorBusca = 0;
function buscaFotos(p) {
  const caixa = criar("div", "busca-fotos");
  // o Instagram não deixa ver a foto grande fora do site dele: no lugar da imagem
  // quebrada aparece um convite para abrir a publicação (o link é do próprio quadro)
  for (const ev of ["error", "load"]) caixa.addEventListener(ev, (e) => {
    if (e.target.classList?.contains("gs-imagePreview")) e.target.parentElement.classList.toggle("sem-previa", ev === "error");
  }, true);
  const buscar = async () => {
    b.disabled = true;
    b.querySelector("span").textContent = "Carregando…";
    try {
      await carregarGoogle();
      const id = "gbusca-" + (++contadorBusca);
      const alvo = criar("div", "busca-fotos-resultado");
      alvo.id = id;
      caixa.replaceChildren(alvo, criar("p", "nota", "Pode ser de outra edição."));
      window.google.search.cse.element.render({
        div: id, tag: "searchresults-only", gname: id,
        attributes: { enableImageSearch: true, defaultToImageSearch: true, disableWebSearch: true,
          imageSearchLayout: "popup", linkTarget: "_blank", safeSearch: "active" },
      });
      window.google.search.cse.element.getElement(id).execute(termoMedalha(p));
    } catch (e) {
      b.disabled = false;
      b.querySelector("span").textContent = "Tentar de novo";
    }
  };
  const b = botaoAcao("busca", "Ver fotos da medalha", buscar);
  caixa.appendChild(b);
  // sem foto oficial da medalha, a busca já abre sozinha junto com a prova
  if (!p.medalha_foto && !p.foto_no_site) setTimeout(buscar, 0);
  return caixa;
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
function faixaFotos(p) {
  const faixa = criar("div", "faixa-fotos");
  const lista = fotosDa(p);
  for (const [t, url] of lista) {
    const b = criar("button", "quadro");
    b.type = "button";
    b.setAttribute("aria-label", `Ampliar: ${TIPO_FOTO[t]}`);
    const im = novaImagem(url, `${TIPO_FOTO[t]} – ${p.nome}`);
    im.loading = "eager";
    aoFalhar(im, p, t, () => { b.remove(); if (!faixa.childElementCount) faixa.remove(); });
    b.append(enquadrar(im, p, t), criar("span", "quadro-nome", TIPO_FOTO[t]));
    b.addEventListener("click", () => abrirFoto(p, t, im.src));
    faixa.appendChild(b);
  }
  return lista.length ? faixa : null;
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
  linha("local", "Local", enderecoLimpo(p) || p.largada || `${p.cidade}, ${UF_NOMES[p.uf] || p.uf}`,
    [p.endereco || p.largada ? `${p.cidade} – ${p.uf}` : "", km != null ? `a ${Math.round(km)} km de você` : ""].filter(Boolean).join(" · "));
  if (p.horario) linha("relogio", "Largada", p.horario);
  if (p.distancias) linha("numero", "Distâncias", p.distancias);
  if (p.organizador) linha("gente", "Organização", p.organizador);
  return dl;
}
function abrirFicha(p, km) {
  const sit = situacao(p);
  $("ficha-data").textContent = `${dataLonga(p.data)} · ${textoFalta(p.data)}`;
  const corpo = $("ficha-corpo");
  const fotos = faixaFotos(p);
  const cabeca = criar("div", "ficha-cabeca");
  const titulo = criar("h2", "", p.nome);
  titulo.id = "ficha-titulo";
  cabeca.append(titulo, estrelaDe(p));
  const partes = [fotos, cabeca, etiquetas(p, true), fatos(p, km)];

  // medalha: publicação do Instagram, fotos no site da prova ou busca
  const post = linkSeguro(p.medalha_instagram, true);
  const site = linkSeguro(p.site);
  if (post && /^https:\/\/www\.instagram\.com\/(p|reel)\/[\w-]+\/$/.test(post)) {
    const quadro = document.createElement("iframe"); // quadro oficial, público, sem login
    quadro.className = "instagram-post";
    quadro.title = `Medalha no Instagram – ${p.nome}`;
    quadro.loading = "lazy";
    quadro.src = post + "embed/";
    partes.push(secao("Medalha no Instagram", quadro));
  } else {
    const filhos = [];
    if (p.foto_no_site && site && !p.medalha_foto) filhos.push(linkExterno(site, "acao", "Fotos no site da prova"));
    if (GOOGLE_CX) filhos.push(buscaFotos(p));
    if (filhos.length) partes.push(secao(p.medalha_foto ? "Mais fotos da medalha" : "Medalha", ...filhos));
  }

  if (p.kit && p.kit.length) {
    const kit = criar("ul", "kit");
    for (const item of p.kit) kit.appendChild(comIcone("li", "", KIT_ICONES[item] || "certo", item));
    partes.push(secao("Kit", kit));
  } else partes.push(secao("Kit", criar("p", "nota", "Não informado")));

  const onde = enderecoLimpo(p) || (p.largada ? `${p.largada}, ${p.cidade} - ${p.uf}` : `${p.cidade} - ${p.uf}`);
  const mapa = document.createElement("iframe");
  mapa.className = "mapa";
  mapa.title = `Mapa: ${onde}`;
  mapa.loading = "lazy";
  mapa.referrerPolicy = "no-referrer";
  const q = p.local_lat != null ? `${p.local_lat},${p.local_lon}` : onde;
  mapa.src = `https://maps.google.com/maps?q=${encodeURIComponent(q)}&z=${p.endereco || p.largada ? 15 : 12}&output=embed`;
  partes.push(secao("Mapa da largada", mapa));

  const tempo = criar("p", "tempo");
  tempo.hidden = true;
  tempo.setAttribute("role", "status");
  const acoes = criar("div", "acoes");
  if (sit !== "realizada") acoes.appendChild(botaoAcao("agenda", "Pôr na agenda", () => baixarAgenda(p)));
  const comp = botaoAcao("enviar", "Compartilhar", () => compartilhar(p, comp));
  acoes.appendChild(comp);
  const falta = diasAte(p.data);
  if (p.lat != null && sit !== "realizada" && falta >= 0 && falta <= 15) {
    const bt = botaoAcao("sol", "Previsão do tempo", () => previsao(p, tempo, bt));
    acoes.appendChild(bt);
  }
  const pag = linkSeguro(p.link, true);
  if (pag && !p.origem) acoes.appendChild(linkExterno(pag, "acao", site ? "CorridasBR" : "Página da prova"));
  partes.push(tempo, acoes);
  corpo.replaceChildren(...partes.filter(Boolean));

  // pé: valor e inscrição sempre à mão
  const pe = $("ficha-pe");
  const valor = criar("div", "pe-valor");
  const preco = textoPreco(p);
  valor.append(criar("strong", preco ? "" : "sem-valor", preco || "Valor não informado"));
  if (sit) valor.append(criar("small", "", AVISO[sit][1]));
  else if (p.inscricoes_ate) valor.append(criar("small", "", textoPrazo(p)));
  else if (preco && p.preco_max && p.preco_max !== p.preco_min) valor.append(criar("small", "", "Varia por distância, kit ou lote"));
  pe.replaceChildren(valor);
  if (site) pe.appendChild(linkExterno(site, sit ? "botao leve" : "botao", sit ? "Página da prova" : "Inscrição"));

  if (!el.ficha.open) history.pushState({ prova: p.id }, "", enderecoDa(p));
  abrirJanela(el.ficha);
  corpo.scrollTop = 0;
}
// o botão "voltar" do celular fecha a prova, sem sair da página
el.ficha.addEventListener("close", () => {
  $("ficha-corpo").replaceChildren(); // desliga mapa e busca
  if (history.state && history.state.prova) history.back();
});
window.addEventListener("popstate", () => {
  if (el.foto.open) el.foto.close();
  if (el.ficha.open) el.ficha.close();
});
function abrirPeloLink(ev, p, km) {
  if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.button) return; // nova aba continua funcionando
  ev.preventDefault();
  abrirFicha(p, km);
}

// ---------- lista ----------
function textoPrazo(p) {
  const [, m, d] = p.inscricoes_ate.split("-").map(Number);
  return diasAte(p.inscricoes_ate) === 0 ? "Inscrições só até hoje" : `Inscrições até ${p2(d)}/${p2(m)}`;
}
function estrelaDe(p) {
  const b = criar("button", "estrela");
  b.type = "button";
  b.dataset.estrela = p.id;
  b.appendChild(icone("estrela"));
  const pintar = () => {
    const fav = estado.favoritas.has(p.id);
    document.querySelectorAll(`[data-estrela="${CSS.escape(p.id)}"]`).forEach((x) => x.setAttribute("aria-pressed", String(fav)));
    b.setAttribute("aria-pressed", String(fav));
  };
  b.setAttribute("aria-label", `Favorita: ${p.nome}`);
  b.addEventListener("click", () => {
    if (estado.favoritas.has(p.id)) estado.favoritas.delete(p.id); else estado.favoritas.add(p.id);
    salvarFavoritas();
    pintar();
    if (estado.so.has("favoritas")) desenhar();
  });
  pintar();
  return b;
}
function etiquetas(p, completo) {
  const et = criar("div", "etiquetas");
  const sit = situacao(p);
  if (sit) et.appendChild(comIcone("span", "aviso " + sit, ...AVISO[sit]));
  const boas = p.faixas.filter((f) => f !== "outras");
  for (const f of boas) et.appendChild(criar("span", "placa d" + f.replace("K", ""), f));
  if (!boas.length && p.distancias) et.appendChild(criar("span", "placa", p.distancias));
  const tipos = tiposDa(p);
  for (const t of completo ? tipos : tipos.slice(0, 2)) et.appendChild(criar("span", "tipo", rotuloTipo[t]));
  return et;
}
// medalha > kit > cartaz; sem foto, a distância da prova ocupa o lugar
function fotoDoCartao(p, pular = 0) {
  const caixa = criar("div", "foto-prova");
  const foto = fotosDa(p)[pular];
  if (!foto) {
    const km = maiorDistancia(p);
    caixa.classList.add("sem-foto");
    if (km) caixa.appendChild(criar("span", km.length > 3 ? "longa" : "", km));
    else caixa.appendChild(icone("medalha"));
    caixa.setAttribute("aria-hidden", "true");
    return caixa;
  }
  const [tipo, url] = foto;
  const img = novaImagem(url, `${TIPO_FOTO[tipo]} – ${p.nome}`);
  aoFalhar(img, p, tipo, () => caixa.replaceWith(fotoDoCartao(p, pular + 1)));
  caixa.classList.add("de-" + tipo);
  caixa.appendChild(enquadrar(img, p, tipo));
  if (tipo === "medalha") caixa.appendChild(comIcone("span", "selo", "medalha", "Medalha"));
  return caixa;
}
function tituloCom(p, km) {
  const h = criar("h4");
  const a = criar("a", "abrir", p.nome);
  a.href = "?prova=" + encodeURIComponent(p.id);
  a.addEventListener("click", (ev) => abrirPeloLink(ev, p, km));
  h.appendChild(a);
  return h;
}
function cartao({ p, km }, comData) {
  const sit = situacao(p);
  const li = criar("li", "cartao" + (sit ? " fechada " + sit : ""));
  const info = criar("div", "info");
  const { d, m, sem } = partesData(p.data);
  const quando = comData ? `${SEMANA[sem].slice(0, 3)}, ${d} ${MESES[m - 1].slice(0, 3)} · ` : "";
  info.append(tituloCom(p, km),
    criar("p", "onde", quando + `${p.cidade} – ${p.uf}` + (km !== null ? ` · ${Math.round(km)} km` : "")),
    etiquetas(p, false));
  if (p.kit && p.kit.length) {
    const kit = criar("p", "kit-linha");
    kit.append(criar("span", "sr", "Kit: "));
    for (const item of p.kit.slice(0, 6)) {
      const i = icone(KIT_ICONES[item] || "certo");
      const s = criar("span", "kit-icone");
      s.title = item;
      s.append(i, criar("span", "sr", item + ", "));
      kit.appendChild(s);
    }
    info.appendChild(kit);
  }
  const lado = criar("div", "lado");
  const preco = textoPreco(p);
  const valor = criar("p", "valor" + (preco ? "" : " sem-valor"));
  if (preco) {
    const faixa = p.preco_max != null && p.preco_max !== p.preco_min;
    if (faixa) valor.append(criar("small", "", "de "));
    valor.append(criar("strong", "", p.preco_min == null ? "Gratuita" : reais.format(p.preco_min)));
    if (faixa) valor.append(criar("small", "ate", `a ${reais.format(p.preco_max)}`));
  } else valor.textContent = "Valor não informado";
  lado.appendChild(valor);
  if (!sit && p.inscricoes_ate) {
    lado.appendChild(criar("p", "prazo" + (diasAte(p.inscricoes_ate) <= 3 ? " urgente" : ""), textoPrazo(p)));
  }
  const site = linkSeguro(p.site);
  if (site && !sit) {
    const a = linkExterno(site, "botao menor", "Inscrição");
    a.setAttribute("aria-label", `Inscrição: ${p.nome} (abre o site da prova)`);
    lado.appendChild(a);
  }
  li.append(fotoDoCartao(p), info, lado, estrelaDe(p));
  return li;
}
function fichaFoto({ p, km }) {
  const sit = situacao(p);
  const li = criar("li", "polaroide" + (sit ? " fechada " + sit : ""));
  const { d, m } = partesData(p.data);
  li.append(fotoDoCartao(p), tituloCom(p, km),
    criar("p", "onde", `${d} ${MESES[m - 1].slice(0, 3)} · ${p.cidade} – ${p.uf}`), estrelaDe(p));
  return li;
}
function blocoDia(iso) {
  const { d, sem } = partesData(iso);
  const dia = criar("section", "dia" + (diasAte(iso) === 0 ? " hoje" : ""));
  const topo = criar("header", "dia-topo");
  const num = criar("time", "", p2(d));
  num.dateTime = iso;
  topo.append(num, criar("span", "dia-semana", SEMANA[sem]), criar("span", "dia-falta", textoFalta(iso)));
  const ul = criar("ul", "cartoes");
  dia.append(topo, ul);
  return [dia, ul];
}
function desenharPorDia(itens) {
  const blocos = [], hoje = hojeISO();
  let mes = "", diaAtual = "", secaoMes = null, ul = null, dia = null, passadas = false;
  for (const x of itens) {
    if (!passadas && passou(x.p, hoje)) {
      passadas = true;
      mes = diaAtual = "";
      blocos.push(criar("h3", "passadas", "Já aconteceram"));
    }
    const ym = x.p.data.slice(0, 7);
    if (ym !== mes) {
      const [a, m] = ym.split("-").map(Number);
      secaoMes = criar("section", "mes");
      const h = criar("h3", "mes-nome", MESES[m - 1] + " ");
      h.appendChild(criar("span", "", String(a)));
      secaoMes.appendChild(h);
      blocos.push(secaoMes);
      mes = ym;
      diaAtual = "";
    }
    if (x.p.data !== diaAtual) {
      [dia, ul] = blocoDia(x.p.data);
      secaoMes.appendChild(dia);
      diaAtual = x.p.data;
    }
    ul.appendChild(cartao(x, false));
  }
  return blocos;
}
function desenhar() {
  gravarEndereco();
  mostrarAtivos();
  marcarAba();
  const r = filtrar();
  const galeria = estado.vista === "galeria";
  const mostrar = r.slice(0, estado.mostrando);
  const hoje = hojeISO(), porVir = r.filter((x) => !passou(x.p, hoje)).length, foram = r.length - porVir;
  const total = porVir === 1 ? "1 prova" : `${inteiro.format(porVir)} provas`;
  el.contagem.textContent = total;
  if (foram) el.contagem.append(" ", criar("small", "", `e ${inteiro.format(foram)} já ${foram === 1 ? "realizada" : "realizadas"}`));
  $("ver-provas").textContent = porVir ? `Ver ${total}` : foram ? "Ver realizadas" : "Nenhuma prova";
  const porDia = !galeria && !(estado.minhaPos && el.ordem.value === "distancia") && el.ordem.value !== "preco";
  el.lista.className = "lista" + (galeria ? " galeria" : porDia ? " percurso" : "");
  let blocos;
  if (porDia) blocos = desenharPorDia(mostrar);
  else {
    const ul = criar("ul", galeria ? "mural" : "cartoes");
    ul.append(...mostrar.map((x) => (galeria ? fichaFoto(x) : cartao(x, true))));
    blocos = [ul];
  }
  if (!r.length) {
    const v = criar("div", "vazio");
    const semFav = estado.so.has("favoritas") && !estado.favoritas.size;
    v.append(icone(semFav ? "estrela" : "busca"),
      criar("p", "", semFav ? "Toque na estrela de uma prova para guardar aqui." : "Nenhuma prova com esses filtros."),
      botaoAcao("", semFav ? "Ver todas as provas" : "Limpar filtros", limparFiltros, "botao"));
    blocos = [v];
  } else if (r.length > mostrar.length) {
    const b = botaoAcao("", `Mostrar mais ${Math.min(POR_PAGINA, r.length - mostrar.length)}`, () => {
      const antes = estado.mostrando;
      estado.mostrando += POR_PAGINA;
      desenhar();
      el.lista.querySelectorAll("a.abrir")[antes]?.focus({ preventScroll: true });
    }, "botao leve mais");
    blocos.push(b);
  }
  el.lista.replaceChildren(...blocos);
}
function mudou() { estado.mostrando = POR_PAGINA; desenhar(); }

// ---------- vitrine: medalhas de verdade penduradas no alto da página ----------
const semMovimento = matchMedia("(prefers-reduced-motion: reduce)");
function montarVitrine(medalhas) {
  const porId = new Map(estado.provas.map((p) => [p.id, p]));
  const itens = [];
  for (const { id, foto, caixa } of medalhas) {
    const p = porId.get(id), url = linkSeguro(foto, true);
    if (!p || !url || situacao(p) || !Array.isArray(caixa) || !caixa.slice(0, 5).every(Number.isFinite)) continue;
    const [x0, y0, x1, y1, prop, branco] = caixa;
    const razao = prop * (x1 - x0) / (y1 - y0);
    if (!(razao > 0.2 && razao < 1.3)) continue;
    if (!p.medalha_foto) p.medalha_foto = url; // a foto da vitrine também vale na ficha da prova
    const li = criar("li");
    const a = criar("a", "pendurada");
    a.href = "?prova=" + encodeURIComponent(p.id);
    a.addEventListener("click", (ev) => abrirPeloLink(ev, p, null));
    // mesma área para todas: medalha estreita fica mais comprida, como num porta-medalhas
    a.style.setProperty("--razao", razao.toFixed(3));
    a.style.setProperty("--fator", (1 / Math.sqrt(razao)).toFixed(3));
    if (branco) li.className = "fundo-branco";
    const janela = criar("span", "janela");
    const img = novaImagem(url, "");
    img.loading = "eager";
    img.style.width = `${100 / (x1 - x0)}%`;
    img.style.left = `${-100 * x0 / (x1 - x0)}%`;
    img.style.top = `${-100 * y0 / (y1 - y0)}%`;
    img.addEventListener("error", () => { li.remove(); $("vitrine").hidden = !$("medalhas").childElementCount; });
    janela.appendChild(img);
    const { d, m } = partesData(p.data);
    const leg = criar("span", "legenda");
    leg.append(criar("b", "", p.nome), criar("small", "", `${d} ${MESES[m - 1].slice(0, 3)} · ${p.cidade} – ${p.uf}`));
    a.append(janela, leg);
    li.appendChild(a);
    itens.push(li);
  }
  // balanço da chegada: as do meio primeiro, cada uma com a sua força
  const meio = (itens.length - 1) / 2;
  itens.forEach((li, i) => {
    li.style.setProperty("--espera", `${Math.round(Math.abs(i - meio) * 45)}ms`);
    li.style.setProperty("--giro", `${(i % 2 ? -1 : 1) * (4 + (i * 3) % 4)}deg`);
  });
  $("medalhas").replaceChildren(...itens);
  $("vitrine").hidden = !itens.length;
}
// passar o mouse empurra a medalha, que volta sozinha
$("medalhas").addEventListener("pointerover", (ev) => {
  const a = ev.pointerType === "mouse" && !semMovimento.matches && ev.target.closest(".pendurada");
  if (!a || a.contains(ev.relatedTarget) || a.dataset.balanca) return;
  const g = Math.max(-7, Math.min(7, -(ev.movementX || 2) * 0.8));
  a.dataset.balanca = "1";
  a.animate({ rotate: ["0deg", `${g}deg`, `${-g * 0.55}deg`, `${g * 0.25}deg`, "0deg"] },
    { duration: 1100, easing: "cubic-bezier(.37,0,.63,1)" }).finished.finally(() => { delete a.dataset.balanca; });
});

// ---------- perto de mim ----------
function desligarPerto(mensagem) {
  estado.minhaPos = null;
  el.perto.setAttribute("aria-pressed", "false");
  el.raioRotulo.hidden = true;
  el.ordem.querySelector('[value="distancia"]').hidden = true;
  if (el.ordem.value === "distancia") el.ordem.value = "data";
  el.msg.textContent = mensagem || "";
}
el.perto.addEventListener("click", () => {
  if (estado.minhaPos) { desligarPerto(""); mudou(); return; }
  if (!navigator.geolocation) { el.msg.textContent = "Seu navegador não oferece localização."; return; }
  el.msg.textContent = "Procurando sua localização…";
  navigator.geolocation.getCurrentPosition((pos) => {
    estado.minhaPos = { lat: pos.coords.latitude, lon: pos.coords.longitude };
    el.perto.setAttribute("aria-pressed", "true");
    el.raioRotulo.hidden = false;
    el.ordem.querySelector('[value="distancia"]').hidden = false;
    el.ordem.value = "distancia";
    el.msg.textContent = "";
    mudou();
  }, (err) => {
    desligarPerto(err.code === 1
      ? "Sem permissão de localização. Escolha o estado e a cidade nos filtros."
      : "Não achei sua localização. Escolha o estado e a cidade nos filtros.");
  }, { enableHighAccuracy: false, timeout: 15000, maximumAge: 600000 });
});

// ---------- eventos ----------
el.uf.addEventListener("change", () => { el.cidade.value = ""; atualizarOpcoes(); mudou(); });
el.mes.addEventListener("change", () => {
  if (el.mes.value) { estado.quando = ""; marcarChips(); }
  mudou();
});
for (const s of [el.cidade, el.raio, el.ordem, el.valor]) s.addEventListener("change", mudou);
let esperaBusca;
el.busca.addEventListener("input", () => { clearTimeout(esperaBusca); esperaBusca = setTimeout(mudou, 150); });
el.busca.addEventListener("keydown", (ev) => { if (ev.key === "Enter") el.busca.blur(); }); // fecha o teclado do celular
el.painel.addEventListener("submit", (ev) => ev.preventDefault());
document.addEventListener("click", (ev) => {
  const b = ev.target.closest(".chip");
  if (!b) return;
  const alterna = (conj, v) => { if (conj.has(v)) conj.delete(v); else conj.add(v); };
  const { faixa, so, tipo, quando } = b.dataset;
  if (faixa) alterna(estado.faixas, faixa);
  else if (so) alterna(estado.so, so);
  else if (tipo) alterna(estado.tipos, tipo);
  else if (quando) {
    estado.quando = estado.quando === quando ? "" : quando;
    if (estado.quando) el.mes.value = "";
  }
  marcarChips();
  mudou();
});
function mudarVista(v) {
  estado.vista = v;
  document.querySelectorAll(".vista").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.vista === v)));
}
document.querySelectorAll(".vista").forEach((b) => b.addEventListener("click", () => { mudarVista(b.dataset.vista); mudou(); }));
function limparFiltros() {
  for (const s of [el.uf, el.cidade, el.mes, el.busca, el.valor]) s.value = "";
  el.ordem.value = "data";
  estado.faixas.clear(); estado.so.clear(); estado.tipos.clear(); estado.quando = "";
  desligarPerto("");
  marcarChips();
  atualizarOpcoes();
  mudou();
}
document.querySelector("[data-limpar]").addEventListener("click", limparFiltros);

// barra de atalhos do celular
function marcarAba() {
  const atual = estado.so.has("favoritas") ? "favoritas" : estado.vista;
  document.querySelectorAll(".abas button").forEach((b) => {
    if (b.dataset.aba === atual) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  });
}
const inicioDaLista = () => document.querySelector(".corpo").getBoundingClientRect().top + scrollY - 76;
document.querySelector(".abas").addEventListener("click", (ev) => {
  const aba = ev.target.closest("button")?.dataset.aba;
  if (!aba) return;
  if (aba === "filtros") { abrirJanela(el.folha); return; }
  const repetida = ev.target.closest("button").hasAttribute("aria-current");
  if (aba === "favoritas") { estado.so.add("favoritas"); mudarVista("lista"); }
  else { estado.so.delete("favoritas"); mudarVista(aba); }
  marcarChips();
  if (!repetida) mudou();
  scrollTo({ top: repetida ? 0 : Math.min(scrollY, inicioDaLista()), behavior: repetida && !semMovimento.matches ? "smooth" : "auto" });
});
// a caixa de filtros mora na lateral (computador) ou na folha (celular)
const telaLarga = matchMedia("(min-width: 960px)");
function acomodarFiltros() {
  if (telaLarga.matches && el.folha.open) el.folha.close();
  (telaLarga.matches ? $("lateral") : $("folha-corpo")).appendChild(el.painel);
}
telaLarga.addEventListener("change", acomodarFiltros);
acomodarFiltros();

// a busca ganha fundo quando gruda no alto da tela
new IntersectionObserver(([e]) => document.querySelector(".barra").classList.toggle("presa", !e.isIntersecting), { rootMargin: "-48px 0px 0px" })
  .observe(document.querySelector(".topo"));
new IntersectionObserver(([e]) => { el.topo.hidden = e.isIntersecting; }, { rootMargin: "900px 0px 0px" })
  .observe(document.querySelector(".topo"));
el.topo.addEventListener("click", () => scrollTo({ top: 0, behavior: semMovimento.matches ? "auto" : "smooth" }));

// ---------- início ----------
function aplicarEndereco() {
  const f = lerEndereco();
  atualizarOpcoes(); // primeiro cria as opções de estado e mês
  el.uf.value = f.uf;
  atualizarOpcoes(); // depois as cidades do estado escolhido
  el.cidade.value = f.cidade;
  el.mes.value = f.mes;
  for (const s of [el.uf, el.cidade, el.mes]) if (s.selectedIndex < 0) s.value = ""; // link antigo
  el.busca.value = f.busca;
  if ([...el.valor.options].some((o) => o.value === f.valor)) el.valor.value = f.valor;
  if (f.ordem === "preco") el.ordem.value = "preco";
  estado.quando = ["fds", "7", "30"].includes(f.quando) ? f.quando : "";
  f.faixas.forEach((x) => estado.faixas.add(x));
  f.so.forEach((x) => estado.so.add(x));
  f.tipos.forEach((x) => estado.tipos.add(x));
  mudarVista(f.vista === "galeria" ? "galeria" : "lista");
  marcarChips();
}

const lerJson = (u) => fetch(u, { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
const vitrine = lerJson("dados/vitrine.json").catch(() => null);
lerJson("dados/corridas.json")
  .then((dados) => {
    estado.provas = Array.isArray(dados.provas) ? dados.provas : [];
    for (const p of estado.provas) { // prepara uma vez o texto de busca e os tipos
      p._busca = semAcento(`${p.nome} ${p.cidade} ${p.uf} ${UF_NOMES[p.uf] || ""} ${p.organizador || ""}`);
      tiposDa(p);
    }
    cacheFuturas = { dia: "", lista: [] };
    const dt = new Date(dados.coletado_em);
    if (!isNaN(dt)) {
      el.coleta.textContent = "Atualizado em " +
        dt.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) + ".";
    }
    const fonte = linkSeguro(dados.fonte && dados.fonte.url, true);
    if (fonte) $("fonte").href = fonte;
    const hoje = hojeISO(), porVir = estado.provas.filter((p) => !passou(p, hoje));
    el.resumo.textContent = `${inteiro.format(porVir.length)} provas em ${new Set(porVir.map((p) => p.uf)).size} estados, ` +
      "com valor, kit e foto da medalha.";
    const pedida = new URLSearchParams(location.search).get("prova");
    criarChipsTipo();
    aplicarEndereco();
    desenhar();
    if (pedida) {
      const p = estado.provas.find((x) => x.id === pedida);
      if (p) abrirFicha(p, null);
      else el.msg.textContent = "Essa prova saiu do calendário.";
    }
    vitrine.then((v) => { if (v && Array.isArray(v.medalhas)) montarVitrine(v.medalhas); }).catch(() => { /* sem vitrine */ });
  })
  .catch(() => {
    el.contagem.textContent = "Não consegui carregar as provas";
    el.lista.replaceChildren(botaoAcao("", "Tentar de novo", () => location.reload(), "botao"));
  });
