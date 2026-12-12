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
const LIMITE_INICIAL = 60;

const $ = (id) => document.getElementById(id);
const el = {
  uf: $("f-uf"), cidade: $("f-cidade"), mes: $("f-mes"), busca: $("f-busca"),
  dist: $("f-dist"), perto: $("btn-perto"), raio: $("f-raio"),
  raioRotulo: $("raio-rotulo"), ordem: $("f-ordem"), ordemRotulo: $("ordem-rotulo"),
  msg: $("perto-msg"), limpar: $("btn-limpar"), contagem: $("contagem"),
  lista: $("lista"), coleta: $("coleta"), tema: $("tema"),
};

const estado = { provas: [], faixas: new Set(), minhaPos: null, mostrarTudo: false };

const semAcento = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// ---------- tema ----------
function aplicarTema(t) {
  if (t) document.documentElement.setAttribute("data-tema", t);
  else document.documentElement.removeAttribute("data-tema");
}
try { aplicarTema(localStorage.getItem("tema")); } catch (e) { /* sem armazenamento */ }
el.tema.addEventListener("click", () => {
  const atualEscuro = document.documentElement.getAttribute("data-tema") === "escuro" ||
    (!document.documentElement.getAttribute("data-tema") &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);
  const novo = atualEscuro ? "claro" : "escuro";
  aplicarTema(novo);
  try { localStorage.setItem("tema", novo); } catch (e) { /* ignora */ }
});

// ---------- utilidades ----------
function hojeISO() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function partesData(iso) {
  const [a, m, d] = iso.split("-").map(Number);
  return { a, m, d, sem: new Date(a, m - 1, d).getDay() };
}
function distanciaKm(lat1, lon1, lat2, lon2) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
  const x = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
function linkSeguro(url) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" ? u.href : null;
  } catch (e) { return null; }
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

// ---------- filtros ----------
function futuras() {
  const hoje = hojeISO();
  return estado.provas.filter((p) => p.data >= hoje);
}
function atualizarOpcoes() {
  const base = futuras();
  const ufs = [...new Set(base.map((p) => p.uf))].sort();
  preencher(el.uf, ufs.map((u) => [u, `${u} – ${UF_NOMES[u] || u}`]), "Todos");
  const daUf = base.filter((p) => !el.uf.value || p.uf === el.uf.value);
  const cidades = [...new Set(daUf.map((p) => p.cidade))]
    .sort((a, b) => a.localeCompare(b, "pt-BR"));
  preencher(el.cidade, cidades.map((c) => [c, c]), "Todas");
  const meses = [...new Set(base.map((p) => p.data.slice(0, 7)))].sort();
  preencher(el.mes, meses.map((ym) => {
    const [a, m] = ym.split("-").map(Number);
    return [ym, `${MESES[m - 1]} de ${a}`];
  }), "Todos");
}
function filtrar() {
  const uf = el.uf.value, cidade = el.cidade.value, mes = el.mes.value;
  const termo = semAcento(el.busca.value.trim());
  const perto = estado.minhaPos;
  const raio = Number(el.raio.value);
  let r = futuras().filter((p) => {
    if (uf && p.uf !== uf) return false;
    if (cidade && p.cidade !== cidade) return false;
    if (mes && p.data.slice(0, 7) !== mes) return false;
    if (estado.faixas.size && !p.faixas.some((f) => estado.faixas.has(f))) return false;
    if (termo && !semAcento(p.nome + " " + p.cidade).includes(termo)) return false;
    return true;
  });
  r = r.map((p) => {
    const km = perto && p.lat != null
      ? distanciaKm(perto.lat, perto.lon, p.lat, p.lon) : null;
    return { p, km };
  });
  if (perto) r = r.filter((x) => x.km !== null && x.km <= raio);
  if (perto && el.ordem.value === "distancia") {
    r.sort((a, b) => a.km - b.km || a.p.data.localeCompare(b.p.data));
  } else {
    r.sort((a, b) => a.p.data.localeCompare(b.p.data) || a.p.nome.localeCompare(b.p.nome, "pt-BR"));
  }
  return r;
}

// ---------- desenho ----------
function criar(tag, classe, texto) {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texto !== undefined) e.textContent = texto;
  return e;
}
function cartao({ p, km }) {
  const { m, d, sem } = partesData(p.data);
  const li = criar("li", "cartao");
  const bloco = criar("div", "data-bloco");
  bloco.append(criar("div", "data-dia", String(d)), criar("div", "data-mes", MESES[m - 1].slice(0, 3)),
    criar("div", "data-sem", SEMANA[sem]));
  const corpo = criar("div", "prova");
  corpo.appendChild(criar("h2", "", p.nome));
  let local = `${p.cidade} – ${p.uf}`;
  if (km !== null) local += ` · a ${Math.round(km)} km de você`;
  corpo.appendChild(criar("div", "local", local));
  const et = criar("div", "etiquetas");
  const dist = (p.distancias || "").trim();
  if (p.faixas.length && p.faixas[0] !== "outras") {
    for (const f of p.faixas) et.appendChild(criar("span", "etiqueta destaque", f));
  }
  if (dist) et.appendChild(criar("span", "etiqueta", dist));
  else et.appendChild(criar("span", "etiqueta", "distância não informada"));
  corpo.appendChild(et);
  const href = linkSeguro(p.link);
  if (href) {
    const a = criar("a", "ver", "Ver página da prova ↗");
    a.href = href;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    corpo.appendChild(a);
  }
  li.append(bloco, corpo);
  return li;
}
function desenhar() {
  const r = filtrar();
  const mostrar = estado.mostrarTudo ? r : r.slice(0, LIMITE_INICIAL);
  el.contagem.textContent = r.length === 1 ? "1 prova encontrada" : `${r.length} provas encontradas`;
  el.lista.replaceChildren(...mostrar.map(cartao));
  if (!r.length) {
    el.lista.appendChild(criar("li", "vazio",
      "Nenhuma prova com esses filtros. Tente outro mês, outra distância ou um raio maior."));
  } else if (r.length > mostrar.length) {
    const li = criar("li", "vazio");
    const b = criar("button", "botao secundario", `Mostrar as outras ${r.length - mostrar.length}`);
    b.type = "button";
    b.addEventListener("click", () => { estado.mostrarTudo = true; desenhar(); });
    li.appendChild(b);
    el.lista.appendChild(li);
  }
}
function mudou() { estado.mostrarTudo = false; desenhar(); }

// ---------- perto de mim ----------
function desligarPerto(mensagem) {
  estado.minhaPos = null;
  el.perto.setAttribute("aria-pressed", "false");
  el.raioRotulo.hidden = true;
  el.ordemRotulo.hidden = true;
  el.ordem.value = "data";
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
    el.ordemRotulo.hidden = false;
    el.ordem.value = "distancia";
    el.msg.textContent = "Mostrando provas perto de você. Clique de novo para desligar.";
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
el.mes.addEventListener("change", mudou);
el.busca.addEventListener("input", mudou);
el.raio.addEventListener("change", mudou);
el.ordem.addEventListener("change", mudou);
el.dist.addEventListener("click", (ev) => {
  const b = ev.target.closest("button[data-faixa]");
  if (!b) return;
  const f = b.dataset.faixa;
  if (estado.faixas.has(f)) estado.faixas.delete(f); else estado.faixas.add(f);
  b.setAttribute("aria-pressed", String(estado.faixas.has(f)));
  mudou();
});
el.limpar.addEventListener("click", () => {
  el.uf.value = ""; el.cidade.value = ""; el.mes.value = ""; el.busca.value = "";
  estado.faixas.clear();
  el.dist.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", "false"));
  desligarPerto("");
  atualizarOpcoes();
  mudou();
});

// ---------- início ----------
fetch("dados/corridas.json", { cache: "no-cache" })
  .then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
  .then((dados) => {
    estado.provas = Array.isArray(dados.provas) ? dados.provas : [];
    const dt = new Date(dados.coletado_em);
    el.coleta.textContent = isNaN(dt) ? "" :
      "Dados coletados em " + dt.toLocaleString("pt-BR", { dateStyle: "long", timeStyle: "short" }) + ".";
    const fonte = linkSeguro(dados.fonte && dados.fonte.url);
    if (fonte) $("fonte").href = fonte;
    atualizarOpcoes();
    desenhar();
  })
  .catch(() => {
    el.coleta.textContent = "";
    el.contagem.textContent = "Não consegui carregar os dados das provas. Tente recarregar a página.";
  });
