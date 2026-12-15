"use strict";
// Página estática: lê dados/corridas.json e filtra no navegador.
// Todo texto vindo dos dados entra na página com textContent (nunca innerHTML).

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho",
  "agosto", "setembro", "outubro", "novembro", "dezembro"];
const SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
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
  ["noturna", "🌙 Noturna", /noturn|night|\bnoite|luar/],
  ["trail", "⛰️ Trail/montanha", /trail|trilha|montanha|mountain|\bcross\b|off.?road/],
  ["caminhada", "🚶 Caminhada", /caminhada/],
  ["kids", "🧒 Kids", /\bkids?\b|infantil|crianc|mirim/],
  ["pet", "🐕 Pet", /\bpet\b|\bdogs?\b|cachorr|\bcaes\b|canin/],
  ["feminina", "💗 Feminina", /delas\b|mulher|feminin|ladies|girls|outubro rosa/],
  ["solidaria", "🤝 Solidária", /solidari|beneficen|do bem\b|doacao|social\b/],
  ["fimdeano", "🎄 Natal/fim de ano", /natal|noel|santa claus|reveillon|virada|sao silvestre|natalin/],
  ["revezamento", "🔁 Revezamento", /revezamento|\bduplas?\b|equipes?\b/],
  ["ultra", "🔥 Ultra (+42 km)", null],
];
const KIT_ICONES = {
  "Camiseta": "👕", "Medalha": "🏅", "Número de peito": "🔢", "Chip": "⏱️",
  "Sacola/mochila": "🎒", "Boné/viseira": "🧢", "Squeeze/garrafa": "🥤",
  "Hidratação": "💧", "Frutas/lanche": "🍌", "Seguro": "🛡️",
};
const TEMPO_CODIGOS = [
  [0, "☀️", "céu limpo"], [2, "🌤️", "poucas nuvens"], [3, "☁️", "nublado"], [48, "🌫️", "neblina"],
  [57, "🌦️", "garoa"], [67, "🌧️", "chuva"], [77, "❄️", "neve"], [82, "🌧️", "pancadas de chuva"],
  [86, "❄️", "neve"], [99, "⛈️", "tempestade"],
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
  uf: $("f-uf"), cidade: $("f-cidade"), mes: $("f-mes"), busca: $("f-busca"),
  dist: $("f-dist"), quando: $("f-quando"), so: $("f-so"), tipo: $("f-tipo"), valor: $("f-valor"),
  perto: $("btn-perto"), raio: $("f-raio"), raioRotulo: $("raio-rotulo"), ordem: $("f-ordem"),
  msg: $("perto-msg"), limpar: $("btn-limpar"), contagem: $("contagem"), lista: $("lista"),
  coleta: $("coleta"), tema: $("tema"), numeros: $("numeros"), painel: $("painel"),
  btnFiltros: $("btn-filtros"), nFiltros: $("n-filtros"), cobertura: $("cobertura"),
  foto: $("foto"), topo: $("topo"),
};

const estado = {
  provas: [], faixas: new Set(), so: new Set(), tipos: new Set(), quando: "",
  vista: "lista", minhaPos: null, mostrando: POR_PAGINA, favoritas: new Set(),
};

const semAcento = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// ---------- armazenamento local (tema e favoritas; nada sai do aparelho) ----------
function ler(chave) { try { return localStorage.getItem(chave); } catch (e) { return null; } }
function gravar(chave, v) { try { localStorage.setItem(chave, v); } catch (e) { /* ignora */ } }
try { estado.favoritas = new Set(JSON.parse(ler("favoritas") || "[]")); } catch (e) { /* ignora */ }
function salvarFavoritas() { gravar("favoritas", JSON.stringify([...estado.favoritas])); }

// ---------- tema ----------
function aplicarTema(t) {
  if (t) document.documentElement.setAttribute("data-tema", t);
  else document.documentElement.removeAttribute("data-tema");
}
aplicarTema(ler("tema"));
el.tema.addEventListener("click", () => {
  const atualEscuro = document.documentElement.getAttribute("data-tema") === "escuro" ||
    (!document.documentElement.getAttribute("data-tema") &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);
  const novo = atualEscuro ? "claro" : "escuro";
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
  realizada: "✔ Já aconteceu",
  cancelada: "⛔ Cancelada ou adiada",
  encerrada: "🔒 Inscrições encerradas",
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
function marcarChips(container, attr, ativos) {
  container.querySelectorAll(`button[data-${attr}]`).forEach((b) =>
    b.setAttribute("aria-pressed", String(ativos.has(b.dataset[attr]))));
}
function contarFiltros() {
  let n = estado.faixas.size + estado.so.size + estado.tipos.size + (estado.quando ? 1 : 0);
  for (const s of [el.uf, el.cidade, el.mes, el.valor]) if (s.value) n++;
  if (estado.minhaPos) n++;
  el.nFiltros.hidden = n === 0;
  el.nFiltros.textContent = String(n);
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
  const botoes = [];
  for (const [id, rot] of TIPOS) {
    if (!contagem[id]) continue;
    const b = criar("button", "chip", `${rot} (${contagem[id]})`);
    b.type = "button";
    b.dataset.tipo = id;
    b.setAttribute("aria-pressed", "false");
    botoes.push(b);
  }
  el.tipo.replaceChildren(...botoes);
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
    p,
    km: perto && p.lat != null ? distanciaKm(perto.lat, perto.lon, p.lat, p.lon) : null,
  }));
  if (perto) r = r.filter((x) => x.km !== null && x.km <= raio);
  // próximas primeiro (da mais perto para a mais longe); as já realizadas no fim (mais recente primeiro)
  const hoje = hojeISO();
  const porData = (a, b) => {
    const pa = passou(a.p, hoje), pb = passou(b.p, hoje);
    if (pa !== pb) return pa ? 1 : -1;
    const c = a.p.data < b.p.data ? -1 : a.p.data > b.p.data ? 1 : ordemAlfabetica(a.p.nome, b.p.nome);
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
async function compartilhar(p, botao) {
  const url = linkSeguro(p.site) || linkSeguro(p.link) || location.href;
  const { d, m } = partesData(p.data);
  const preco = textoPreco(p);
  const texto = `${p.nome} – ${d} de ${MESES[m - 1]}, ${p.cidade}/${p.uf}` +
    (p.distancias ? ` · ${p.distancias}` : "") + (preco ? ` · ${preco}` : "");
  try {
    if (navigator.share) { await navigator.share({ title: p.nome, text: texto, url }); return; }
    await navigator.clipboard.writeText(`${texto}\n${url}`);
    botao.textContent = "✔ Copiado";
    setTimeout(() => { botao.textContent = "↗ Compartilhar"; }, 1800);
  } catch (e) { /* cancelado */ }
}
// Previsão do tempo: só quando a pessoa toca no botão; usa a cidade da prova.
const cacheTempo = new Map();
async function previsao(p, caixa, botao) {
  botao.disabled = true;
  botao.textContent = "Consultando…";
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
    const [, icone, desc] = TEMPO_CODIGOS.find(([lim]) => dia.cod <= lim) || [0, "🌡️", ""];
    caixa.textContent = `${icone} Previsão para ${p.cidade}: ${desc}, ` +
      `${Math.round(dia.min)}° a ${Math.round(dia.max)}°` +
      (dia.chuva != null ? `, chance de chuva ${dia.chuva}%` : "") + ".";
    caixa.hidden = false;
    botao.remove();
  } catch (e) {
    botao.disabled = false;
    botao.textContent = "🌤️ Previsão do tempo";
    caixa.textContent = "Não consegui consultar a previsão agora.";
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
function abrirFoto(p, tipo, foto) {
  const { d, m } = partesData(p.data);
  // miniaturas para trocar entre medalha, kit e cartaz sem sair da página
  const minis = $("foto-miniaturas");
  const todas = fotosDa(p);
  minis.replaceChildren(...(todas.length > 1 ? todas.map(([t, u]) => {
    const b = botaoAcao("", `Ver ${TIPO_FOTO[t]}`, () => abrirFoto(p, t, u), "mini" + (t === tipo ? " ativa" : ""));
    const im = document.createElement("img");
    im.src = u; im.alt = ""; im.referrerPolicy = "no-referrer"; im.loading = "lazy";
    b.append(enquadrar(im, p, t), criar("span", "mini-nome", TIPO_FOTO[t]));
    return b;
  }) : []));
  $("foto-img").referrerPolicy = "no-referrer";
  $("foto-quadro").classList.toggle("recorte", !!recorteDe(p, tipo));
  posicionar($("foto-img"), recorteDe(p, tipo));
  $("foto-img").src = foto;
  $("foto-img").alt = `${TIPO_FOTO[tipo]} – ${p.nome}`;
  $("foto-titulo").textContent = `${TIPO_FOTO[tipo]} · ${p.nome}`;
  $("foto-info").textContent = `${d} de ${MESES[m - 1]} · ${p.cidade} – ${p.uf}` +
    (p.distancias ? ` · ${p.distancias}` : "");
  $("foto-nota").textContent = tipo === "medalha" && p.medalha_origem === "busca"
    ? `Foto encontrada na internet${p.medalha_fonte ? " (" + p.medalha_fonte + ")" : ""}; pode ser de outra edição.`
    : tipo === "medalha" && p.medalha_origem === "manual" ? ""
    : "Foto: site do organizador";
  const link = $("foto-link");
  const site = linkSeguro(p.site) || linkSeguro(p.link, true);
  link.hidden = !site;
  if (site) link.href = site;
  if (!el.foto.open) {
    if (typeof el.foto.showModal === "function") el.foto.showModal();
    else el.foto.setAttribute("open", "");
  }
}
el.foto.addEventListener("click", (ev) => { if (ev.target === el.foto) el.foto.close(); });

// ---------- desenho ----------
function criar(tag, classe, texto) {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texto !== undefined) e.textContent = texto;
  return e;
}
function linkExterno(href, classe, texto) {
  const a = criar("a", classe, texto);
  a.href = href;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  return a;
}
function botaoAcao(texto, rotulo, acao, classe) {
  const b = criar("button", classe || "acao", texto);
  b.type = "button";
  if (rotulo) b.setAttribute("aria-label", rotulo);
  b.addEventListener("click", acao);
  return b;
}
function blocoData(p) {
  const { m, d, sem } = partesData(p.data);
  const bloco = criar("div", "data-bloco");
  // estilo "número de peito": mês na faixa de cima, dia grande, dia da semana
  bloco.append(criar("div", "data-mes", MESES[m - 1].slice(0, 3)), criar("div", "data-dia", p2(d)),
    criar("div", "data-sem", SEMANA[sem]));
  return bloco;
}
// Quadro ao lado da prova: medalha > kit > cartaz; sem foto, um aviso (nada de sair do site)
function figuraMedalha(p, li, pular = 0) {
  const fotos = fotosDa(p).slice(pular);
  const fig = criar("figure", "medalha");
  if (!fotos.length) {
    fig.classList.add("vazia");
    const b = botaoAcao("", `Ver fotos da medalha, kit, valores e local de ${p.nome}`, () => li.querySelector(".abrir-painel")?.click(), "disco");
    b.append(criar("span", "disco-icone", "🏅"), criar("span", "disco-texto", GOOGLE_CX ? "Ver fotos da medalha" : "Medalha ainda não divulgada"));
    fig.appendChild(b);
    return fig;
  }
  const [tipo, foto] = fotos[0];
  const img = document.createElement("img");
  img.src = foto;
  img.alt = `${TIPO_FOTO[tipo]} – ${p.nome}`;
  img.loading = "lazy";
  img.decoding = "async";
  img.referrerPolicy = "no-referrer";
  img.addEventListener("error", () => {
    // foto achada na busca: tenta a cópia reduzida do buscador antes de desistir
    const reserva = tipo === "medalha" && linkSeguro(p.medalha_reserva, true);
    if (reserva && img.src !== reserva) img.src = reserva;
    else fig.replaceWith(figuraMedalha(p, li, pular + 1));
  });
  const b = botaoAcao("", `Ampliar: ${TIPO_FOTO[tipo]}`, () => abrirFoto(p, tipo, foto), "medalha-botao");
  b.appendChild(enquadrar(img, p, tipo));
  fig.classList.add("foto-" + tipo);
  fig.append(b, criar("figcaption", "", TIPO_FOTO[tipo]));
  return fig;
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
function secaoBuscaFotos(p, secao) {
  const caixa = criar("div", "busca-fotos");
  // o Instagram não deixa ver a foto grande fora do site dele: no lugar da imagem
  // quebrada aparece um convite para abrir a publicação (o link é do próprio quadro)
  for (const ev of ["error", "load"]) caixa.addEventListener(ev, (e) => {
    if (e.target.classList?.contains("gs-imagePreview")) e.target.parentElement.classList.toggle("sem-previa", ev === "error");
  }, true);
  const buscar = async () => {
    b.disabled = true;
    b.textContent = "Carregando…";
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
      b.textContent = "Tentar de novo";
    }
  };
  const b = botaoAcao("🔎 Ver fotos da medalha", null, buscar, "acao");
  caixa.appendChild(b);
  // sem foto oficial da medalha, a busca já abre sozinha junto com o painel
  if (!p.medalha_foto && !p.foto_no_site) setTimeout(buscar, 0);
  return secao("Medalha no Instagram", caixa);
}

// Painel dentro da página: fotos (medalha, kit, cartaz), itens do kit, valores e mapa do local
function montarPainel(p, painel) {
  const secao = (titulo, ...filhos) => {
    const s = criar("section", "painel-secao");
    s.append(criar("h3", "", titulo), ...filhos);
    return s;
  };
  // fotos
  const fotos = criar("div", "painel-fotos");
  const lista = fotosDa(p);
  const tipos = ["medalha", "kit", "cartaz"];
  for (const t of tipos) {
    const par = lista.find(([x]) => x === t);
    if (!par) {
      if (t === "cartaz") continue;
      const site = t === "medalha" && p.foto_no_site && linkSeguro(p.site);
      // o site da prova não deixa mostrar as fotos dele aqui: atalho direto para elas
      fotos.appendChild(site ? linkExterno(site, "painel-foto vazia", "🏅 Fotos no site da prova ↗")
        : criar("div", "painel-foto vazia", t === "medalha" ? "🏅 Sem foto oficial" : "🎽 Sem foto do kit"));
      continue;
    }
    const b = botaoAcao("", `Ampliar: ${TIPO_FOTO[t]}`, () => abrirFoto(p, t, par[1]), "painel-foto");
    const im = document.createElement("img");
    im.src = par[1]; im.alt = `${TIPO_FOTO[t]} – ${p.nome}`; im.loading = "lazy"; im.referrerPolicy = "no-referrer";
    im.addEventListener("error", () => {
      const reserva = t === "medalha" && linkSeguro(p.medalha_reserva, true);
      if (reserva && im.src !== reserva) im.src = reserva; else b.remove();
    });
    b.append(enquadrar(im, p, t), criar("span", "painel-foto-rotulo", TIPO_FOTO[t]));
    fotos.appendChild(b);
  }
  painel.appendChild(secao("Fotos", fotos));
  const post = linkSeguro(p.medalha_instagram, true);
  if (post && /^https:\/\/www\.instagram\.com\/(p|reel)\/[\w-]+\/$/.test(post)) {
    // quadro oficial do Instagram com a publicação da medalha (público, sem login)
    const quadro = document.createElement("iframe");
    quadro.className = "instagram-post";
    quadro.title = `Medalha no Instagram – ${p.nome}`;
    quadro.loading = "lazy";
    quadro.src = post + "embed/";
    painel.appendChild(secao("Medalha no Instagram", quadro));
  } else if (GOOGLE_CX) painel.appendChild(secaoBuscaFotos(p, secao));

  // kit
  const kit = criar("ul", "painel-kit");
  for (const item of p.kit || []) kit.appendChild(criar("li", "", `${KIT_ICONES[item] || "•"} ${item}`));
  painel.appendChild(secao("O que vem no kit", (p.kit && p.kit.length) ? kit
    : criar("p", "nota", "Não informado")));

  // valores e inscrição
  const val = criar("div", "painel-valores");
  const preco = textoPreco(p);
  val.appendChild(criar("p", "valor-grande" + (preco ? "" : " vazio"), preco || "Não informado"));
  const sit = situacao(p);
  if (sit) val.appendChild(criar("p", "nota", AVISO[sit]));
  else if (p.inscricoes_ate) {
    const [, m, d] = p.inscricoes_ate.split("-").map(Number);
    val.appendChild(criar("p", "nota", `Inscrições até ${p2(d)}/${p2(m)}`));
  }
  if (preco && p.preco_max && p.preco_max !== p.preco_min) {
    val.appendChild(criar("p", "nota", "Varia por distância, kit ou lote."));
  }
  painel.appendChild(secao("Valores", val));

  // local e mapa
  const local = criar("div", "painel-local");
  const onde = p.endereco || (p.largada ? `${p.largada}, ${p.cidade} - ${p.uf}` : `${p.cidade} - ${p.uf}`);
  local.appendChild(criar("p", "", "📍 " + onde));
  if (p.horario) local.appendChild(criar("p", "", "🕗 Largada às " + p.horario));
  if (p.organizador) local.appendChild(criar("p", "", "🏢 " + p.organizador));
  const q = p.local_lat != null ? `${p.local_lat},${p.local_lon}` : onde;
  const mapa = document.createElement("iframe");
  mapa.className = "painel-mapa";
  mapa.title = `Mapa: ${onde}`;
  mapa.loading = "lazy";
  mapa.referrerPolicy = "no-referrer";
  mapa.src = `https://maps.google.com/maps?q=${encodeURIComponent(q)}&z=${p.endereco || p.largada ? 15 : 12}&output=embed`;
  local.appendChild(mapa);
  painel.appendChild(secao("Local da largada", local));
}
function estrelaDe(p) {
  const fav = estado.favoritas.has(p.id);
  const b = botaoAcao(fav ? "★" : "☆", fav ? "Tirar das favoritas" : "Salvar nas favoritas", () => {
    if (estado.favoritas.has(p.id)) estado.favoritas.delete(p.id); else estado.favoritas.add(p.id);
    salvarFavoritas();
    const agora = estado.favoritas.has(p.id);
    b.textContent = agora ? "★" : "☆";
    b.setAttribute("aria-label", agora ? "Tirar das favoritas" : "Salvar nas favoritas");
    b.setAttribute("aria-pressed", String(agora));
    atualizarNumeros();
    if (estado.so.has("favoritas")) desenhar();
  }, "acao estrela");
  b.setAttribute("aria-pressed", String(fav));
  return b;
}
function etiquetas(p, completo) {
  const et = criar("div", "etiquetas");
  if (p.faixas.length && p.faixas[0] !== "outras") {
    for (const f of p.faixas) et.appendChild(criar("span", "etiqueta distancia d" + f.replace("K", ""), f));
  }
  const dist = (p.distancias || "").trim();
  et.appendChild(criar("span", "etiqueta", dist || "distância a confirmar"));
  const preco = textoPreco(p);
  if (preco) et.appendChild(criar("span", "etiqueta preco", preco));
  const sit = situacao(p);
  if (sit) {
    et.prepend(criar("span", "etiqueta aviso " + sit, AVISO[sit]));
  } else if (p.inscricoes_ate) {
    const [, m, d] = p.inscricoes_ate.split("-").map(Number);
    const faltam = diasAte(p.inscricoes_ate);
    et.appendChild(criar("span", "etiqueta prazo" + (faltam <= 3 ? " urgente" : ""),
      faltam === 0 ? "Inscrições só até hoje" : `Inscrições até ${p2(d)}/${p2(m)}`));
  }
  if (completo) for (const t of tiposDa(p)) et.appendChild(criar("span", "etiqueta tipo", rotuloTipo[t]));
  return et;
}
function cartao({ p, km }) {
  const sit = situacao(p);
  const li = criar("li", "cartao" + (sit ? " fechada " + sit : ""));

  const corpo = criar("div", "prova");
  const titulo = criar("div", "titulo-linha");
  titulo.append(criar("h2", "", p.nome), estrelaDe(p));
  corpo.appendChild(titulo);

  const local = criar("div", "local", `${p.cidade} – ${p.uf}` + (km !== null ? ` · a ${Math.round(km)} km de você` : ""));
  const falta = diasAte(p.data);
  local.appendChild(criar("span", "falta" + (falta <= 2 ? " logo" : ""), textoFalta(p.data)));
  corpo.appendChild(local);
  corpo.appendChild(etiquetas(p, true));

  if (p.largada || p.horario) {
    const linha = criar("div", "detalhe");
    linha.appendChild(document.createTextNode(
      "📍 " + [p.largada ? `Largada: ${p.largada}` : "", p.horario ? `às ${p.horario}` : ""].filter(Boolean).join(" ") + " "));
    corpo.appendChild(linha);
  }
  if (p.organizador) corpo.appendChild(criar("div", "detalhe", `🏢 Organização: ${p.organizador}`));
  if (p.kit && p.kit.length) {
    const kit = criar("div", "kit");
    kit.setAttribute("aria-label", "Itens citados na página de inscrição");
    kit.title = "Itens citados na página de inscrição";
    for (const item of p.kit) kit.appendChild(criar("span", "kit-item", `${KIT_ICONES[item] || "•"} ${item}`));
    corpo.appendChild(kit);
  }
  const tempo = criar("div", "tempo");
  tempo.hidden = true;
  tempo.setAttribute("role", "status");
  corpo.appendChild(tempo);

  const acoes = criar("div", "acoes");
  const site = linkSeguro(p.site);
  if (site) acoes.appendChild(linkExterno(site, sit ? "botao secundario" : "botao",
    sit ? "Página da prova ↗" : "Inscrição ↗"));
  if (sit !== "realizada") acoes.appendChild(botaoAcao("📅 Agenda", "Adicionar à agenda", () => baixarAgenda(p)));
  const comp = botaoAcao("↗ Compartilhar", null, () => compartilhar(p, comp));
  acoes.appendChild(comp);
  if (p.lat != null && sit !== "realizada" && falta >= 0 && falta <= 15) {
    const bt = botaoAcao("🌤️ Previsão do tempo", null, () => previsao(p, tempo, bt));
    acoes.appendChild(bt);
  }
  const painel = criar("div", "painel-prova");
  painel.hidden = true;
  painel.id = "painel-" + p.id;
  const abrir = botaoAcao("🏅 Medalha, kit, valores e local", null, () => {
    const vai = painel.hidden;
    if (vai && !painel.childElementCount) montarPainel(p, painel);
    painel.hidden = !vai;
    abrir.setAttribute("aria-expanded", String(vai));
    abrir.classList.toggle("ativo", vai);
  }, "acao abrir-painel");
  abrir.setAttribute("aria-expanded", "false");
  abrir.setAttribute("aria-controls", painel.id);
  acoes.prepend(abrir);
  const pag = !p.origem && linkSeguro(p.link, true);
  if (pag) acoes.appendChild(linkExterno(pag, "link-sutil", site ? "Detalhes no CorridasBR" : "Ver página da prova ↗"));

  li.append(blocoData(p), corpo, figuraMedalha(p, li), acoes, painel);
  return li;
}
function ficha({ p, km }) {
  const sit = situacao(p);
  const li = criar("li", "ficha" + (sit ? " fechada " + sit : ""));
  li.appendChild(figuraMedalha(p, li));
  const { d, m } = partesData(p.data);
  li.appendChild(criar("h2", "", p.nome));
  li.appendChild(criar("div", "local", `${d} de ${MESES[m - 1]} · ${p.cidade} – ${p.uf}` +
    (km !== null ? ` · ${Math.round(km)} km` : "")));
  li.appendChild(etiquetas(p, false));
  const site = linkSeguro(p.site);
  if (site) li.appendChild(linkExterno(site, "link-sutil", sit ? "Página da prova ↗" : "Inscrição ↗"));
  return li;
}
function desenhar() {
  gravarEndereco();
  contarFiltros();
  const r = filtrar();
  const galeria = estado.vista === "galeria";
  const mostrar = r.slice(0, estado.mostrando);
  el.contagem.textContent = (r.length === 1 ? "1 prova" : `${inteiro.format(r.length)} provas`) +
    (galeria ? " com foto (medalha, kit ou cartaz)" : "");
  el.lista.classList.toggle("galeria", galeria);
  const itens = [];
  let mesAnterior = "", passouTitulo = false;
  const titulos = !galeria && !(estado.minhaPos && el.ordem.value === "distancia") && el.ordem.value !== "preco";
  const hojeD = hojeISO();
  for (const x of mostrar) {
    if (titulos && !passouTitulo && passou(x.p, hojeD)) {
      const h = criar("li", "mes-titulo passadas", "Já aconteceram (últimos 60 dias)");
      h.setAttribute("role", "presentation");
      itens.push(h);
      passouTitulo = true;
      mesAnterior = "";
    }
    const ym = x.p.data.slice(0, 7);
    if (titulos && ym !== mesAnterior) {
      const [a, m] = ym.split("-").map(Number);
      const h = criar("li", "mes-titulo", `${MESES[m - 1]} de ${a}`);
      h.setAttribute("role", "presentation");
      itens.push(h);
      mesAnterior = ym;
    }
    itens.push(galeria ? ficha(x) : cartao(x));
  }
  el.lista.replaceChildren(...itens);
  if (!r.length) {
    el.lista.appendChild(criar("li", "vazio",
      estado.so.has("favoritas") && !estado.favoritas.size
        ? "Você ainda não salvou nenhuma favorita. Toque na ☆ de uma prova para salvar."
        : galeria ? "Nenhuma prova com foto com esses filtros."
          : "Nenhuma prova com esses filtros. Tente outro mês, outra distância ou um raio maior."));
  } else if (r.length > mostrar.length) {
    const li = criar("li", "vazio");
    const faltam = r.length - mostrar.length;
    const b = criar("button", "botao secundario", `Mostrar mais ${Math.min(POR_PAGINA, faltam)} (faltam ${inteiro.format(faltam)})`);
    b.type = "button";
    b.addEventListener("click", () => { estado.mostrando += POR_PAGINA; desenhar(); });
    li.appendChild(b);
    el.lista.appendChild(li);
  }
}
function mudou() { estado.mostrando = POR_PAGINA; desenhar(); }

function atualizarNumeros() {
  const base = futuras();
  const [ini, fim] = fimDeSemana();
  const itens = [
    [inteiro.format(base.length), "provas"],
    [String(new Set(base.map((p) => p.uf)).size), "estados"],
    [inteiro.format(base.filter((p) => p.data >= ini && p.data <= fim).length), "neste fim de semana"],
    [inteiro.format(base.filter((p) => fotosDa(p).length).length), "com foto"],
  ];
  if (estado.favoritas.size) itens.push([String(estado.favoritas.size), "favoritas"]);
  el.numeros.replaceChildren(...itens.map(([n, t]) => {
    const li = criar("li");
    li.append(criar("strong", "", n), document.createTextNode(" " + t));
    return li;
  }));
}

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
  el.msg.textContent = "Pedindo sua localização…";
  navigator.geolocation.getCurrentPosition((pos) => {
    estado.minhaPos = { lat: pos.coords.latitude, lon: pos.coords.longitude };
    el.perto.setAttribute("aria-pressed", "true");
    el.raioRotulo.hidden = false;
    el.ordem.querySelector('[value="distancia"]').hidden = false;
    el.ordem.value = "distancia";
    el.msg.textContent = "Mostrando provas perto de você. Toque de novo para desligar.";
    mudou();
  }, (err) => {
    desligarPerto(err.code === 1
      ? "Sem permissão de localização. Use os filtros de estado e cidade."
      : "Não consegui descobrir sua localização. Use os filtros de estado e cidade.");
  }, { enableHighAccuracy: false, timeout: 15000, maximumAge: 600000 });
});

// ---------- eventos ----------
el.uf.addEventListener("change", () => { el.cidade.value = ""; atualizarOpcoes(); mudou(); });
el.cidade.addEventListener("change", mudou);
el.mes.addEventListener("change", () => {
  if (el.mes.value && estado.quando) { estado.quando = ""; marcarChips(el.quando, "quando", new Set()); }
  mudou();
});
let esperaBusca;
el.busca.addEventListener("input", () => { clearTimeout(esperaBusca); esperaBusca = setTimeout(mudou, 150); });
el.raio.addEventListener("change", mudou);
el.ordem.addEventListener("change", mudou);
el.valor.addEventListener("change", mudou);
function alternar(conjunto, container, attr) {
  container.addEventListener("click", (ev) => {
    const b = ev.target.closest(`button[data-${attr}]`);
    if (!b) return;
    const v = b.dataset[attr];
    if (conjunto.has(v)) conjunto.delete(v); else conjunto.add(v);
    marcarChips(container, attr, conjunto);
    mudou();
  });
}
alternar(estado.faixas, el.dist, "faixa");
alternar(estado.so, el.so, "so");
alternar(estado.tipos, el.tipo, "tipo");
el.quando.addEventListener("click", (ev) => {
  const b = ev.target.closest("button[data-quando]");
  if (!b) return;
  estado.quando = estado.quando === b.dataset.quando ? "" : b.dataset.quando;
  if (estado.quando) el.mes.value = "";
  marcarChips(el.quando, "quando", new Set([estado.quando]));
  mudou();
});
document.querySelectorAll(".vista").forEach((b) => b.addEventListener("click", () => {
  estado.vista = b.dataset.vista;
  document.querySelectorAll(".vista").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
  mudou();
}));
el.limpar.addEventListener("click", () => {
  el.uf.value = ""; el.cidade.value = ""; el.mes.value = ""; el.busca.value = ""; el.valor.value = "";
  el.ordem.value = "data";
  estado.faixas.clear(); estado.so.clear(); estado.tipos.clear(); estado.quando = "";
  marcarChips(el.dist, "faixa", estado.faixas);
  marcarChips(el.so, "so", estado.so);
  marcarChips(el.tipo, "tipo", estado.tipos);
  marcarChips(el.quando, "quando", new Set());
  desligarPerto("");
  atualizarOpcoes();
  mudou();
});
el.btnFiltros.addEventListener("click", () => {
  const aberto = el.painel.classList.toggle("aberto");
  el.btnFiltros.setAttribute("aria-expanded", String(aberto));
});
window.addEventListener("scroll", () => { el.topo.hidden = window.scrollY < 900; }, { passive: true });
el.topo.addEventListener("click", () => window.scrollTo({ top: 0 }));

// ---------- início ----------
function aplicarEndereco() {
  const f = lerEndereco();
  atualizarOpcoes(); // primeiro cria as opções de estado e mês
  el.uf.value = f.uf;
  atualizarOpcoes(); // depois as cidades do estado escolhido
  el.cidade.value = f.cidade;
  el.mes.value = f.mes;
  el.busca.value = f.busca;
  if ([...el.valor.options].some((o) => o.value === f.valor)) el.valor.value = f.valor;
  if (f.ordem === "preco") el.ordem.value = "preco";
  estado.quando = ["fds", "7", "30"].includes(f.quando) ? f.quando : "";
  f.faixas.forEach((x) => estado.faixas.add(x));
  f.so.forEach((x) => estado.so.add(x));
  f.tipos.forEach((x) => estado.tipos.add(x));
  estado.vista = f.vista === "galeria" ? "galeria" : "lista";
  document.querySelectorAll(".vista").forEach((x) =>
    x.setAttribute("aria-pressed", String(x.dataset.vista === estado.vista)));
  marcarChips(el.dist, "faixa", estado.faixas);
  marcarChips(el.so, "so", estado.so);
  marcarChips(el.tipo, "tipo", estado.tipos);
  marcarChips(el.quando, "quando", new Set([estado.quando]));
}

fetch("dados/corridas.json", { cache: "no-cache" })
  .then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
  .then((dados) => {
    estado.provas = Array.isArray(dados.provas) ? dados.provas : [];
    for (const p of estado.provas) { // prepara uma vez o texto de busca e os tipos
      p._busca = semAcento(`${p.nome} ${p.cidade} ${p.uf} ${p.organizador || ""}`);
      tiposDa(p);
    }
    cacheFuturas = { dia: "", lista: [] };
    const dt = new Date(dados.coletado_em);
    el.coleta.textContent = isNaN(dt) ? "" :
      "Atualizado em " + dt.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) +
      ".";
    const fonte = linkSeguro(dados.fonte && dados.fonte.url, true);
    if (fonte) $("fonte").href = fonte;
    const c = dados.cobertura;
    if (c && dados.total) {
      const pct = (n) => `${Math.round((100 * n) / dados.total)}%`;
      el.cobertura.textContent = `${inteiro.format(dados.total)} provas: ` +
        `${pct(c.com_valor)} com valor e ${pct(c.com_kit)} com kit.`;
    }
    criarChipsTipo();
    aplicarEndereco();
    atualizarNumeros();
    desenhar();
  })
  .catch(() => {
    el.coleta.textContent = "";
    el.contagem.textContent = "Não consegui carregar os dados das provas. Tente recarregar a página.";
  });
