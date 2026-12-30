"use strict";
// Entende o que a pessoa escreve: "meia curitiba março", "10k campinas", "maratona sp".
// Só funções puras (sem tela), para poder testar sozinho.
(function (raiz) {
  const norm = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const palavras = (s) => norm(s).replace(/(\d)\s*(?:km|k)\b/g, "$1k").split(/[^a-z0-9,.]+/).filter(Boolean);
  // palavras que não ajudam a achar nada
  const VAZIAS = new Set(["de", "do", "da", "dos", "das", "em", "no", "na", "nos", "nas", "e", "a", "o", "as", "os",
    "com", "para", "pra", "por", "corrida", "corridas", "prova", "provas", "rua", "perto", "proximas", "proxima"]);
  const MESES = ["janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  const UFS = {
    ac: "acre", al: "alagoas", am: "amazonas", ap: "amapa", ba: "bahia", ce: "ceara", df: "distrito federal",
    es: "espirito santo", go: "goias", ma: "maranhao", mg: "minas gerais", ms: "mato grosso do sul", mt: "mato grosso",
    pa: "para", pb: "paraiba", pe: "pernambuco", pi: "piaui", pr: "parana", rj: "rio de janeiro", rn: "rio grande do norte",
    ro: "rondonia", rr: "roraima", rs: "rio grande do sul", sc: "santa catarina", se: "sergipe", sp: "sao paulo", to: "tocantins",
  };
  const APELIDOS = {
    rio: ["rio de janeiro", "RJ"], bh: ["belo horizonte", "MG"], sampa: ["sao paulo", "SP"], poa: ["porto alegre", "RS"],
    floripa: ["florianopolis", "SC"], bsb: ["brasilia", "DF"], cwb: ["curitiba", "PR"], ssa: ["salvador", "BA"],
    jampa: ["joao pessoa", "PB"], bc: ["balneario camboriu", "SC"], sjc: ["sao jose dos campos", "SP"],
    minas: [null, "MG"],
  };
  const TIPOS = {
    trail: "trail", trilha: "trail", trilhas: "trail", montanha: "trail", noturna: "noturna", noturnas: "noturna",
    kids: "kids", infantil: "kids", caminhada: "caminhada", caminhadas: "caminhada", ultra: "ultra", ultramaratona: "ultra",
    revezamento: "revezamento", feminina: "feminina", pet: "pet",
  };

  function faixaDe(km) {
    if (km >= 3 && km <= 6.5) return "5K";
    if (km >= 8 && km <= 12) return "10K";
    if (km >= 20 && km <= 22) return "21K";
    if (km >= 41 && km <= 43) return "42K";
    return null;
  }

  // cidades: [[nome, UF, lat, lon, quantas provas], ...]
  function indice(cidades) {
    const porNome = new Map();
    const lista = cidades.map(([nome, uf, lat, lon, n = 0]) => ({ nome, uf, lat, lon, n, chave: norm(nome).replace(/[^a-z0-9]+/g, " ").trim() }));
    for (const c of lista) {
      if (!porNome.has(c.chave)) porNome.set(c.chave, []);
      porNome.get(c.chave).push(c);
    }
    for (const l of porNome.values()) l.sort((a, b) => b.n - a.n);
    return { lista, porNome };
  }

  function interpretar(texto, ind, hoje) {
    let t = palavras(texto);
    const r = { lugar: null, faixas: [], tipos: [], mes: "", quando: "", gratis: false, texto: "" };
    const tirar = (i, n) => t.splice(i, n, null);

    // 1) lugar: cidade (nome mais comprido primeiro), depois estado
    const achar = (teste) => {
      for (let n = 5; n >= 1; n--) {
        for (let i = 0; i + n <= t.length; i++) {
          const parte = t.slice(i, i + n);
          if (parte.includes(null)) continue;
          const v = teste(parte.join(" "), n);
          if (v) { tirar(i, n); return v; }
        }
      }
      return null;
    };
    const estado = (s, n) => (n === 1 && UFS[s] && s !== "se" && s !== "para" ? s.toUpperCase()
      : s === "para" ? null : (Object.entries(UFS).find(([, nome]) => nome === s) || [""])[0].toUpperCase() || null);
    // sigla do estado escrita junto ("campinas sp") escolhe a cidade certa quando há duas iguais
    const sigla = t.filter((w) => UFS[w] && w !== "se" && w !== "para").map((w) => w.toUpperCase()).pop() || null;
    // "rio grande do sul" é o estado, não a cidade de Rio Grande
    const ufComprida = achar((s) => (/^(rio grande do (sul|norte)|mato grosso do sul)$/.test(s) ? estado(s, 4) : null));
    const cidade = ufComprida ? null : achar((s, n) => {
      if (n === 1 && APELIDOS[s] && APELIDOS[s][0]) {
        const [nome, uf] = APELIDOS[s];
        return (ind.porNome.get(nome) || []).find((c) => c.uf === uf);
      }
      const l = ind.porNome.get(s);
      if (!l || (n === 1 && (VAZIAS.has(s) || TIPOS[s] || MESES.includes(s)))) return null;
      const c = (sigla && l.find((x) => x.uf === sigla)) || l[0];
      if (!c.n && Object.values(UFS).includes(s)) return null; // "mato grosso", "paraiba"...
      // nome comum que também é cidade sem prova ("esperança", "saúde"): só vale sozinho ou com a sigla
      return c.n || c.uf === sigla || t.length === n ? c : null;
    });
    const uf = ufComprida || achar((s, n) => (n === 1 && s === "minas" ? "MG" : estado(s, n)));
    if (cidade) r.lugar = { tipo: "cidade", cidade: cidade.nome, uf: cidade.uf, lat: cidade.lat, lon: cidade.lon };
    else if (uf) r.lugar = { tipo: "uf", uf };

    // 2) quando
    const junto = () => t.map((w) => w || "|").join(" ");
    let m = junto().match(/\b(fim|final|fins) de semana\b/);
    if (m) {
      const i = junto().slice(0, m.index).split(" ").filter(Boolean).length;
      tirar(i, 3);
      r.quando = "fds";
    }
    t = t.map((w) => {
      if (!w) return w;
      if (w === "fds") { r.quando = "fds"; return null; }
      const i = MESES.indexOf(w);
      if (i >= 0) {
        const [a, mm] = hoje.split("-").map(Number);
        r.mes = `${i + 1 < mm ? a + 1 : a}-${String(i + 1).padStart(2, "0")}`;
        return null;
      }
      return w;
    });

    // 3) distância e tipo
    for (let i = 0; i < t.length; i++) {
      const w = t[i];
      if (!w) continue;
      const km = w.match(/^(\d+(?:[.,]\d+)?)k$/);
      const f = km && faixaDe(Number(km[1].replace(",", ".")));
      if (f) { r.faixas.push(f); t[i] = null; }
      else if (w === "meia" || w === "meias") {
        r.faixas.push("21K");
        t[i] = null;
        if (/^maratonas?$/.test(t[i + 1] || "")) t[i + 1] = null;
      } else if (/^maratonas?$/.test(w)) { r.faixas.push("42K"); t[i] = null; }
      else if (w === "ironman" || w === "70.3") { r.faixas.push("ironman"); t[i] = null; }
      else if (/^(tria(?:tlo|tlon|thlon|tlos)|dua(?:tlo|thlon)|aqua(?:tlo|thlon)|natacao|bike|ciclismo)$/.test(w)) { r.faixas.push("triatlo"); t[i] = null; }
      else if (TIPOS[w]) { r.tipos.push(TIPOS[w]); t[i] = null; }
      else if (/^(gratis|gratuitas?|gratuitos?)$/.test(w)) { r.gratis = true; t[i] = null; }
    }
    r.faixas = [...new Set(r.faixas)];
    r.tipos = [...new Set(r.tipos)];
    r.texto = t.filter((w) => w && !VAZIAS.has(w) && !/^20\d\d$/.test(w)).join(" ");
    return r;
  }
  const partes = (r) => (r.lugar ? 1 : 0) + r.faixas.length + r.tipos.length + (r.mes ? 1 : 0) + (r.quando ? 1 : 0) + (r.gratis ? 1 : 0);

  // cada palavra precisa ser o começo de alguma palavra da prova
  function bate(textoNorm, termos) { return termos.every((w) => textoNorm.includes(" " + w)); }
  function termosDe(texto) {
    const todas = palavras(texto), uteis = todas.filter((w) => !VAZIAS.has(w));
    return uteis.length ? uteis : todas;
  }

  // erro de digitação: troca a palavra por uma conhecida, a no máximo 1 letra (2 nas longas)
  function distancia(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let antes2 = null, antes = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const linha = [i];
      let menor = i;
      for (let j = 1; j <= b.length; j++) {
        const custo = a[i - 1] === b[j - 1] ? 0 : 1;
        let v = Math.min(antes[j] + 1, linha[j - 1] + 1, antes[j - 1] + custo);
        if (antes2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, antes2[j - 2] + 1);
        linha[j] = v;
        if (v < menor) menor = v;
      }
      if (menor > max) return max + 1;
      antes2 = antes;
      antes = linha;
    }
    return antes[b.length];
  }
  // vocabulario: Map palavra -> quantas vezes aparece
  function corrigir(texto, vocabulario) {
    const lista = [...vocabulario.keys()];
    let mudou = false;
    const novo = palavras(texto).map((w) => {
      if (w.length < 4 || /\d/.test(w) || VAZIAS.has(w) || lista.some((v) => v.startsWith(w))) return w;
      const max = w.length >= 8 ? 2 : 1;
      let melhor = null, nota = max + 1;
      for (const v of lista) {
        if (v.length < 4 || v[0] !== w[0]) continue;
        const d = distancia(w, v, max);
        if (d < nota || (d === nota && d <= max && vocabulario.get(v) > vocabulario.get(melhor))) { nota = d; melhor = v; }
      }
      if (melhor) mudou = true;
      return melhor || w;
    });
    return mudou ? novo.join(" ") : null;
  }

  // cidades que começam com o que foi digitado (qualquer palavra do nome)
  function cidadesCom(texto, ind, limite) {
    const q = norm(texto).replace(/[^a-z0-9]+/g, " ").trim();
    if (q.length < 2) return [];
    const m = q.match(/^(.*\S) ([a-z]{2})$/), uf = m && UFS[m[2]] ? m[2].toUpperCase() : null;
    const nota = (c) => {
      const alvo = uf && c.uf === uf && c.chave.startsWith(m[1]) ? m[1] : q;
      if (!(" " + c.chave).includes(" " + alvo)) return -1;
      return (c.chave === alvo ? 1000 : 0) + (c.chave.startsWith(alvo) ? 100 : 0) + Math.min(c.n, 99);
    };
    return ind.lista.map((c) => [nota(c), c]).filter(([n]) => n >= 0)
      .sort((a, b) => b[0] - a[0] || a[1].nome.length - b[1].nome.length).slice(0, limite).map(([, c]) => c);
  }
  function estadosCom(texto) {
    const q = norm(texto).trim();
    if (q.length < 2) return [];
    return Object.entries(UFS).filter(([s, nome]) => s === q || nome.startsWith(q)).map(([s]) => s.toUpperCase());
  }

  // Confere se uma publicação fala mesmo da prova (o Google devolve muita coisa parecida).
  const LIGA = new Set("a o as os e de da do das dos em no na nos nas com para por ao".split(" "));
  const COMUM = new Set("corrida corridas maratona meia circuito night run running race etapa edicao caminhada rustica pedestre noturna trail kids desafio prova treinao natal sao santo santa series shopping cross country volta festival internacional municipal cidade anos rua solidaria km 5k 10k 21k 42k".split(" "));
  function criarConferencia(provas) {
    const limpo = (s) => norm(s || "").replace(/&/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
    const base = (nome) => limpo(String(nome).replace(/\d+\s*[ªºa°]?\s*(edi[çc][ãa]o|etapa)/gi, " ").replace(/^\s*\d+\s*[ªº°]\s*/, "")).split(" ").filter((w) => w && !/^20\d\d$/.test(w));
    const raiz = (w) => (w.length > 4 ? w.replace(/s$/, "") : w);
    const freq = new Map(), nomes = provas.map((q) => {
      const b = base(q.nome);
      for (const w of new Set(b.map(raiz))) freq.set(w, (freq.get(w) || 0) + 1);
      return [b.join(""), q.cidade];
    });
    return (p, texto) => {
      const t = limpo(texto), junto = t.replace(/ /g, ""), tem = new Set(t.split(" ").map(raiz)), b = base(p.nome), frase = b.join("");
      const cidade = limpo(p.cidade).replace(/ /g, ""), naCidade = junto.includes(cidade);
      const fortes = [...new Set(b.filter((w) => !LIGA.has(w) && !COMUM.has(w) && w.length > 3).map(raiz))];
      const soCidade = fortes.every((w) => cidade.includes(w)); // "Corrida de Itaguara": o nome não ajuda além da cidade
      // nome igual (ou contido) em prova de outra cidade: só vale se a publicação citar a cidade
      const repetido = !fortes.length || nomes.some(([n, c]) => c !== p.cidade && n.includes(frase));
      if (frase.length > 5 && junto.includes(frase)) return !repetido || naCidade;
      const nucleo = b.filter((w) => !LIGA.has(w)).join("");
      if (nucleo.length > 7 && fortes.length && t.split(" ").filter((w) => !LIGA.has(w)).join("").includes(nucleo)) return !repetido || naCidade;
      if (!fortes.length || soCidade) return false;
      const achadas = fortes.filter((w) => tem.has(w));
      const rara = fortes.reduce((a, w) => ((freq.get(w) || 0) < (freq.get(a) || 0) ? w : a));
      if (fortes.length === 1) return rara.length > 5 && tem.has(rara) && naCidade;
      return tem.has(rara) && achadas.length / fortes.length >= 0.66 && (!repetido || naCidade);
    };
  }

  const api = { norm, palavras, indice, interpretar, partes, bate, termosDe, corrigir, cidadesCom, estadosCom, faixaDe, criarConferencia };
  if (typeof module !== "undefined") module.exports = api; else raiz.Busca = api;
})(this);
