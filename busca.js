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
    minas: [null, "MG"], foz: ["foz do iguacu", "PR"], jf: ["juiz de fora", "MG"], ribeirao: ["ribeirao preto", "SP"],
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

  // 5, 10, 21 e 42 têm botão; as outras valem pela distância certa ("15K")
  const DE_BOTAO = [5, 10, 21, 42];
  const exata = (km) => { const r = Math.floor(km + 0.25); return r > 0 && !DE_BOTAO.includes(r) ? r + "K" : null; };
  const soma = (iso, n) => { const [a, m, d] = iso.split("-").map(Number); return new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10); };
  const diaDaSemana = (iso) => new Date(iso + "T00:00:00Z").getUTCDay();

  // tira da frase o que fala de data e de valor: "hoje", "21/04", "próximo fim de semana", "até 100 reais"
  function dataEValor(frase, hoje, r) {
    let t = " " + frase + " ";
    const sai = (re, f) => { t = t.replace(re, (...m) => (f(m) === false ? m[0] : " ")); };
    const domingo = soma(hoje, (7 - diaDaSemana(hoje)) % 7), [ano, mes] = hoje.split("-").map(Number);
    const dia = (d, m, a) => {
      const dd = String(d).padStart(2, "0"), mm = String(m).padStart(2, "0"), faz = (x) => `${x}-${mm}-${dd}`;
      let iso = faz(a ? (a < 100 ? 2000 + a : a) : ano);
      if (!a && iso < hoje) iso = faz(ano + 1);
      const v = new Date(iso + "T00:00:00Z");
      if (isNaN(v) || v.toISOString().slice(0, 10) !== iso) return false;
      r.quando = "d" + iso;
    };
    sai(/\s(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d\d))?(?=\s)/, (m) => dia(+m[1], +m[2], m[3] && +m[3]));
    sai(new RegExp(`\\s(\\d{1,2})[ºo°]? de (${MESES.join("|")})(?: de (\\d{4}))?(?=\\s)`), (m) => dia(+m[1], MESES.indexOf(m[2]) + 1, m[3] && +m[3]));
    sai(/\s(?:proximo|outro) (?:fim|final) de semana(?=\s)/, () => { r.quando = soma(domingo, 6); });
    sai(/\s(?:n?este|n?esse) (?:fim|final) de semana(?=\s)/, () => { r.quando = "fds"; });
    sai(/\s(?:(?:proxima|n?esta|n?essa) semana|semana que vem|proximos 7 dias)(?=\s)/, () => { r.quando = "7"; });
    sai(/\sproximos 30 dias(?=\s)/, () => { r.quando = "30"; });
    sai(/\s(?:proximo mes|mes que vem)(?=\s)/, () => { r.mes = mes === 12 ? `${ano + 1}-01` : `${ano}-${String(mes + 1).padStart(2, "0")}`; });
    sai(/\sn?est?s?e mes(?=\s)/, () => { r.mes = hoje.slice(0, 7); });
    sai(/\s(hoje|amanha|sabado|domingo)(?=\s)/, ([, w]) => { r.quando = "d" + (w === "hoje" ? hoje : w === "amanha" ? soma(hoje, 1) : w === "domingo" ? domingo : soma(hoje, (13 - diaDaSemana(hoje)) % 7)); });
    sai(/\sate (r\$ ?)?(\d{1,4})(?:,00)?( reais| real)?(?=\s)/, (m) => { if (!m[1] && !m[3]) return false; r.valor = String(+m[2]); });
    return t.trim();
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
    const r = { lugar: null, faixas: [], tipos: [], mes: "", quando: "", valor: "", gratis: false, so: [], texto: "" };
    let t = palavras(dataEValor(norm(texto).replace(/\s+/g, " ").trim(), hoje, r));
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
      const n = km && Number(km[1].replace(",", ".")), f = km && (exata(n) || faixaDe(n));
      if (f) { r.faixas.push(f); t[i] = null; }
      else if (w === "meia" || w === "meias") {
        r.faixas.push("21K");
        t[i] = null;
        if (/^maratonas?$/.test(t[i + 1] || "")) t[i + 1] = null;
      } else if (/^maratonas?$/.test(w)) { r.faixas.push("42K"); t[i] = null; }
      else if (w === "ironman" || w === "70.3") { r.faixas.push("ironman"); t[i] = null; }
      else if (/^(tria(?:tlo|tlon|thlon|tlos)|dua(?:tlo|thlon)|aqua(?:tlo|thlon)|natacao|bike|ciclismo)$/.test(w)) { r.faixas.push("triatlo"); t[i] = null; }
      else if (TIPOS[w]) { r.tipos.push(TIPOS[w]); t[i] = null; }
      else if (/^medalhas?$/.test(w)) { r.so.push("medalha"); t[i] = null; if (/^(personalizad|especia|bonit|diferente)/.test(t[i + 1] || "")) t[i + 1] = null; }
      else if (/^kits?$/.test(w)) { r.so.push("kit"); t[i] = null; }
      else if (/^(gratis|gratuitas?|gratuitos?)$/.test(w)) { r.gratis = true; t[i] = null; }
    }
    r.faixas = [...new Set(r.faixas)];
    r.tipos = [...new Set(r.tipos)];
    r.texto = t.filter((w) => w && !VAZIAS.has(w) && !/^20\d\d$/.test(w) && !(w === "capital" && r.lugar)).join(" ");
    // número sozinho é distância: "42 curitiba"; "21ª" é edição
    if (!r.faixas.length && /^([35678]|1[0256]|18|21|25|30|42|50|100)$/.test(r.texto) && !/\d\s*[ªº°]/.test(texto)) { r.faixas.push(exata(+r.texto) || r.texto + "K"); r.texto = ""; }
    return r;
  }
  const partes = (r) => (r.lugar ? 1 : 0) + r.faixas.length + r.tipos.length + (r.mes ? 1 : 0) + (r.quando ? 1 : 0) + (r.gratis ? 1 : 0) + (r.valor ? 1 : 0) + r.so.length;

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

  const api = { norm, palavras, indice, interpretar, partes, bate, termosDe, corrigir, cidadesCom, estadosCom, faixaDe, exata };
  if (typeof module !== "undefined") module.exports = api; else raiz.Busca = api;
})(this);
