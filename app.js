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
const reais = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

const $ = (id) => document.getElementById(id);
const el = {
  uf: $("f-uf"), cidade: $("f-cidade"), mes: $("f-mes"), busca: $("f-busca"),
  dist: $("f-dist"), quando: $("f-quando"), so: $("f-so"), valor: $("f-valor"),
  perto: $("btn-perto"), raio: $("f-raio"),
  raioRotulo: $("raio-rotulo"), ordem: $("f-ordem"), ordemRotulo: $("ordem-rotulo"),
  msg: $("perto-msg"), limpar: $("btn-limpar"), contagem: $("contagem"),
  lista: $("lista"), coleta: $("coleta"), tema: $("tema"),
};

const estado = {
  provas: [], faixas: new Set(), so: new Set(), quando: "",
  minhaPos: null, mostrarTudo: false, favoritas: new Set(),
};

const semAcento = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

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

// ---------- utilidades ----------
const p2 = (n) => String(n).padStart(2, "0");
function isoLocal(d) { return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; }
function hojeISO() { return isoLocal(new Date()); }
function somarDias(iso, n) {
  const [a, m, d] = iso.split("-").map(Number);
  return isoLocal(new Date(a, m - 1, d + n));
}
function fimDeSemana() {
  // de hoje (se já for fim de semana) ou do próximo sábado até domingo
  const hoje = new Date();
  const dia = hoje.getDay();
  if (dia === 0) return [hojeISO(), hojeISO()];
  const sabado = somarDias(hojeISO(), 6 - dia);
  return [sabado, somarDias(sabado, 1)];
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
function textoPreco(p) {
  if (p.preco_min == null) return "";
  if (p.preco_max != null && p.preco_max !== p.preco_min) {
    return `${reais.format(p.preco_min)} a ${reais.format(p.preco_max)}`;
  }
  return reais.format(p.preco_min);
}
function gratuita(p) { return p.gratuita === true || /gratuit|gr[aá]tis/i.test(p.nome); }

// ---------- endereço da página guarda os filtros ----------
function lerEndereco() {
  const q = new URLSearchParams(location.search);
  return {
    uf: q.get("uf") || "", cidade: q.get("cidade") || "", mes: q.get("mes") || "",
    busca: q.get("q") || "", valor: q.get("valor") || "", quando: q.get("quando") || "",
    faixas: (q.get("dist") || "").split(",").filter(Boolean),
    so: (q.get("so") || "").split(",").filter(Boolean),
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
  if (estado.so.size) q.set("so", [...estado.so].join(","));
  const novo = location.pathname + (q.toString() ? "?" + q : "");
  if (novo !== location.pathname + location.search) history.replaceState(null, "", novo);
}
function marcarChips(container, attr, ativos) {
  container.querySelectorAll(`button[data-${attr}]`).forEach((b) =>
    b.setAttribute("aria-pressed", String(ativos.has(b.dataset[attr]))));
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
  const valorMax = el.valor.value === "" ? null : Number(el.valor.value);
  let ate = null, desde = null;
  if (estado.quando === "fds") [desde, ate] = fimDeSemana();
  else if (estado.quando === "30") ate = somarDias(hojeISO(), 30);
  let r = futuras().filter((p) => {
    if (uf && p.uf !== uf) return false;
    if (cidade && p.cidade !== cidade) return false;
    if (mes && p.data.slice(0, 7) !== mes) return false;
    if (desde && p.data < desde) return false;
    if (ate && p.data > ate) return false;
    if (estado.faixas.size && !p.faixas.some((f) => estado.faixas.has(f))) return false;
    if (termo && !semAcento(`${p.nome} ${p.cidade} ${p.organizador || ""}`).includes(termo)) return false;
    if (estado.so.has("medalha") && !p.medalha_foto) return false;
    if (estado.so.has("valor") && p.preco_min == null) return false;
    if (estado.so.has("abertas") && p.encerradas) return false;
    if (estado.so.has("favoritas") && !estado.favoritas.has(p.id)) return false;
    if (valorMax !== null) {
      if (valorMax === 0) { if (!(gratuita(p) || p.preco_min === 0)) return false; }
      else if (p.preco_min == null || p.preco_min > valorMax) return false;
    }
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

// ---------- ações dos cartões ----------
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
    link ? `URL:${link}` : "", "END:VEVENT", "END:VCALENDAR",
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
  const texto = `${p.nome} – ${d} de ${MESES[m - 1]}, ${p.cidade}/${p.uf}`;
  try {
    if (navigator.share) { await navigator.share({ title: p.nome, text: texto, url }); return; }
    await navigator.clipboard.writeText(`${texto}\n${url}`);
    botao.textContent = "Copiado!";
    setTimeout(() => { botao.textContent = "Compartilhar"; }, 1800);
  } catch (e) { /* cancelado */ }
}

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
function botaoAcao(texto, rotulo, acao) {
  const b = criar("button", "acao", texto);
  b.type = "button";
  if (rotulo) b.setAttribute("aria-label", rotulo);
  b.addEventListener("click", acao);
  return b;
}
function cartao({ p, km }) {
  const { m, d, sem } = partesData(p.data);
  const li = criar("li", "cartao");
  const bloco = criar("div", "data-bloco");
  bloco.append(criar("div", "data-dia", String(d)), criar("div", "data-mes", MESES[m - 1].slice(0, 3)),
    criar("div", "data-sem", SEMANA[sem]));

  const corpo = criar("div", "prova");
  const titulo = criar("div", "titulo-linha");
  titulo.appendChild(criar("h2", "", p.nome));
  const fav = estado.favoritas.has(p.id);
  const estrela = botaoAcao(fav ? "★" : "☆", fav ? "Tirar das favoritas" : "Salvar nas favoritas", () => {
    if (estado.favoritas.has(p.id)) estado.favoritas.delete(p.id); else estado.favoritas.add(p.id);
    salvarFavoritas();
    const agora = estado.favoritas.has(p.id);
    estrela.textContent = agora ? "★" : "☆";
    estrela.setAttribute("aria-label", agora ? "Tirar das favoritas" : "Salvar nas favoritas");
    estrela.setAttribute("aria-pressed", String(agora));
    if (estado.so.has("favoritas")) desenhar();
  });
  estrela.classList.add("estrela");
  estrela.setAttribute("aria-pressed", String(fav));
  titulo.appendChild(estrela);
  corpo.appendChild(titulo);

  let local = `${p.cidade} – ${p.uf}`;
  if (km !== null) local += ` · a ${Math.round(km)} km de você`;
  corpo.appendChild(criar("div", "local", local));
  if (p.largada || p.horario) {
    const linha = criar("div", "detalhe");
    const partes = [];
    if (p.largada) partes.push(`Largada: ${p.largada}`);
    if (p.horario) partes.push(`às ${p.horario}`);
    linha.appendChild(document.createTextNode(partes.join(" ") + " "));
    if (p.largada) {
      const q = encodeURIComponent(`${p.largada}, ${p.cidade} - ${p.uf}`);
      linha.appendChild(linkExterno(`https://www.google.com/maps/search/?api=1&query=${q}`, "mapa", "ver no mapa ↗"));
    }
    corpo.appendChild(linha);
  }
  if (p.organizador) corpo.appendChild(criar("div", "detalhe", `Organização: ${p.organizador}`));

  const et = criar("div", "etiquetas");
  if (p.faixas.length && p.faixas[0] !== "outras") {
    for (const f of p.faixas) et.appendChild(criar("span", "etiqueta destaque", f));
  }
  const dist = (p.distancias || "").trim();
  et.appendChild(criar("span", "etiqueta", dist || "distância não informada"));
  const preco = textoPreco(p);
  if (preco) et.appendChild(criar("span", "etiqueta preco", preco));
  else if (gratuita(p)) et.appendChild(criar("span", "etiqueta preco", "Gratuita"));
  if (p.encerradas) et.appendChild(criar("span", "etiqueta encerrada", "Inscrições encerradas"));
  corpo.appendChild(et);

  if (p.kit && p.kit.length) {
    const kit = criar("div", "kit");
    kit.appendChild(criar("span", "kit-rotulo", "Citado na página da inscrição: "));
    kit.appendChild(document.createTextNode(p.kit.join(" · ")));
    corpo.appendChild(kit);
  }

  const acoes = criar("div", "acoes");
  const site = linkSeguro(p.site);
  if (site) acoes.appendChild(linkExterno(site, "ver principal", "Inscrição / site do evento ↗"));
  const pag = linkSeguro(p.link, true);
  if (pag) acoes.appendChild(linkExterno(pag, "ver", site ? "Detalhes no CorridasBR ↗" : "Ver página da prova ↗"));
  acoes.appendChild(botaoAcao("Adicionar à agenda", null, () => baixarAgenda(p)));
  const comp = botaoAcao("Compartilhar", null, () => compartilhar(p, comp));
  acoes.appendChild(comp);
  corpo.appendChild(acoes);

  li.append(bloco, corpo);

  const foto = linkSeguro(p.medalha_foto, true);
  if (foto) {
    li.classList.add("com-foto");
    const fig = criar("figure", "medalha");
    const img = document.createElement("img");
    img.src = foto;
    img.alt = `Medalha da prova ${p.nome}`;
    img.loading = "lazy";
    img.decoding = "async";
    img.referrerPolicy = "no-referrer";
    img.addEventListener("error", () => { fig.remove(); li.classList.remove("com-foto"); });
    const ir = linkExterno(site || foto, "", "");
    ir.setAttribute("aria-label", "Abrir a página da medalha no site do organizador");
    ir.appendChild(img);
    fig.append(ir, criar("figcaption", "", "Medalha · foto do site do organizador"));
    li.appendChild(fig);
  }
  return li;
}
function desenhar() {
  gravarEndereco();
  const r = filtrar();
  const mostrar = estado.mostrarTudo ? r : r.slice(0, LIMITE_INICIAL);
  el.contagem.textContent = r.length === 1 ? "1 prova encontrada" : `${r.length} provas encontradas`;
  const itens = [];
  let mesAnterior = "";
  const porData = !(estado.minhaPos && el.ordem.value === "distancia");
  for (const x of mostrar) {
    const ym = x.p.data.slice(0, 7);
    if (porData && ym !== mesAnterior) {
      const [a, m] = ym.split("-").map(Number);
      const h = criar("li", "mes-titulo", `${MESES[m - 1]} de ${a}`);
      h.setAttribute("role", "presentation");
      itens.push(h);
      mesAnterior = ym;
    }
    itens.push(cartao(x));
  }
  el.lista.replaceChildren(...itens);
  if (!r.length) {
    el.lista.appendChild(criar("li", "vazio",
      estado.so.has("favoritas") && !estado.favoritas.size
        ? "Você ainda não salvou nenhuma favorita. Toque na ☆ de uma prova para salvar."
        : "Nenhuma prova com esses filtros. Tente outro mês, outra distância ou um raio maior."));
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
el.mes.addEventListener("change", () => {
  if (el.mes.value && estado.quando) { estado.quando = ""; marcarChips(el.quando, "quando", new Set()); }
  mudou();
});
el.busca.addEventListener("input", mudou);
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
el.quando.addEventListener("click", (ev) => {
  const b = ev.target.closest("button[data-quando]");
  if (!b) return;
  estado.quando = estado.quando === b.dataset.quando ? "" : b.dataset.quando;
  if (estado.quando) el.mes.value = "";
  marcarChips(el.quando, "quando", new Set([estado.quando]));
  mudou();
});
el.limpar.addEventListener("click", () => {
  el.uf.value = ""; el.cidade.value = ""; el.mes.value = ""; el.busca.value = ""; el.valor.value = "";
  estado.faixas.clear(); estado.so.clear(); estado.quando = "";
  marcarChips(el.dist, "faixa", estado.faixas);
  marcarChips(el.so, "so", estado.so);
  marcarChips(el.quando, "quando", new Set());
  desligarPerto("");
  atualizarOpcoes();
  mudou();
});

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
  estado.quando = ["fds", "30"].includes(f.quando) ? f.quando : "";
  f.faixas.forEach((x) => estado.faixas.add(x));
  f.so.forEach((x) => estado.so.add(x));
  marcarChips(el.dist, "faixa", estado.faixas);
  marcarChips(el.so, "so", estado.so);
  marcarChips(el.quando, "quando", new Set([estado.quando]));
}

fetch("dados/corridas.json", { cache: "no-cache" })
  .then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
  .then((dados) => {
    estado.provas = Array.isArray(dados.provas) ? dados.provas : [];
    const dt = new Date(dados.coletado_em);
    el.coleta.textContent = isNaN(dt) ? "" :
      "Dados coletados em " + dt.toLocaleString("pt-BR", { dateStyle: "long", timeStyle: "short" }) + ".";
    const fonte = linkSeguro(dados.fonte && dados.fonte.url, true);
    if (fonte) $("fonte").href = fonte;
    const fotos = estado.provas.filter((p) => p.medalha_foto).length;
    const btnMedalha = el.so.querySelector('[data-so="medalha"]');
    if (btnMedalha) btnMedalha.textContent = `🏅 Com foto da medalha (${fotos})`;
    aplicarEndereco();
    desenhar();
  })
  .catch(() => {
    el.coleta.textContent = "";
    el.contagem.textContent = "Não consegui carregar os dados das provas. Tente recarregar a página.";
  });
