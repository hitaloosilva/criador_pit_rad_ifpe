/* PIT e RAD - Docentes IFPE. Aplicação estática (GitHub Pages); dados no localStorage. */
(function () {
  'use strict';

  // ---------- utilidades ----------
  const KEY = 'pitrad.v1';
  const $ = (s, el) => (el || document).querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v) => { const n = parseFloat(String(v == null ? '' : v).replace(',', '.')); return isNaN(n) ? 0 : n; };
  const r2 = (n) => Math.round(n * 100) / 100;
  const fmt = (n) => String(r2(n)).replace('.', ',');
  const uid = () => Math.random().toString(36).slice(2, 10);
  const nt = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const serialToISO = (s) => { const n = num(s); if (!n) return ''; const d = new Date(Date.UTC(1899, 11, 30) + n * 86400000); return d.toISOString().slice(0, 10); };
  const dataBR = (iso) => { if (!iso) return ''; const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; };

  const PPC = JSON.parse($('#ppc-data').textContent || '{}');
  const NORM = JSON.parse($('#norm-data').textContent || '{}');
  const CAT = NORM.anexo_i || [];
  const CATID = {};
  CAT.forEach((c) => { CATID[c.id] = c; });
  const GRUPOS = NORM.grupos || [];
  const REGIMES = ['20h', '40h', 'DE'];
  const CATEGORIAS = { apoio: 'Atividades de apoio ao ensino', pesquisa: 'Atividades de pesquisa e inovação', extensao: 'Atividades de extensão', adm: 'Atividades administrativo-pedagógicas' };

  // ---------- estado ----------
  let db = loadDb();
  let cur = db.atual || null;   // id do PIT aberto
  let view = 'inicio';
  let msgGlobal = '';
  let sugestoes = [];

  function loadDb() {
    try { const d = JSON.parse(localStorage.getItem(KEY)); if (d && d.pits) return Object.assign({ portarias: [], horario: null }, d); } catch (e) { /* ignora */ }
    return { pits: {}, portarias: [], horario: null, atual: null };
  }
  let ultimoSalvo = null;
  function save() { db.atual = cur; localStorage.setItem(KEY, JSON.stringify(db)); ultimoSalvo = new Date(); }
  function pit() { return cur ? db.pits[cur] : null; }

  function proximoSemestre(s) {
    const m = String(s || '').match(/^(\d{4})\.([12])$/);
    if (!m) return '';
    const y = +m[1], n = +m[2];
    return n === 1 ? `${y}.2` : `${y + 1}.1`;
  }

  function novoPit(base) {
    const p = {
      id: uid(), semestre: '', campus: 'Belo Jardim', coordenacao: 'CCES', professor: '', identificadorHorario: '',
      regime: '40h', grupo: 'I', funcaoDirecao: false, funcaoReitoria: false,
      aulas: [], apoio: [], pesquisa: [], extensao: [], adm: [],
      observacoes: '', naoPrevistas: [], rad: {}, origem: 'manual', criadoEm: new Date().toISOString()
    };
    if (base) {
      const c = JSON.parse(JSON.stringify(base));
      Object.assign(p, { semestre: proximoSemestre(base.semestre), campus: c.campus, coordenacao: c.coordenacao, professor: c.professor, identificadorHorario: c.identificadorHorario, regime: c.regime, grupo: c.grupo, funcaoDirecao: c.funcaoDirecao, funcaoReitoria: c.funcaoReitoria, origem: 'copia' });
      ['aulas', 'apoio', 'pesquisa', 'extensao', 'adm'].forEach((k) => {
        p[k] = c[k].map((it) => Object.assign(it, { id: uid() }));
      });
      p.aulas.forEach((a) => { a.id = uid(); });
      // atividades de pesquisa/extensão/adm: mantém cadastro; status e relatos zerados
      ['pesquisa', 'extensao', 'adm'].forEach((k) => p[k].forEach((it) => { it.status = ''; }));
    }
    return p;
  }

  // ---------- cálculos ----------
  function ch(p) {
    const s = (arr, f) => arr.reduce((t, x) => t + num(x[f]), 0);
    const t = {
      aulas: s(p.aulas, 'chSemanal'), prep: s(p.aulas, 'chPrep'),
      apoio: s(p.apoio, 'chSemanal'), pesquisa: s(p.pesquisa, 'chSemanal'),
      extensao: s(p.extensao, 'chSemanal'), adm: s(p.adm, 'chSemanal')
    };
    t.total = t.aulas + t.prep + t.apoio + t.pesquisa + t.extensao + t.adm;
    return t;
  }
  function regimeTotal(reg) { return reg === '20h' ? 20 : 40; }
  function ppcList() { return Object.keys(PPC).map((k) => PPC[k]).sort((a, b) => a.curso_nome.localeCompare(b.curso_nome) || b.ano_aprovacao - a.ano_aprovacao); }
  function ppcPorId(id) { return PPC[id]; }
  // Semanas letivas do componente: anual (seriado) = 40; semestral = semanas declaradas no PPC (padrão 20)
  function semanasDe(comp, ppc) {
    return /anual/i.test(comp.observacao || '') ? 40 : (ppc.semanas_letivas || 20);
  }
  // Converte a CH do PPC (hora-relógio) em valores semanais e em aulas, usando a minutagem da hora-aula do curso
  function autoCH(comp, ppc) {
    const w = semanasDe(comp, ppc);
    const min = ppc.minutos_hora_aula || 60;
    const chTotal = num(comp.ch_total_horas);
    const chSemanal = r2(chTotal / w);
    const aulas = r2(chSemanal * 60 / min);
    return { chTotal: chTotal, chSemanal: chSemanal, chPrep: chSemanal, aulas: aulas, minutos: min };
  }
  function chSemanalPadrao(comp, ppc) { return autoCH(comp, ppc).chSemanal; }

  function grupoSugerido(p) {
    if (p.funcaoReitoria) return 'VI';
    if (p.funcaoDirecao) return 'V';
    const ens = p.aulas.length > 0;
    const pe = p.pesquisa.length + p.extensao.length > 0;
    const adm = p.adm.length > 0;
    if (ens && pe && adm) return 'IV';
    if (ens && adm) return 'III';
    if (ens && pe) return 'II';
    return 'I';
  }

  // Valida o PIT contra a Res. 8/2020. Retorna [{nivel, msg}]
  function validar(p) {
    const out = [];
    const T = ch(p);
    const add = (nivel, msg) => out.push({ nivel, msg });
    const gSug = grupoSugerido(p);
    if (p.grupo === 'VI') { add('info', 'Grupo VI: docente isento da elaboração do PIT (Art. 23).'); return out; }
    if (!p.regime) add('erro', 'Regime de trabalho não informado.');
    if (p.grupo !== gSug) add('alerta', `Grupo declarado (${p.grupo}) difere do grupo indicado pelas atividades (${gSug}). Verifique as atividades ou a função.`);
    // aulas dentro das faixas do grupo
    const lim = (NORM.limites_aulas || {})[p.grupo];
    const l = lim ? lim[p.regime] : null;
    if (!l) add('erro', `O grupo ${p.grupo} não admite o regime ${p.regime} (Art. 4º).`);
    else {
      if (T.aulas > l.max + 1e-9) add('erro', `C.H. de aulas ${fmt(T.aulas)} h/sem acima do máximo ${l.max} h/sem para o grupo ${p.grupo} (${p.regime}).`);
      else if (T.aulas < l.min - 1e-9) add('alerta', `C.H. de aulas ${fmt(T.aulas)} h/sem abaixo do mínimo ${l.min} h/sem para o grupo ${p.grupo} (${p.regime}).`);
      else add('ok', `C.H. de aulas ${fmt(T.aulas)} h/sem dentro da faixa ${l.min}–${l.max} h/sem (grupo ${p.grupo}, ${p.regime}).`);
    }
    if (Math.abs(T.prep - T.aulas) > 0.01) add('alerta', `Preparação de aulas (${fmt(T.prep)}) difere das aulas (${fmt(T.aulas)}). Art. 4º §1º exige 1 h de preparação para cada hora de aula.`);
    // optativas: o nome genérico "Optativa" não pode repetir no mesmo período
    const optPorPeriodo = {};
    p.aulas.forEach((a) => { if (/^optativa\b/i.test(String(a.componente || '').trim())) { const k = String(a.periodo || '-'); optPorPeriodo[k] = (optPorPeriodo[k] || 0) + 1; } });
    Object.keys(optPorPeriodo).forEach((k) => { if (optPorPeriodo[k] > 1) add('erro', `Há ${optPorPeriodo[k]} disciplinas "Optativa" no mesmo período (${k}). Escolha o componente nomeado do catálogo.`); });
    // componentes repetidos (mesmo PPC + componente + período); PPCs diferentes coexistem
    const vistos = {};
    p.aulas.forEach((a) => { const k = a.ppcId + '|' + nt(a.componente) + '|' + a.periodo; if (vistos[k]) add('alerta', `Componente repetido neste PPC: ${a.componente} (${a.ppcId || 'sem PPC'}).`); vistos[k] = 1; });
    // divergência de CH em relação ao PPC escolhido (contabilização por versão)
    p.aulas.forEach((a) => {
      if (!a.ppcId) return;
      const pp = PPC[a.ppcId]; if (!pp) return;
      const c = pp.componentes.find((x) => nt(x.nome) === nt(a.componente) && String(x.periodo == null ? '' : x.periodo) === String(a.periodo == null ? '' : a.periodo));
      if (!c) return;
      if (a.chTotal != null && c.ch_total_horas != null && Math.abs(num(a.chTotal) - num(c.ch_total_horas)) > 0.51) add('alerta', `"${a.componente}" (PPC ${pp.ano_aprovacao}): C.H. total ${fmt(a.chTotal)} difere do PPC (${fmt(c.ch_total_horas)} h). Confira a versão.`);
    });
    // total do PIT
    const total = regimeTotal(p.regime);
    if (Math.abs(T.total - total) > 0.01) add(T.total > total ? 'erro' : 'alerta', `Total do PIT ${fmt(T.total)} h/sem; o regime ${p.regime} exige ${total} h/sem (Art. 19 §1º).`);
    else add('ok', `Total do PIT: ${fmt(T.total)} h/sem (regime ${p.regime}).`);
    // itens de atividade
    const grupos = ['apoio', 'pesquisa', 'extensao', 'adm'];
    grupos.forEach((g) => p[g].forEach((it) => {
      const c = CATID[it.atividadeId];
      const v = num(it.chSemanal);
      if (!c) { if (v > 0) add('alerta', `Atividade fora do Anexo I: "${it.atividade}".`); return; }
      if (c.max != null && v > c.max) add('erro', `"${c.nome}": ${fmt(v)} h/sem acima do máximo ${c.max} h/sem (Anexo I).`);
      if (c.por_estudante) add('info', `"${c.nome}": limite de ${c.por_estudante} h por estudante (Anexo I).`);
      if (g === 'adm' && !it.portaria) add('alerta', `"${c.nome}" sem portaria/ato de designação (Art. 15 I).`);
      if (it.inicio && it.fim && it.fim < it.inicio) add('erro', `"${c.nome}": término anterior ao início.`);
    }));
    if (!p.naoPrevistas) p.naoPrevistas = [];
    return out;
  }

  // ---------- importação do PIT (.xlsx) ----------
  function parsePitRows(rows, fileName) {
    const p = novoPit(null);
    p.origem = 'xlsx';
    const m = String(fileName || '').match(/(\d{4})\.([12])/);
    if (m) p.semestre = m[1] + '.' + m[2];
    if (!p.semestre) { const ms = (rows.slice(0, 6).map((r) => (r || []).join(' ')).join(' ').match(/(\d{4})\.([12])/) || []); if (ms[1]) p.semestre = ms[1] + '.' + ms[2]; }
    const tx = (c) => String(c == null ? '' : c).trim();
    const findRow = (fn, from) => { for (let i = from || 0; i < rows.length; i++) if (fn(rows[i] || [], i)) return i; return -1; };
    const celulaComTexto = (row, re) => row.findIndex((c) => re.test(nt(c)));
    // cabeçalho: aceita (a) rótulo numa célula e valor na seguinte (planilha antiga) e
    // (b) "RÓTULO: valor" na MESMA célula (caixa do Anexo II / ODT exportado).
    const valorDoCab = (reRotulo) => {
      const re = new RegExp('^' + reRotulo + '\\s*:?\\s*(.*)$', 'i');
      for (let r = 0; r < rows.length; r++) {
        const row = rows[r] || [];
        for (let c = 0; c < row.length; c++) {
          const m = tx(row[c]).match(re);
          if (m) {
            if (m[1].trim()) return m[1].trim();
            const prox = tx(row[c + 1] || '');
            if (prox) return prox;
          }
        }
      }
      return '';
    };
    const vCampus = valorDoCab('campus'); if (vCampus) p.campus = vCampus;
    const vCoord = valorDoCab('coordena[çc][ãa]o'); if (vCoord) p.coordenacao = vCoord;
    const vProf = valorDoCab('professor ?\\(a\\)'); if (vProf) p.professor = vProf;
    // Na grade, o docente aparece como ÚLTIMA palavra da célula (ex.: "SISTEMAS DIGITAIS HÍTALO")
    // e nem sempre é o sobrenome — pode ser o primeiro nome ou nome consagrado (ex.: SAMARONE).
    // Por isso NÃO derivamos daqui: a busca usa o nome completo do PIT; o campo fica editável.
    // Grupo: célula isolada com o roman numeral (caixa) ou rótulo seguido do valor (planilha).
    const txtCab = rows.slice(0, 12).map((r) => r.map(tx).join(' ')).join(' ');
    const mg = txtCab.match(/\b(IV|III|II|V|VI|I)\b\s+(?:REGIME|\()/i) || txtCab.match(/GRUPO\s+([IV]{1,3}|V|VI)?/i);
    if (mg && mg[1] && /^([IV]+)$/i.test(mg[1])) { const g = mg[1].toUpperCase(); if (GRUPOS.some((x) => x.id === g)) p.grupo = g; }
    let i = findRow((r) => celulaComTexto(r, /^grupo$/) >= 0);
    if (i >= 0) { const c = celulaComTexto(rows[i], /^grupo$/); const g = tx((rows[i + 1] || [])[c]).toUpperCase(); if (GRUPOS.some((x) => x.id === g)) p.grupo = g; }
    const txtReg = rows.slice(0, 12).map((r) => r.map(tx).join(' ')).join(' ');
    const mr = txtReg.match(/\(\s*[xX]\s*\)\s*(20h|40h|DE)/);
    if (mr) p.regime = mr[1];
    // identifica seções
    const secao = (re) => findRow((r) => re.test(nt(r[0])));
    const idxAulas = secao(/^aulas$/);
    const idxApoio = secao(/^atividades de apoio ao ensino$/);
    const idxPesq = secao(/^atividades de pesquisa$/);
    const idxExt = secao(/^atividades de extensao$/);
    const idxAdm = secao(/^atividades administrativo-pedagogicas$/);
    const linhas = (inicio) => {
      const out = [];
      if (inicio < 0) return out;
      for (let k = inicio + 1; k < rows.length; k++) {
        const r = rows[k] || [];
        const a = nt(r[0]);
        if (a.startsWith('total') || /^distribuicao/.test(a) || a.startsWith('complemento')) break;
        if (!a || /^(componentes curriculares|atividade|projeto|descricao da atividade)$/.test(a)) continue;
        if (a.startsWith('nao se aplica')) continue;
        out.push(r);
      }
      return out;
    };
    linhas(idxAulas).forEach((r) => {
      const comp = tx(r[0]); if (!comp) return;
      const curso = tx(r[3]);
      const chTot = num(r[4]), chSem = num(r[5]);
      const ppcItem = findPpcComponent(comp, curso, chTot, chSem);
      const aula = { id: uid(), ppcId: ppcItem ? ppcItem.ppcId : '', curso: curso, componente: comp, periodo: ppcItem ? ppcItem.periodo : '', chTotal: chTot, chSemanal: chSem, chPrep: num(r[6]), obs: '' };
      if (ppcItem) {
        const v = autoCH(ppcItem.comp, ppcItem.ppc);
        aula.aulasSemana = v.aulas; aula.minutosHoraAula = v.minutos; aula.anoPPC = ppcItem.ppc.ano_aprovacao;
        aula.curso = ppcItem.ppc.curso_nome;
        if (ppcItem.ambiguo) aula.obs = 'PPC ambíguo: confira a versão';
      }
      p.aulas.push(aula);
    });
    linhas(idxApoio).forEach((r) => {
      const at = tx(r[0]); const local = tx(r[3]); const v = num(r[6]);
      if (!at || v <= 0) return;
      p.apoio.push({ id: uid(), atividadeId: matchCat(at, 'apoio'), atividade: at, local, portaria: local, chSemanal: v });
      registrarPortaria(local, at);
    });
    linhas(idxPesq).forEach((r) => {
      const d = tx(r[0]); const v = num(r[6]);
      if (!d || v <= 0) return;
      p.pesquisa.push({ id: uid(), atividadeId: matchCat(d, 'pesquisa'), atividade: d, descricao: d, chSemanal: v, inicio: '', fim: '', status: '', relato: '' });
    });
    linhas(idxExt).forEach((r) => {
      const d = tx(r[0]); const v = num(r[6]);
      if (!d || v <= 0) return;
      const iniE = serialToISO(r[4]) || (/^\d{4}-\d{2}-\d{2}$/.test(tx(r[4])) ? tx(r[4]) : '');
      const fimE = serialToISO(r[5]) || (/^\d{4}-\d{2}-\d{2}$/.test(tx(r[5])) ? tx(r[5]) : '');
      p.extensao.push({ id: uid(), atividadeId: matchCat(d, 'extensao'), atividade: d, tipoParticipacao: tx(r[3]), inicio: iniE, fim: fimE, chSemanal: v, status: '', relato: '' });
    });
    linhas(idxAdm).forEach((r) => {
      const at = tx(r[0]); const v = num(r[6]);
      if (!at || v <= 0) return;
      const iniIso = serialToISO(r[4]) || (/^\d{4}-\d{2}-\d{2}$/.test(tx(r[4])) ? tx(r[4]) : '');
      const fimIso = serialToISO(r[5]) || (/^\d{4}-\d{2}-\d{2}$/.test(tx(r[5])) ? tx(r[5]) : '');
      p.adm.push({ id: uid(), atividadeId: matchCat(at, 'adm'), atividade: at, portaria: tx(r[3]), inicio: iniIso, fim: fimIso, chSemanal: v, status: '', relato: '' });
      registrarPortaria(tx(r[3]), at);
    });
    p.grupo = p.grupo || grupoSugerido(p);
    return p;
  }

  const KW = [
    [/n[úu]cleo docente estruturante|\bnde\b/i, 'nde', 'apoio'],
    [/colegiado/i, 'colegiado', 'apoio'],
    [/atendimento ao discente/i, 'atendimento_discente', 'apoio'],
    [/napne|comiss[ãa]o|conselho/i, 'adm_comissao', 'adm']
  ];
  function matchCat(nome, cat) {
    const n = nt(nome);
    for (const [re, id, catKw] of KW) {
      if (re.test(nome) && (!cat || cat === catKw)) return id;
    }
    let best = null;
    CAT.forEach((c) => {
      if (cat && c.categoria !== cat && !(cat === 'extensao' && c.categoria === 'extensao')) return;
      const cn = nt(c.nome);
      if (n === cn || (n.length > 12 && cn.startsWith(n.slice(0, 22))) || (cn.length > 12 && n.startsWith(cn.slice(0, 22)))) best = c.id;
    });
    return best || '';
  }

  // Casa o componente entre TODOS os PPCs (versões do mesmo curso podem coexistir).
  // Desempate: curso + CH total + C.H. semanal da planilha conferem com o PPC.
  function findPpcComponent(nome, curso, chTotalPlan, chSemPlan) {
    const n = nt(nome);
    const candidatos = [];
    Object.keys(PPC).forEach((k) => {
      const pp = PPC[k];
      if (curso && nt(pp.curso_chave) !== nt(curso) && nt(pp.curso_nome) !== nt(curso)) return;
      pp.componentes.forEach((c) => { if (nt(c.nome) === n) candidatos.push({ ppcId: k, ppc: pp, comp: c }); });
    });
    if (!candidatos.length) return null;
    if (candidatos.length === 1) return { ppcId: candidatos[0].ppcId, periodo: candidatos[0].comp.periodo, comp: candidatos[0].comp, ppc: candidatos[0].ppc };
    const pontua = (cand) => {
      let sc = 0;
      const v = autoCH(cand.comp, cand.ppc);
      if (chTotalPlan != null && Math.abs(num(cand.comp.ch_total_horas) - num(chTotalPlan)) < 0.51) sc += 4;
      if (chTotalPlan != null && cand.comp.ch_total_horas != null && Math.abs(num(cand.comp.ch_total_horas) - num(chTotalPlan)) > 0.51) sc -= 4;
      if (chSemPlan != null && Math.abs(v.chSemanal - num(chSemPlan)) < 0.06) sc += 2;
      else if (chSemPlan != null && Math.abs(v.chSemanal - num(chSemPlan)) > 0.11) sc -= 2;
      return sc;
    };
    candidatos.sort((a, b) => pontua(b) - pontua(a));
    const melhor = candidatos[0];
    return { ppcId: melhor.ppcId, periodo: melhor.comp.periodo, comp: melhor.comp, ppc: melhor.ppc, ambiguo: pontua(melhor) === pontua(candidatos[1]) };
  }

  function registrarPortaria(texto, atividade) {
    texto = String(texto || '').trim();
    if (!/portaria/i.test(texto)) return;
    if (db.portarias.some((x) => x.texto === texto)) return;
    db.portarias.push({ id: uid(), texto, atividade: atividade || '', inicio: '', fim: '', chSemanal: '' });
  }

  // ---------- horário ----------
  function parseHorario(wb) {
    const slots = [];
    const DIAS = /^(SEGUNDA|TERÇA|TERCA|QUARTA|QUINTA|SEXTA|SÁBADO|SABADO)/i;
    wb.SheetNames.forEach((sn) => {
      const ws = wb.Sheets[sn];
      const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
      let hdr = rows.findIndex((r) => r.filter((c) => /TURMA|PERÍODO|PERIODO/i.test(String(c))).length >= 2);
      if (hdr < 0) hdr = rows.findIndex((r) => r.filter((c) => /\d/i.test(String(c)) && /ANOS?|PERÍODO|PERIODO|TURMA/i.test(String(c))).length >= 2);
      const turmas = {};
      if (hdr >= 0) {
        rows[hdr].forEach((c, col) => { const t = String(c).replace(/\s+/g, ' ').trim(); if (t && !/DIAS|HORÁRIOS|HORARIOS|CURSO/i.test(t) && /\d/.test(t)) turmas[col] = t; });
      }
      if (!Object.keys(turmas).length) {
        // Grade sem cabeçalho de turmas (ex.: abas por curso): usa cada aba como turma.
        const maxCol = Math.max(0, ...rows.map((r) => r.length));
        for (let col = 2; col < maxCol; col++) turmas[col] = sn + ' · coluna ' + String.fromCharCode(65 + col);
      }
      let dia = '';
      let timeCol = -1;
      for (let i = hdr + 1; i < rows.length; i++) {
        const r = rows[i];
        if (DIAS.test(String(r[0]).trim())) dia = String(r[0]).trim();
        if (timeCol < 0) timeCol = r.findIndex((c) => /\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2}/.test(String(c)));
        if (timeCol < 0) continue;
        const h = String(r[timeCol] || '').trim();
        if (!/\d{1,2}:\d{2}/.test(h)) continue;
        Object.keys(turmas).forEach((col) => {
          const t = String(r[col] || '').trim();
          if (!t || /INTERVALO/i.test(t)) return;
          let partes = t.split(/\s{2,}/);
          let disc, prof;
          if (partes.length >= 2) { prof = partes[partes.length - 1]; disc = partes.slice(0, -1).join(' '); }
          else { const w = t.split(' '); prof = w[w.length - 1]; disc = w.slice(0, -1).join(' ') || t; }
          slots.push({ sheet: sn, dia, horario: h, turma: turmas[col], disciplina: disc.trim(), professor: prof.trim(), celula: t.replace(/\s+/g, ' ').trim() });
        });
      }
    });
    return slots;
  }

  // ---------- render helpers ----------
  function opts(lista, sel, rot) {
    return lista.map((x) => `<option value="${esc(x[0])}" ${String(x[0]) === String(sel) ? 'selected' : ''}>${esc(x[1])}</option>`).join('');
  }
  function selectCat(cat, sel) {
    // Atividades (Anexo I) em ordem alfabética por categoria. Componentes curriculares NÃO entram aqui
    // (mantêm a ordem do PPC).
    const lista = CAT.filter((c) => c.categoria === cat)
      .map((c) => [c.id, c.nome])
      .sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'));
    return `<select data-cat="${cat}" data-act="setCat"><option value="">— escolha —</option>${opts(lista, sel)}</select>`;
  }

  // ---------- views ----------
  function render() {
    aplicarPrefs();
    document.querySelectorAll('#nav button').forEach((b) => { b.classList.toggle('ativo', b.dataset.view === view); if (b.dataset.view === view) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    const el = $('#app');
    const fn = { inicio: vInicio, editor: vEditor, validacao: vValidacao, rad: vRad, documento: vDocumento, ppc: vPpc, portarias: vPortarias, horario: vHorario }[view] || vInicio;
    const salvo = ultimoSalvo ? `<p class="pequeno nao-imprimir">Alterações salvas automaticamente neste navegador às ${ultimoSalvo.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.</p>` : '';
    el.innerHTML = (msgGlobal ? `<div class="msg info" role="status">${esc(msgGlobal)}</div>` : '') + fn() + salvo;
    rotularCampos();
    msgGlobal = '';
  }
  function go(v) { view = v; render(); }

  function vInicio() {
    const lista = Object.values(db.pits).sort((a, b) => (b.semestre || '').localeCompare(a.semestre || ''));
    let html = `<section class="bloco como-usar${comoUsarAberto ? '' : ' colapsado'}"><div class="como-usar-linha"><h2 class="como-usar-cab"><button type="button" class="como-usar-btn" data-act="comoUsarToggle" aria-expanded="${comoUsarAberto ? 'true' : 'false'}" aria-controls="como-usar-corpo"><span class="como-usar-seta" aria-hidden="true">${comoUsarAberto ? '▾' : '▸'}</span> Como usar</button></h2><nav class="breadcrumb" aria-label="Trilha de navegação"><ol><li>Início</li><li aria-current="page">Como usar</li></ol></nav></div>
      <div id="como-usar-corpo" ${comoUsarAberto ? '' : 'hidden'}>
      <ol class="pequeno">
        <li><b>Importar</b> o PIT do semestre anterior (.xlsx). O RAD desse semestre é gerado automaticamente.</li>
        <li><b>Editar</b> o PIT: aulas (componentes do PPC), apoio ao ensino, pesquisa, extensão e administrativo-pedagógico (Anexo I). Use <i>PIT</i> no menu.</li>
        <li><b>Validar</b> o grupo docente e os limites da Res. 8/2020 em <i>Validação</i>.</li>
        <li><b>Preencher o RAD</b> em <i>RAD</i>: relato, comprovação e status de cada atividade.</li>
        <li><b>Gerar o PIT do próximo semestre</b> com <i>Novo PIT a partir deste</i>, ou exportar .xlsx / backup .json.</li>
      </ol>
      </div></section>
      <section class="bloco"><h2>PITs e RADs salvos (${lista.length})</h2>`;
    if (!lista.length) html += '<p>Nenhum PIT salvo. Importe um PIT .xlsx ou crie um em branco (em Ações, abaixo).</p>';
    html += '<div class="cards">' + lista.map((p) => {
      const T = ch(p); const v = validar(p);
      const erros = v.filter((x) => x.nivel === 'erro').length;
      return `<div class="card"><b>${esc(p.semestre || 's/ semestre')}</b> — ${esc(p.professor || 'sem nome')}<br>
        <span class="pequeno">${esc(p.campus)} · ${esc(p.coordenacao)} · grupo ${esc(p.grupo)} · ${esc(p.regime)}</span><br>
        <span class="pequeno">Total ${fmt(T.total)} h/sem · ${erros ? `<span style="color:#c62828">${erros} erro(s)</span>` : 'sem erros'} · origem: ${esc(p.origem)}</span>
        <div class="card-acoes">
          <button data-act="abrir" data-id="${p.id}">Abrir</button>
          <button data-act="copiar" data-id="${p.id}" title="Gera um PIT novo com base neste">Novo a partir deste</button>
          <button data-act="radAbrir" data-id="${p.id}">RAD</button>
          <button data-act="xlsxPit" data-id="${p.id}">PIT .xlsx</button>
          <button data-act="xlsxRad" data-id="${p.id}">RAD .xlsx</button>
          <button class="perigo" data-act="excluir" data-id="${p.id}">Excluir</button>
        </div></div>`;
    }).join('') + '</div></section>';
    html += `<section class="bloco"><h2>Ações</h2>
      <div class="acoes-grupos">
        <fieldset class="acao-grupo"><legend>Criar / importar PIT</legend>
          <div class="botoes">
            <button class="primario" data-act="novoPit">+ PIT em branco</button>
            <label class="btn nao-imprimir" for="imp-pit">Importar PIT (.xlsx/.odt/.docx/.md)</label>
            <input id="imp-pit" class="sr-only" type="file" accept=".xlsx,.odt,.docx,.md,.markdown,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.oasis.opendocument.text,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/markdown,text/plain" data-act="importPit">
          </div>
        </fieldset>
        <fieldset class="acao-grupo"><legend>Dados de apoio (usados no PIT/RAD)</legend>
          <div class="botoes">
            <label class="btn nao-imprimir" for="imp-horario-inicio">Importar horário (.xlsx)</label>
            <input id="imp-horario-inicio" class="sr-only" type="file" accept=".xlsx" data-act="importHorario">
            <label class="btn nao-imprimir" for="imp-portarias">Importar portarias (.pdf/.txt)</label>
            <input id="imp-portarias" class="sr-only" type="file" accept=".pdf,.txt,application/pdf,text/plain" multiple data-act="importPortarias">
          </div>
        </fieldset>
        <fieldset class="acao-grupo"><legend>Backup</legend>
          <div class="botoes">
            <button data-act="exportJson">Exportar backup (.json)</button>
            <label class="btn nao-imprimir" for="imp-json">Importar backup (.json)</label>
            <input id="imp-json" class="sr-only" type="file" accept=".json" data-act="importJson">
          </div>
        </fieldset>
        <fieldset class="acao-grupo acao-grupo--perigo"><legend>Limpeza</legend>
          <div class="botoes">
            <button class="perigo" data-act="limparAbrir">Limpar…</button>
          </div>
          <div id="limpar-painel" class="limpar-painel nao-imprimir" hidden>
            <p class="pequeno">Selecione o que apagar deste navegador. Exportar backup antes é recomendado.</p>
            <label class="check-linha"><input type="checkbox" class="limpar-check" value="pits"> <span>PITs e RADs salvos <b id="limpar-n-pits">(0)</b></span></label>
            <label class="check-linha"><input type="checkbox" class="limpar-check" value="anexos"> <span>Anexos do RAD</span></label>
            <label class="check-linha"><input type="checkbox" class="limpar-check" value="horario"> <span>Horário importado <b id="limpar-n-horario">(0 horários)</b></span></label>
            <label class="check-linha"><input type="checkbox" class="limpar-check" value="portarias"> <span>Portarias cadastradas <b id="limpar-n-port">(0)</b></span></label>
            <label class="check-linha"><input type="checkbox" class="limpar-check" value="prefs"> <span>Preferências de leitura (texto/contraste)</span></label>
            <div class="botoes"><button class="perigo" data-act="limparConfirmar">Apagar selecionados</button> <button data-act="limparCancelar">Cancelar</button></div>
          </div>
        </fieldset>
      </div>
      <p class="pequeno">“Limpar tudo” apaga PITs, RADs, anexos, portarias, o horário importado e suas preferências de leitura deste navegador. Faça backup (.json) antes, se precisar.</p>
      <p class="pequeno">${(db.portarias || []).length} portaria(s) cadastrada(s). Elas alimentam os campos do PIT e são conferidas no RAD (<button type="button" class="linkbtn" data-act="go" data-view="rad">RAD</button>).</p>
      <p class="pequeno">Buscar portarias online (fontes públicas oficiais): <a href="https://portal.ifpe.edu.br/servidor/boletins-de-servico/" target="_blank" rel="noopener">Boletins de Serviço do IFPE</a> · <a href="https://portal.ifpe.edu.br/belo-jardim/o-campus/documentos/" target="_blank" rel="noopener">Documentos do campus</a> · <a href="https://www.in.gov.br/servicos/diario-oficial-da-uniao" target="_blank" rel="noopener">Diário Oficial da União (IN)</a> · <a href="https://boletim.sigepe.gov.br/" target="_blank" rel="noopener">SIGEPE Publicação</a>. Baixe o PDF e importe acima.</p>

      </div>
      <p class="pequeno">${(db.horario && db.horario.slots ? db.horario.slots.length : 0)} horários importados. As sugestões por docente continuam em <button type="button" class="linkbtn" data-act="go" data-view="horario">Horário</button> (a partir do PIT aberto).</p>
      <p class="pequeno">Ao importar o PIT do semestre anterior, o RAD do semestre é gerado automaticamente a partir dele.</p>
    </section>`;
    return html;
  }

  function vEditor() {
    const p = pit();
    if (!p) return '<section class="bloco"><p>Nenhum PIT aberto. Abra um PIT na aba Início ou crie um novo.</p></section>';
    const T = ch(p);
    const regimes = REGIMES.map((r) => `<option ${p.regime === r ? 'selected' : ''} value="${r}">${r === 'DE' ? '40h DE' : r}</option>`).join('');
    const grupos = GRUPOS.map((g) => `<option ${p.grupo === g.id ? 'selected' : ''} value="${g.id}">${g.id}</option>`).join('');
    let html = `<section class="bloco"><h2>Identificação</h2><div class="grid">
      <label class="campo">Semestre<input data-k="semestre" value="${esc(p.semestre)}" placeholder="2026.2"></label>
      <label class="campo">Professor(a)<input data-k="professor" value="${esc(p.professor)}"></label>
      <label class="campo">Nome na grade (opcional; ex.: HÍTALO)<input data-k="identificadorHorario" value="${esc(p.identificadorHorario)}" placeholder="como aparece na célula"></label>
      <label class="campo">Campus<input data-k="campus" value="${esc(p.campus)}"></label>
      <label class="campo">Coordenação<input data-k="coordenacao" value="${esc(p.coordenacao)}"></label>
      <label class="campo">Regime de trabalho<select data-k="regime">${regimes}</select></label>
      <label class="campo">Grupo (Art. 2º)<select data-k="grupo">${grupos}</select></label>
    </div>
    <fieldset class="funcoes">
      <legend>Função exercida (define o grupo)</legend>
      <label class="check-linha"><input type="checkbox" data-k="funcaoDirecao" ${p.funcaoDirecao ? 'checked' : ''}> <span>Coordenação/direção de área <b>(Grupo V)</b></span></label>
      <label class="check-linha"><input type="checkbox" data-k="funcaoReitoria" ${p.funcaoReitoria ? 'checked' : ''}> <span>Reitor, pró-reitor ou diretor(a) geral de campus <b>(Grupo VI)</b></span></label>
    </fieldset>
    </section>
    <div class="totais-fixo nao-imprimir" role="status" aria-label="Distribuição da carga horária">
      <span class="totais-titulo">Totais (h/sem)</span>
      <span>Aulas <b>${fmt(T.aulas)}</b></span><span>Preparação <b>${fmt(T.prep)}</b></span>
      <span>Apoio <b>${fmt(T.apoio)}</b></span><span>Pesquisa <b>${fmt(T.pesquisa)}</b></span>
      <span>Extensão <b>${fmt(T.extensao)}</b></span><span>Adm.-ped. <b>${fmt(T.adm)}</b></span>
      <span class="totais-total">Total <b>${fmt(T.total)}</b> / ${regimeTotal(p.regime)} h</span>
    </div>`;

    // aulas
    html += `<section class="bloco"><h2>Aulas (componentes curriculares dos PPCs)</h2>
      <div class="table-wrap"><table class="t-aulas"><thead><tr><th class="w-ppc">Curso / PPC (ano de aprovação)</th><th class="w-comp">Componente</th><th class="w-per">Período</th><th class="w-ch">CH total (h-relógio)</th><th class="w-ch">CH semanal (h-relógio)</th><th class="w-ch">Preparação</th><th class="w-x"><span class="sr-only">Excluir</span></th></tr></thead><tbody>`;
    p.aulas.forEach((a, i) => { html += aulaRow(a, i); });
    html += `</tbody></table></div>
      <div class="botoes"><button data-act="addAula">+ Aula</button> <button data-act="sugerirHorario">Sugerir do horário</button></div></section>`;

    // apoio
    html += `<section class="bloco"><h2>Atividades de apoio ao ensino</h2><div class="table-wrap"><table class="t-ativ t-apoio"><thead><tr><th class="tw-atv">Atividade (Anexo I)</th><th class="tw-desc">Local / portaria</th><th class="tw-ch">C.H. semanal</th><th class="tw-x"><span class="sr-only">Excluir</span></th></tr></thead><tbody>`;
    p.apoio.forEach((it, i) => {
      const c = CATID[it.atividadeId];
      html += `<tr><td class="tw-atv">${selectCat('apoio', it.atividadeId).replace('data-act="setCat"', `data-act="setCat" data-lista="apoio" data-i="${i}"`)}<div class="pequeno">${c ? esc(c.nome) + (c.max != null ? ` · máx ${c.max} h/sem` : '') + (c.por_estudante ? ` · ${c.por_estudante} h por estudante` : '') : esc(it.atividade || '')}</div></td>
        <td class="tw-desc">${portariaSelect('apoio', i, it.portaria || it.local)}<textarea class="txt-desc" rows="3" data-lista="apoio" data-i="${i}" data-f="local" placeholder="Local, horário ou portaria">${esc(it.local || '')}</textarea></td>
        <td class="tw-ch"><input class="num" data-lista="apoio" data-i="${i}" data-f="chSemanal" data-num="1" value="${fmt(it.chSemanal)}"></td>
        <td class="tw-x"><button class="perigo" data-act="del" data-lista="apoio" data-i="${i}">×</button></td></tr>`;
    });
    html += `</tbody></table></div><div class="botoes"><button data-act="add" data-lista="apoio">+ Apoio ao ensino</button></div></section>`;

    // pesquisa, extensão, adm
    html += bloco3('pesquisa', 'Atividades de pesquisa e inovação', p.pesquisa, ['Descrição (atividade)', 'Início', 'Término']);
    html += bloco3('extensao', 'Atividades de extensão', p.extensao, ['Projeto (atividade)', 'Início', 'Término']);
    html += bloco3('adm', 'Atividades administrativo-pedagógicas', p.adm, ['Atividade', 'Início', 'Término'], true);

    html += `<section class="bloco"><h2>Complemento / observações</h2>
      <textarea data-k="observacoes">${esc(p.observacoes)}</textarea></section>`;
    html += `<section class="bloco"><h2>Validação rápida</h2>${msgs(validar(p).filter((m) => m.nivel !== 'ok').slice(0, 12))}
      <button data-act="go" data-view="validacao">Ver validação completa</button>
      <button data-act="go" data-view="rad">Ver RAD</button></section>`;
    return html;
  }

  // Preenche a aula com os valores do PPC (horas do componente, aulas/semana e extensão)
  function aplicaComponente(a, c, pp) {
    const v = autoCH(c, pp);
    a.componente = c.nome; a.periodo = c.periodo == null ? '' : c.periodo; a.tipo = c.tipo;
    a.chTotal = v.chTotal; a.chSemanal = v.chSemanal; a.chPrep = v.chPrep;
    a.aulasSemana = v.aulas; a.minutosHoraAula = v.minutos; a.curso = pp.curso_nome; a.anoPPC = pp.ano_aprovacao;
  }

  function aulaRow(a, i) {
    const ppcSel = ppcList().map((pp) => `<option value="${pp.ppc_id}" ${a.ppcId === pp.ppc_id ? 'selected' : ''}>${esc(pp.curso_nome)} — PPC ${pp.ano_aprovacao} · hora-aula ${pp.minutos_hora_aula || '?'} min (${esc(pp.resolucao)})</option>`).join('');
    let compSel = '';
    const pp = ppcPorId(a.ppcId);
    if (pp) {
      compSel = `<select data-lista="aulas" data-i="${i}" data-f="componente" data-act="setComp">` +
        pp.componentes.map((c) => `<option value="${esc(c.nome)}" data-periodo="${esc(c.periodo == null ? '' : c.periodo)}" ${nt(a.componente) === nt(c.nome) && String(a.periodo == null ? '' : a.periodo) === String(c.periodo == null ? '' : c.periodo) ? 'selected' : ''}>${esc(c.nome)}${c.periodo == null ? ' (optativo)' : ' (' + c.periodo + 'º)'}</option>`).join('') + '</select>';
    } else {
      compSel = `<input data-lista="aulas" data-i="${i}" data-f="componente" value="${esc(a.componente)}" placeholder="componente">`;
    }
    return `<tr>
      <td class="w-ppc"><select data-lista="aulas" data-i="${i}" data-f="ppcId" data-act="setPpc"><option value="">— PPC —</option>${ppcSel}</select>
          <div class="pequeno">${esc(a.curso || '')}</div></td>
      <td class="w-comp">${compSel}</td>
      <td class="w-per">${a.periodo === '' || a.periodo == null ? 'optativo' : esc(a.periodo) + 'º'}</td>
      <td class="w-ch"><input class="num" data-lista="aulas" data-i="${i}" data-f="chTotal" data-num="1" value="${a.chTotal ? fmt(a.chTotal) : ''}"></td>
      <td class="w-ch"><input class="num" data-lista="aulas" data-i="${i}" data-f="chSemanal" data-num="1" value="${fmt(a.chSemanal)}">
          <div class="pequeno">${a.aulasSemana != null ? fmt(a.aulasSemana) + ' aula(s)/sem de ' + (a.minutosHoraAula || '?') + ' min' : 'hora-relógio/sem'}${a.anoPPC ? ' · PPC ' + a.anoPPC : ''}</div>${a.obs ? `<div class="pequeno">${esc(a.obs)}</div>` : ''}</td>
      <td class="w-ch"><input class="num" data-lista="aulas" data-i="${i}" data-f="chPrep" data-num="1" value="${fmt(a.chPrep)}"></td>
      <td class="w-x"><button class="perigo" data-act="del" data-lista="aulas" data-i="${i}">×</button></td></tr>`;
  }

  function portariaSelect(lista, i, atual) {
    if (!db.portarias.length) return '';
    return `<select data-act="portaria" data-lista="${lista}" data-i="${i}"><option value="">portaria cadastrada…</option>${db.portarias.map((x) => `<option value="${x.id}" ${atual === x.texto ? 'selected' : ''}>${esc(x.texto).slice(0, 60)}</option>`).join('')}</select>`;
  }

  function bloco3(lista, titulo, arr, cols, adm) {
    let h = `<section class="bloco"><h2>${titulo}</h2><div class="table-wrap"><table class="t-ativ"><thead><tr><th class="tw-atv">Atividade (Anexo I)</th>${adm ? '<th class="tw-desc">Portaria</th>' : '<th class="tw-desc">Descrição</th>'}<th class="tw-datas">${cols[1]} / ${cols[2]}</th><th class="tw-ch">C.H. semanal</th><th class="tw-x"><span class="sr-only">Excluir</span></th></tr></thead><tbody>`;
    arr.forEach((it, i) => {
      const c = CATID[it.atividadeId];
      h += `<tr><td class="tw-atv">${selectCat(lista, it.atividadeId).replace('data-act="setCat"', `data-act="setCat" data-lista="${lista}" data-i="${i}"`)}
          <div class="pequeno">${c && c.max != null ? `máx ${c.max} h/sem` : ''} ${c && c.nota ? esc(c.nota) : ''}</div></td>
        <td class="tw-desc">${adm ? `${portariaSelect(lista, i, it.portaria)}<textarea class="txt-desc" rows="3" data-lista="${lista}" data-i="${i}" data-f="portaria" placeholder="Portaria / ato de designação">${esc(it.portaria || '')}</textarea>` : `<textarea class="txt-desc" rows="3" data-lista="${lista}" data-i="${i}" data-f="atividade" placeholder="Descrição da atividade">${esc(it.atividade || '')}</textarea>`}</td>
        <td class="tw-datas"><label class="data-linha"><span>${cols[1]}</span><input type="date" data-lista="${lista}" data-i="${i}" data-f="inicio" value="${esc(it.inicio || '')}"></label><label class="data-linha"><span>${cols[2]}</span><input type="date" data-lista="${lista}" data-i="${i}" data-f="fim" value="${esc(it.fim || '')}"></label></td>
        <td class="tw-ch"><input class="num" data-lista="${lista}" data-i="${i}" data-f="chSemanal" data-num="1" value="${fmt(it.chSemanal)}"></td>
        <td class="tw-x"><button class="perigo" data-act="del" data-lista="${lista}" data-i="${i}">×</button></td></tr>`;
    });
    h += `</tbody></table></div><div class="botoes"><button data-act="add" data-lista="${lista}">+ ${CATEGORIAS[lista]}</button></div></section>`;
    return h;
  }

  function vValidacao() {
    const p = pit();
    if (!p) return '<section class="bloco"><p>Abra um PIT para validar.</p></section>';
    const v = validar(p);
    const T = ch(p);
    const sug = grupoSugerido(p);
    const gDef = GRUPOS.find((g) => g.id === p.grupo) || {};
    return `<section class="bloco"><h2>Validação do grupo docente — ${esc(p.professor || '')} (${esc(p.semestre || '')})</h2>
      <p>Grupo declarado: <b>${esc(p.grupo)}</b> — ${esc(gDef.definicao || '')}</p>
      <p>Grupo indicado pelas atividades: <b>${sug}</b></p>
      <table><thead><tr><th>Critério</th><th>Situação</th></tr></thead><tbody>
        <tr><td>Ensino (aulas)</td><td>${p.aulas.length ? 'Sim' : 'Não'}</td></tr>
        <tr><td>Pesquisa e/ou extensão</td><td>${p.pesquisa.length + p.extensao.length ? 'Sim' : 'Não'}</td></tr>
        <tr><td>Administrativo-pedagógico</td><td>${p.adm.length ? 'Sim' : 'Não'}</td></tr>
        <tr><td>Função de direção (V)</td><td>${p.funcaoDirecao ? 'Sim' : 'Não'}</td></tr>
        <tr><td>Função de reitoria/direção geral (VI)</td><td>${p.funcaoReitoria ? 'Sim' : 'Não'}</td></tr>
      </tbody></table></section>
      <section class="bloco"><h2>Resultado</h2>
        <div class="resumo"><div>Total <b>${fmt(T.total)}</b> h/sem</div><div>Aulas <b>${fmt(T.aulas)}</b></div><div>Regime <b>${p.regime}</b></div></div>
        ${msgs(v)}</section>
      <section class="bloco"><h2>Base normativa</h2>
        <ul>${(NORM.regras || []).map((r) => `<li>${esc(r.texto)}</li>`).join('')}</ul>
        <p class="pequeno">${esc(NORM.fonte)}</p></section>`;
  }

  function vRad() {
    const p = pit();
    if (!p) return '<section class="bloco"><p>Abra um PIT para gerar o RAD.</p></section>';
    const rad = p.rad || (p.rad = {});
    const st = (k) => rad[k] || {};
    const statusSel = (k, sel) => `<select data-rad="${k}" data-f="status"><option value="">—</option>${['Em andamento', 'Finalizado', 'Não realizado (justificar)'].map((s) => `<option ${sel === s ? 'selected' : ''}>${s}</option>`).join('')}</select>`;
    const linhaRad = (k, texto, auto) => `<div class="item"><p><b>${esc(texto)}</b></p><p class="pequeno">${auto}</p>
      ${statusSel(k, st(k).status)} <textarea data-rad="${k}" data-f="relato" placeholder="Relato e comprovação">${esc(st(k).relato || '')}</textarea></div>`;
    let h = `<section class="bloco rad"><h2>RELATÓRIO DE ATIVIDADES DESENVOLVIDAS — ${esc(p.semestre)}</h2>
      <p><b>Campus:</b> ${esc(p.campus)} · <b>Coordenação:</b> ${esc(p.coordenacao)} · <b>Professor(a):</b> ${esc(p.professor)}</p>
      <p><b>Grupo:</b> ${esc(p.grupo)} · <b>Regime:</b> ${esc(p.regime)}</p>
      <p class="pequeno">Todas as atividades desenvolvidas deverão ser comprovadas (Art. 21).</p></section>`;
    h += `<section class="bloco rad"><h2>Atividades de ensino</h2>` + p.aulas.map((a) => linhaRad('aula:' + a.id, `${a.componente} - ${a.curso || ''} - C.H de ${fmt(a.chSemanal)}hr(s) por semana`, `Período ${a.periodo === '' || a.periodo == null ? 'optativo' : a.periodo} · PPC ${esc(a.ppcId || '—')}${a.anoPPC ? ' (' + a.anoPPC + ')' : ''}`)).join('') + `</section>`;
    h += `<section class="bloco rad"><h2>Atividades de apoio ao ensino</h2>` + p.apoio.map((it) => linhaRad('apoio:' + it.id, `${(CATID[it.atividadeId] || {}).nome || it.atividade || ''} - ${it.local || ''} - C.H de ${fmt(it.chSemanal)}hr(s) por semana`, '')).join('') + `</section>`;
    h += `<section class="bloco rad"><h2>Atividades de pesquisa e inovação</h2>` + p.pesquisa.map((it) => linhaRad('pesquisa:' + it.id, `${it.atividade || (CATID[it.atividadeId] || {}).nome || ''} - C.H de ${fmt(it.chSemanal)}hr(s) por semana`, '')).join('') + `</section>`;
    h += `<section class="bloco rad"><h2>Atividades de extensão</h2>` + p.extensao.map((it) => linhaRad('extensao:' + it.id, `${it.atividade || ''} - ${it.tipoParticipacao || ''} - C.H de ${fmt(it.chSemanal)}hr(s) por semana`, `${dataBR(it.inicio)} a ${dataBR(it.fim)}`)).join('') + `</section>`;
    h += `<section class="bloco rad"><h2>Atividades administrativo-pedagógicas</h2>` + p.adm.map((it) => linhaRad('adm:' + it.id, `${(CATID[it.atividadeId] || {}).nome || it.atividade || ''} - Portaria: ${it.portaria || '—'} - C.H de ${fmt(it.chSemanal)}hr(s) por semana`, `${dataBR(it.inicio)} a ${dataBR(it.fim)}`)).join('') + `</section>`;
    h += `<section class="bloco"><h2>Atividades não previstas no PIT (Art. 21 §1º)</h2>
      <table><thead><tr><th>Descrição</th><th>C.H semanal</th><th>Comprovação</th><th></th></tr></thead><tbody>
      ${(p.naoPrevistas || []).map((x, i) => `<tr><td><input data-np="${i}" data-f="descricao" value="${esc(x.descricao)}" style="width:100%"></td><td><input class="num" data-np="${i}" data-f="chSemanal" value="${fmt(x.chSemanal)}"></td><td><input data-np="${i}" data-f="comprovacao" value="${esc(x.comprovacao || '')}"></td><td><button class="perigo" data-act="delNP" data-i="${i}">×</button></td></tr>`).join('')}
      </tbody></table><button data-act="addNP">+ Atividade não prevista</button></section>`;
    h += `<section class="bloco"><h2>Complemento / observações</h2><textarea data-k="observacoes">${esc(p.observacoes)}</textarea>
      <div class="nao-imprimir botoes"><button class="primario" data-act="pdfRad" data-id="${p.id}">RAD PDF</button> <button data-act="xlsxRad" data-id="${p.id}">RAD .xlsx</button> <button data-act="odtRad" data-id="${p.id}">RAD .odt</button> <button data-act="zipRad" data-id="${p.id}">RAD + anexos (.zip)</button> <button data-act="print">Imprimir</button></div></section>`;
    h += vPortarias();
    h += blocoAnexos(p);
    return h;
  }

  // Anexos do RAD (Res. 8/2020, art. 21): comprovantes por atividade, guardados no navegador (base64).
  const ANEXO_TIPOS = ['Portaria/ato', 'Comprovante de projeto (Propesq/Proext)', 'Declaração/certificado', 'Relatório/frequência', 'Outros'];
  function blocoAnexos(p) {
    const lista = p.anexos || [];
    let h = `<section class="bloco nao-imprimir"><h2>Anexos do RAD</h2>
      <p class="pequeno">Anexe as comprovações (PDF, imagem ou texto, até ~4 MB cada). Ficam salvos neste navegador e entram no ZIP com o RAD. Para o SEI, anexe o PDF do RAD + os arquivos no processo.</p>
      <div class="botoes"><label class="btn nao-imprimir" for="imp-anexos">Anexar arquivo(s)</label><input id="imp-anexos" class="sr-only" type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.txt,.doc,.docx,.odt,.xlsx" data-act="importAnexos"></div>`;
    if (!lista.length) h += '<p class="pequeno">Nenhum anexo ainda.</p>';
    h += '<div class="cards">' + lista.map((a, i) => `<div class="card">
      <b>${esc(a.nome)}</b> <span class="pequeno">(${esc(a.tipo || 'Outros')} · ${a.tamanho ? Math.round(a.tamanho / 1024) + ' KB' : ''})</span><br>
      <span class="pequeno">Atividade: ${esc(a.atividadeRef || '—')} · ${esc(a.descricao || '')}</span>
      <div class="card-acoes"><button data-act="verAnexo" data-i="${i}">Abrir</button> <button class="perigo" data-act="delAnexo" data-i="${i}">Remover</button></div></div>`).join('') + '</div></section>';
    return h;
  }
  function importarAnexos(files) {
    const pitAtual = pit(); if (!pitAtual) return;
    const lista = Array.from(files || []);
    if (!lista.length) return;
    pitAtual.anexos = pitAtual.anexos || [];
    let pendentes = lista.length, okN = 0;
    const fim = () => { if (--pendentes <= 0) { save(); msgGlobal = okN ? okN + ' anexo(s) adicionado(s) ao RAD.' : 'Nenhum anexo adicionado.'; render(); } };
    lista.forEach((f) => {
      if (f.size > 4 * 1024 * 1024) { alert(f.name + ' é grande demais (máx. 4 MB).'); fim(); return; }
      const fr = new FileReader();
      fr.onload = () => {
        pitAtual.anexos.push({ id: uid(), nome: f.name, tipo: (f.type && f.type.includes('pdf')) ? 'Portaria/ato' : 'Outros', tamanho: f.size, mime: f.type || '', dados: String(fr.result || ''), atividadeRef: '', descricao: '' });
        okN++; fim();
      };
      fr.onerror = () => fim();
      fr.readAsDataURL(f);
    });
  }

  function vPpc() {
    const list = ppcList();
    if (!list.length) return '<p>Nenhum PPC cadastrado.</p>';
    return `<section class="bloco"><h2>PPCs cadastrados</h2><p class="pequeno">Disciplinas são diferenciadas por curso e ano de aprovação do PPC (versão).</p></section>` +
      list.map((pp) => `<section class="bloco"><h2>${esc(pp.curso_nome)} — ${pp.ano_aprovacao}</h2>
        <p class="pequeno">${esc(pp.resolucao)} · ${esc(pp.ppc_id)} · ${pp.componentes.length} componentes · semanas letivas: ${pp.semanas_letivas || 'não declarado'}</p>
        <table><thead><tr><th>Período</th><th>Componente</th><th>CH total (h/r)</th><th>CH semanal (h/r)</th><th>Tipo</th></tr></thead><tbody>
        ${pp.componentes.map((c) => `<tr><td>${esc(c.periodo)}</td><td>${esc(c.nome)}</td><td>${fmt(c.ch_total_horas)}</td><td>${fmt(chSemanalPadrao(c, pp))}</td><td>${esc(c.tipo)}</td></tr>`).join('')}
        </tbody></table></section>`).join('');
  }

  // Portarias vivem no RAD (comprovação); também alimentam os selects do PIT.
  function vPortarias() {
    let h = `<section class="bloco nao-imprimir"><h2>Portarias (comprovação do RAD)</h2>
      <p class="pequeno">Cadastre aqui as portarias usadas como comprovação no RAD. As mesmas portarias aparecem nos campos do PIT e são criadas automaticamente a partir do PIT importado.</p>
      <table><thead><tr><th>Portaria (texto)</th><th>Atividade</th><th>Início</th><th>Término</th><th>C.H semanal</th><th></th></tr></thead><tbody>`;
    db.portarias.forEach((x, i) => {
      h += `<tr><td><textarea class="txt-desc" rows="3" data-port="${i}" data-f="texto" placeholder="Texto da portaria">${esc(x.texto)}</textarea></td>
        <td><textarea class="txt-desc" rows="3" data-port="${i}" data-f="atividade" placeholder="Atividade">${esc(x.atividade || '')}</textarea></td>
        <td><input type="date" data-port="${i}" data-f="inicio" value="${esc(x.inicio || '')}"></td>
        <td><input type="date" data-port="${i}" data-f="fim" value="${esc(x.fim || '')}"></td>
        <td><input class="num" data-port="${i}" data-f="chSemanal" value="${esc(x.chSemanal || '')}"></td>
        <td><button class="perigo" data-act="delPort" data-i="${i}">×</button></td></tr>`;
    });
    h += `</tbody></table><button data-act="addPort">+ Portaria</button></section>`;
    return h;
  }

  // Separa "DISCIPLINA DOCENTE" da célula do horário pelo sufixo que casa com o nome do PIT.
  // Ex.: célula "SISTEMAS DIGITAIS HITALO" + professor "Hítalo Oliveira da Silva"
  //   -> sufixo "hitalo" (1ª palavra do nome) casa -> disciplina "SISTEMAS DIGITAIS", docente "HÍTALO".
  // Também cobre nome consagrado no meio ("João SAMARONE Alves de Lima") e nome composto
  // ("MECANIZAÇÃO AGRÍCOLA ROBERTO ARAGÃO" p/ "Roberto Aragão de Araújo").
  function separarCelulaHorario(slot, profNt, identNt, termos) {
    const celula = String(slot.celula || ((slot.disciplina || '') + ' ' + (slot.professor || ''))).replace(/\s+/g, ' ').trim();
    if (!celula) return null;
    const palavras = celula.split(' ').filter(Boolean);
    if (palavras.length < 2) return null;
    const norm = palavras.map((w) => nt(w));
    const profWords = profNt ? profNt.split(/\s+/).filter(Boolean) : [];
    const maxK = Math.min(3, palavras.length - 1);
    for (let k = maxK; k >= 1; k--) {
      const suf = norm.slice(norm.length - k).join(' ');
      let casa = false;
      for (let i = 0; i + k <= profWords.length; i++) {
        if (profWords.slice(i, i + k).join(' ') === suf) { casa = true; break; }
      }
      if (!casa && k === 1 && termos.has(suf)) casa = true;
      if (!casa && identNt && (suf === identNt)) casa = true;
      if (casa) {
        return { disciplina: palavras.slice(0, palavras.length - k).join(' '), docente: palavras.slice(palavras.length - k).join(' ') };
      }
    }
    return null;
  }

  // PPCs (versões) em que a disciplina existe, com a minutagem de hora-aula de cada um.
  function casarPpcsDaDisciplina(nome) {
    const n = nt(nome);
    const out = [];
    Object.keys(PPC).forEach((k) => {
      const pp = PPC[k];
      const c = pp.componentes.find((x) => nt(x.nome) === n);
      if (c) out.push({ ppcId: k, curso: pp.curso_nome, ano: pp.ano_aprovacao, minutos: pp.minutos_hora_aula || 60, chTotal: c.ch_total_horas, periodo: c.periodo, comp: c, ppc: pp });
    });
    out.sort((a, b) => (a.ano || 0) - (b.ano || 0));
    return out;
  }

  function vHorario() {
    const p = pit();
    const slots = db.horario && db.horario.slots ? db.horario.slots : [];
    let h = `<section class="bloco"><h2>Sugestões do horário</h2>
      <p class="pequeno">Na célula, a disciplina vem primeiro e o nome do docente é a <b>última palavra</b> (ex.: “SISTEMAS DIGITAIS HÍTALO”). A busca usa o nome do professor no PIT e, se informado, o “nome na grade”. Cada aula é 50 min (hora-aula) = 0,83 h-relógio (Art. 4º §5º). <span class="pequeno">${slots.length} horários importados — para importar outro, use a tela inicial.</span></p></section>`;
    if (!p) return h + '<p>Abra um PIT para sugerir aulas.</p>';
    const profNt = nt(p.professor);
    const identNt = nt(p.identificadorHorario);
    const PARTICULAS = new Set(['da', 'de', 'do', 'das', 'dos', 'e']);
    const termos = new Set();
    profNt.split(/\s+/).filter(Boolean).forEach((w) => { if (w.length >= 3 && !PARTICULAS.has(w)) termos.add(w); });
    if (identNt) identNt.split(/\s+/).filter(Boolean).forEach((w) => { if (w.length >= 3) termos.add(w); });
    if (!termos.size && !identNt) return h + '<p>Informe o nome do professor no PIT (ou “nome na grade”, como aparece na célula) para filtrar.</p>';
    const agreg = {};
    slots.forEach((sl) => {
      const sep = separarCelulaHorario(sl, profNt, identNt, termos);
      if (!sep) return;
      // Agrupa por turma+disciplina E por PPC casado (turmas de dois PPCs coexistem).
      const casamentos = casarPpcsDaDisciplina(sep.disciplina);
      const chavePpc = casamentos.length ? casamentos.map((x) => x.ppcId).sort().join('+') : 'sem-ppc';
      const k = sl.turma + '|' + sep.disciplina + '|' + chavePpc;
      const cur = agreg[k] || (agreg[k] = { turma: sl.turma, disciplina: sep.disciplina, docente: sep.docente, n: 0, dias: new Set(), ppcId: casamentos.length === 1 ? casamentos[0].ppcId : '', ppcs: casamentos });
      cur.n++; cur.dias.add(sl.dia);
    });
    const lista = Object.values(agreg).sort((x, y) => x.disciplina.localeCompare(y.disciplina, 'pt-BR'));
    // Marca o que já está no PIT (mesmo PPC + componente, ou mesma turma+disciplina sem PPC).
    // Já adicionada: mesma disciplina já lançada no PIT (qualquer turma/PPC).
    // Na sugestão, a "turma" da grade pode virar curso do PPC ao adicionar — por isso
    // comparamos por componente (e, quando houver PPC único, também por ppcId).
    const compsNoPit = new Set((p.aulas || []).map((a) => nt(a.componente)));
    const turmasNoPit = new Set((p.aulas || []).map((a) => nt(a.curso || '') + '|' + nt(a.componente)));
    lista.forEach((x) => {
      x.jaAdicionada = turmasNoPit.has(nt(x.turma) + '|' + nt(x.disciplina)) || compsNoPit.has(nt(x.disciplina));
    });
    const rotuloBusca = (p.identificadorHorario || p.professor || '').trim();
    h += `<section class="bloco"><h2>Sugestões para "${esc(rotuloBusca)}" (${lista.length})</h2>`;
    if (!lista.length) h += '<p>Nenhum horário encontrado com este nome. Confira se o nome na célula é uma das palavras do nome do professor (ex.: HÍTALO) ou ajuste “nome na grade” no PIT.</p>';
    const jaCount = lista.filter((x) => x.jaAdicionada).length;
    h += `<p class="pequeno">${jaCount ? jaCount + ' sugestão(ões) já adicionada(s) ao PIT (marcadas abaixo).' : 'Marque uma ou várias disciplinas e adicione ao PIT.'}</p>`;
    h += `<div class="table-wrap"><table><thead><tr><th><span class="sr-only">Selecionar</span></th><th>Turma</th><th>Disciplina</th><th>Docente na grade</th><th>Aulas/semana</th><th>C.H (h-relógio)</th><th></th></tr></thead><tbody>`;
    lista.forEach((x, i) => {
      const chs = r2(x.n * 50 / 60);
      const rotPpc = x.ppcs && x.ppcs.length ? x.ppcs.map((c) => 'PPC ' + c.ano + ' · ' + c.minutos + ' min').join(' ou ') : 'sem PPC';
      const marca = x.jaAdicionada ? '<span class="badge-ok" title="Já está no PIT">✔ já no PIT</span>' : '';
      h += `<tr${x.jaAdicionada ? ' class="linha-adicionada"' : ''}><td><input type="checkbox" class="sug-check" data-sug="${i}" ${x.jaAdicionada ? 'disabled' : ''} aria-label="Selecionar ${esc(x.disciplina)}"></td><td>${esc(x.turma)}</td><td>${esc(x.disciplina)}<div class="pequeno">${esc(rotPpc)}</div></td><td>${esc(x.docente)}</td><td>${x.n}</td><td>${fmt(chs)}</td><td>${x.jaAdicionada ? marca : `<button data-act="addSug" data-i="${i}">Adicionar</button>`}</td></tr>`;
    });
    h += `</tbody></table></div><div class="botoes"><button class="primario" data-act="addSugSel">Adicionar selecionadas ao PIT</button> <button data-act="selSugTodas">Marcar todas</button> <button data-act="go" data-view="editor">Voltar ao PIT</button></div></section>`;
    sugestoes = lista.map((x) => ({ turma: x.turma, disciplina: x.disciplina, ppcId: x.ppcId || '', ppcs: x.ppcs || [], chSemanal: r2(x.n * 50 / 60) }));
    return h;
  }

  // Monta a aula a partir da sugestão, com CH/minutagem DO PPC casado (se único).
  function montaAulaHorario(s) {
    const nova = { id: uid(), ppcId: s.ppcId || '', curso: s.turma, componente: s.disciplina, periodo: '', chTotal: '', chSemanal: s.chSemanal, chPrep: s.chSemanal, obs: 'Horário' };
    const cands = s.ppcs && s.ppcs.length ? s.ppcs : casarPpcsDaDisciplina(s.disciplina);
    if (cands.length === 1) {
      const v = autoCH(cands[0].comp, cands[0].ppc);
      nova.ppcId = cands[0].ppcId; nova.curso = cands[0].ppc.curso_nome; nova.periodo = cands[0].comp.periodo == null ? '' : cands[0].comp.periodo;
      nova.chTotal = v.chTotal; nova.chSemanal = v.chSemanal; nova.chPrep = v.chSemanal; nova.aulasSemana = v.aulas; nova.minutosHoraAula = v.minutos; nova.anoPPC = cands[0].ppc.ano_aprovacao;
      nova.obs = 'Horário · PPC ' + cands[0].ppc.ano_aprovacao + ' (' + v.minutos + ' min/aula)';
    } else if (cands.length > 1) {
      nova.obs = 'Horário · existe em ' + cands.map((c) => 'PPC ' + c.ano).join(' e ') + ': escolha a versão';
    }
    return nova;
  }

  // ---------- eventos ----------
  function setPath(obj, f, val) { obj[f] = val; }

  function attachEvents() {
    document.addEventListener('click', (e) => { if (acaoAcessibilidade(e)) e.preventDefault(); });
    const app = $('#app');
    const nav = $('#nav');
    nav.addEventListener('click', (e) => { const b = e.target.closest('button[data-view]'); if (b) go(b.dataset.view); });

    app.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const act = b.dataset.act;
      const p = pit();
      if (act === 'comoUsarToggle') {
        comoUsarAberto = !comoUsarAberto;
        try { localStorage.setItem(COLAPSO_KEY, comoUsarAberto ? '1' : '0'); } catch (e) { /* ignora */ }
        render();
      }
      else if (act === 'novoPit') { const q = novoPit(null); db.pits[q.id] = q; cur = q.id; save(); go('editor'); }
      else if (act === 'abrir') { cur = b.dataset.id; save(); go('editor'); }
      else if (act === 'radAbrir') { cur = b.dataset.id; save(); go('rad'); }
      else if (act === 'copiar') {
        const base = db.pits[b.dataset.id]; const q = novoPit(base); db.pits[q.id] = q; cur = q.id; save();
        msgGlobal = `PIT ${q.semestre} criado a partir de ${base.semestre}. Revise aulas e atividades.`; go('editor');
      }
      else if (act === 'excluir') { if (confirm('Excluir este PIT e seu RAD?')) { delete db.pits[b.dataset.id]; if (cur === b.dataset.id) cur = null; save(); go('inicio'); } }
      else if (act === 'xlsx' || act === 'xlsxPit') { cur = b.dataset.id || cur; save(); exportXlsxUm(db.pits[cur], 'pit'); }
      else if (act === 'xlsxRad') { cur = b.dataset.id || cur; save(); exportXlsxUm(db.pits[cur], 'rad'); }
      else if (act === 'odt' || act === 'odtPit') { cur = b.dataset.id || cur; save(); exportOdtUm(db.pits[cur], 'pit'); }
      else if (act === 'odtRad') { cur = b.dataset.id || cur; save(); exportOdtUm(db.pits[cur], 'rad'); }
      else if (act === 'pdf' || act === 'pdfPit') { cur = b.dataset.id || cur; save(); exportPdfUm(db.pits[cur], 'pit'); }
      else if (act === 'pdfRad') { cur = b.dataset.id || cur; save(); exportPdfUm(db.pits[cur], 'rad'); }
      else if (act === 'zipRad') { cur = b.dataset.id || cur; save(); exportZipRad(db.pits[cur]); }
      else if (act === 'go') go(b.dataset.view);
      else if (act === 'print') window.print();
      else if (act === 'exportJson') exportJson();
      else if (act === 'limparAbrir') {
        const painel = document.getElementById('limpar-painel');
        if (!painel) return;
        const np = document.getElementById('limpar-n-pits'); if (np) np.textContent = '(' + Object.keys(db.pits || {}).length + ')';
        const nh = document.getElementById('limpar-n-horario'); if (nh) nh.textContent = '(' + ((db.horario && db.horario.slots) ? db.horario.slots.length : 0) + ' horários)';
        const nport = document.getElementById('limpar-n-port'); if (nport) nport.textContent = '(' + (db.portarias || []).length + ')';
        painel.hidden = !painel.hidden;
        const primeiro = painel.querySelector('.limpar-check'); if (primeiro && !painel.hidden) primeiro.focus();
      }
      else if (act === 'limparCancelar') {
        const painel = document.getElementById('limpar-painel'); if (painel) painel.hidden = true;
      }
      else if (act === 'limparConfirmar') {
        const marcadas = Array.from(document.querySelectorAll('.limpar-check:checked')).map((el) => el.value);
        if (!marcadas.length) { msgGlobal = 'Marque ao menos um item para apagar.'; render(); return; }
        const rotulos = { pits: 'PITs e RADs', anexos: 'anexos do RAD', horario: 'horário importado', portarias: 'portarias', prefs: 'preferências' };
        if (!confirm('Apagar: ' + marcadas.map((m) => rotulos[m] || m).join(', ') + '?\n\nEsta ação NÃO pode ser desfeita neste navegador.')) return;
        const partes = [];
        if (marcadas.includes('pits')) { db.pits = {}; db.atual = null; cur = null; sugestoes = []; partes.push('PITs/RADs'); }
        if (marcadas.includes('anexos')) { Object.values(db.pits || {}).forEach((pp) => { pp.anexos = []; }); partes.push('anexos'); }
        if (marcadas.includes('horario')) { db.horario = null; partes.push('horário'); }
        if (marcadas.includes('portarias')) { db.portarias = []; partes.push('portarias'); }
        if (marcadas.includes('prefs')) { try { localStorage.removeItem(PREF_KEY); } catch (e) { /* ignora */ } prefs = { fonte: 1, contraste: false }; partes.push('preferências'); }
        save(); aplicarPrefs();
        msgGlobal = 'Apagado: ' + partes.join(', ') + '.';
        go('inicio');
      }
      else if (act === 'add' && p) { const l = b.dataset.lista; const novo = l === 'aulas' ? { id: uid(), ppcId: '', curso: '', componente: '', periodo: '', chTotal: 0, chSemanal: 0, chPrep: 0 } : l === 'apoio' ? { id: uid(), atividadeId: '', atividade: '', local: '', portaria: '', chSemanal: 0 } : { id: uid(), atividadeId: '', atividade: '', portaria: '', inicio: '', fim: '', chSemanal: 0, status: '', relato: '' }; if (l === 'pesquisa' || l === 'extensao') novo.atividade = ''; p[l].push(novo); save(); render(); }
      else if (act === 'addAula' && p) { p.aulas.push({ id: uid(), ppcId: '', curso: '', componente: '', periodo: '', chTotal: 0, chSemanal: 0, chPrep: 0 }); save(); render(); }
      else if (act === 'del' && p) { p[b.dataset.lista].splice(+b.dataset.i, 1); save(); render(); }
      else if (act === 'addNP' && p) { p.naoPrevistas.push({ descricao: '', chSemanal: 0, comprovacao: '' }); save(); render(); }
      else if (act === 'delNP' && p) { p.naoPrevistas.splice(+b.dataset.i, 1); save(); render(); }
      else if (act === 'addPort') { db.portarias.push({ id: uid(), texto: '', atividade: '', inicio: '', fim: '', chSemanal: '' }); save(); render(); }
      else if (act === 'delAnexo' && p) { if (confirm('Remover este anexo do RAD?')) { (p.anexos || []).splice(+b.dataset.i, 1); save(); render(); } }
      else if (act === 'verAnexo' && p) { const a = (p.anexos || [])[+b.dataset.i]; if (a && a.dados) window.open(a.dados, '_blank'); }
      else if (act === 'delPort') { db.portarias.splice(+b.dataset.i, 1); save(); render(); }
      else if (act === 'sugerirHorario') go('horario');
      else if (act === 'addSug' && p) {
        const s = sugestoes[+b.dataset.i];
        if (s) { p.aulas.push(montaAulaHorario(s)); save(); msgGlobal = 'Aula adicionada a partir do horário.'; go('editor'); }
      }
      else if (act === 'addSugSel' && p) {
        const marcadas = Array.from(document.querySelectorAll('.sug-check:checked')).map((el) => +el.dataset.sug).filter((i) => !isNaN(i));
        if (!marcadas.length) { msgGlobal = 'Marque ao menos uma disciplina para adicionar.'; render(); return; }
        marcadas.forEach((i) => { const s = sugestoes[i]; if (s) p.aulas.push(montaAulaHorario(s)); });
        save(); msgGlobal = marcadas.length + ' aula(s) adicionada(s) a partir do horário.'; go('editor');
      }
      else if (act === 'selSugTodas') {
        document.querySelectorAll('.sug-check:not(:disabled)').forEach((el) => { el.checked = true; });
      }
    });

    app.addEventListener('change', (e) => {
      const t = e.target;
      const p = pit();
      if (t.dataset.act === 'importPit') return importPit(t.files[0]);
      if (t.dataset.act === 'importJson') return importJson(t.files[0]);
      if (t.dataset.act === 'importHorario') return importHorario(t.files[0]);
      if (t.dataset.act === 'importPortarias') return importPortarias(t.files);
      if (t.dataset.act === 'importAnexos') { importarAnexos(t.files); return; }
      if (!p && !t.dataset.port) return;
      const val = t.type === 'checkbox' ? t.checked : (t.dataset.num ? num(t.value) : t.value);

      if (t.dataset.act === 'setPpc') { // troca PPC: limpa componente
        const a = p.aulas[+t.dataset.i]; a.ppcId = t.value; const pp = ppcPorId(t.value);
        if (pp) { a.curso = pp.curso_nome; const c = pp.componentes[0]; if (c) aplicaComponente(a, c, pp); }
        save(); render(); return;
      }
      if (t.dataset.act === 'setComp') {
        const a = p.aulas[+t.dataset.i]; const pp = ppcPorId(a.ppcId);
        const opt = t.selectedOptions[0];
        const c = pp.componentes.find((x) => x.nome === t.value && String(x.periodo == null ? '' : x.periodo) === String(opt.dataset.periodo));
        if (c) aplicaComponente(a, c, pp);
        save(); render(); return;
      }
      if (t.dataset.act === 'setCat') {
        const lista = t.dataset.lista; const it = p[lista][+t.dataset.i]; const c = CATID[t.value];
        it.atividadeId = t.value; if (c) { it.atividade = c.nome; }
        save(); render(); return;
      }
      if (t.dataset.act === 'portaria') {
        const pt = db.portarias.find((x) => x.id === t.value); if (!pt) return;
        const it = p[t.dataset.lista][+t.dataset.i];
        it.portaria = pt.texto; if (pt.inicio) it.inicio = pt.inicio; if (pt.fim) it.fim = pt.fim; if (pt.chSemanal) it.chSemanal = num(pt.chSemanal); if (pt.atividade && !it.atividade) it.atividade = pt.atividade;
        if (it.local !== undefined) it.local = pt.texto;
        save(); render(); return;
      }
      if (t.dataset.port !== undefined) { const x = db.portarias[+t.dataset.port]; x[t.dataset.f] = val; save(); return; }
      if (t.dataset.np !== undefined) { const x = p.naoPrevistas[+t.dataset.np]; x[t.dataset.f] = val; save(); return; }
      if (t.dataset.rad) { const rad = p.rad || (p.rad = {}); rad[t.dataset.rad] = rad[t.dataset.rad] || {}; rad[t.dataset.rad][t.dataset.f] = t.value; save(); return; }
      if (t.dataset.lista) { const it = p[t.dataset.lista][+t.dataset.i]; it[t.dataset.f] = val; if (t.dataset.f === 'chSemanal' && t.dataset.lista === 'aulas' && it.chPrep === undefined) it.chPrep = val; save(); render(); return; }
      if (t.dataset.k) { p[t.dataset.k] = val; save(); render(); return; }
    });
  }

  // ---------- import / export ----------
  function lerArquivo(file, cb) { const fr = new FileReader(); fr.onload = () => cb(new Uint8Array(fr.result)); fr.readAsArrayBuffer(file); }

  function importXlsx(file) {
    if (!file) return;
    lerArquivo(file, (bytes) => {
      try {
        const wb = XLSX.read(bytes, { type: 'array', cellDates: false });
        const sh = wb.Sheets['PIT'] || wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(sh, { header: 1, raw: true, defval: '' });
        const p = parsePitRows(rows, file.name);
        p.origem = 'xlsx';
        db.pits[p.id] = p; cur = p.id;
        // RAD do semestre importado gerado automaticamente a partir do PIT
        p.rad = {};
        save();
        msgGlobal = `PIT ${p.semestre || ''} importado (${p.aulas.length} aulas, ${p.apoio.length + p.pesquisa.length + p.extensao.length + p.adm.length} atividades). RAD gerado a partir dele.`;
        go('rad');
      } catch (err) { alert('Não foi possível ler o arquivo: ' + err.message); }
    });
  }

  // Lê o texto de um .txt/.pdf de portaria (pdf.js carregado como módulo em vendor/).
  async function textoDoArquivoPortaria(file) {
    const ehPdf = /\.pdf$/i.test(file.name) || file.type === 'application/pdf';
    if (!ehPdf) return await file.text();
    const pdfjs = await window.__pitPdfReady;
    if (!pdfjs) throw new Error('Biblioteca de PDF não carregada. Use .txt ou tente novamente.');
    try { pdfjs.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.mjs'; } catch (e) { /* noop */ }
    const buf = await file.arrayBuffer();
    const doc = await pdfjs.getDocument({ data: buf }).promise;
    const partes = [];
    for (let pg = 1; pg <= doc.numPages; pg++) {
      const conteudo = await (await doc.getPage(pg)).getTextContent();
      let linha = '';
      conteudo.items.forEach((it) => {
        linha += it.str;
        if (it.hasEOL) { linha += '\n'; }
        else linha += ' ';
      });
      partes.push(linha);
    }
    return partes.join('\n');
  }
  // Extrai nº/data/atividade de uma portaria a partir do texto.
  function extrairPortaria(texto, nomeArquivo) {
    const limpo = String(texto || '').replace(/\s+/g, ' ').trim();
    if (!limpo) return null;
    const mNum = limpo.match(/portaria[^.]{0,60}?n[º°o]\.?\s*([0-9]+(?:[./][0-9]+)*)/i)
      || limpo.match(/portaria\s+([0-9]+(?:[./][0-9]+)*)/i);
    const mData = limpo.match(/(\d{1,2})\s+de\s+(janeiro|fevereiro|março|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\s+de\s+(\d{4})/i);
    const MESES = { janeiro: 1, fevereiro: 2, marco: 3, abril: 4, maio: 5, junho: 6, julho: 7, agosto: 8, setembro: 9, outubro: 10, novembro: 11, dezembro: 12 };
    let inicio = '';
    if (mData) { const mm = MESES[nt(mData[2])] || 1; inicio = `${mData[3]}-${String(mm).padStart(2, '0')}-${String(+mData[1]).padStart(2, '0')}`; }
    const mAtiv = limpo.match(/(?:designa|institui|nomeia|constitui)[^.]{0,120}/i);
    const atividade = mAtiv ? mAtiv[0].trim().slice(0, 120) : '';
    const cab = mNum ? `Portaria nº ${mNum[1]}` : (nomeArquivo || 'Portaria');
    const textoPort = (cab + (mData ? `, de ${mData[1]} de ${mData[2]} de ${mData[3]}` : '')).trim();
    return { texto: textoPort, atividade, inicio, fim: '' };
  }
  async function importPortarias(files) {
    const lista = Array.from(files || []);
    if (!lista.length) return;
    let novas = 0, jaTinham = 0;
    for (const f of lista) {
      try {
        const txt = await textoDoArquivoPortaria(f);
        const ex = extrairPortaria(txt, f.name.replace(/\.[^.]+$/, ''));
        if (!ex) continue;
        if (db.portarias.some((x) => x.texto === ex.texto)) { jaTinham++; continue; }
        db.portarias.push({ id: uid(), texto: ex.texto, atividade: ex.atividade, inicio: ex.inicio, fim: ex.fim || '', chSemanal: '' });
        novas++;
      } catch (e) { alert('Não foi possível ler ' + f.name + ': ' + e.message); }
    }
    save();
    msgGlobal = novas ? `${novas} portaria(s) importada(s)${jaTinham ? `, ${jaTinham} já cadastrada(s)` : ''}. Confira no RAD.` : 'Nenhuma portaria nova importada.';
    render();
  }

  // ---------- importação de PIT em ODT ----------
  // Lê content.xml (via JSZip), monta as linhas NO MESMO formato aceito por parsePitRows
  // e reaproveita toda a lógica de seções/casamento de PPC. Aceita também ODTs do
  // LibreOffice/Word com tabelas semelhantes (cabeçalho + seções por nome).
  function odtTextoCelula(cell) {
    const ps = [];
    Array.from(cell.childNodes).forEach((no) => {
      if (no.localName === 'p' || no.localName === 'h') {
        const t = String(no.textContent || '').replace(/\s+/g, ' ').trim();
        if (t) ps.push(t);
      }
    });
    if (ps.length) return ps.join(' ');
    return String(cell.textContent || '').replace(/\s+/g, ' ').trim();
  }
  function linhasDoOdt(xmlStr) {
    const doc = new DOMParser().parseFromString(xmlStr, 'text/xml');
    const NS_T = 'urn:oasis:names:tc:opendocument:xmlns:table:1.0';
    const NS_O = 'urn:oasis:names:tc:opendocument:xmlns:office:1.0';
    const tabelas = Array.from(doc.getElementsByTagNameNS(NS_T, 'table'));
    // Escolhe a tabela do PIT (a que contém "PLANO INDIVIDUAL" ou "COMPONENTES CURRICULARES");
    // arquivos do nosso exportador têm uma tabela só.
    let tabela = null;
    tabelas.forEach((t) => {
      const txt = t.textContent || '';
      if (!tabela && (/PLANO INDIVIDUAL/i.test(txt) || /COMPONENTES CURRICULARES/i.test(txt))) tabela = t;
    });
    if (!tabela && tabelas.length) tabela = tabelas[0];
    if (!tabela) throw new Error('Nenhuma tabela encontrada no ODT.');
    const linhas = [];
    Array.from(tabela.children).filter((n) => n.localName === 'table-row').forEach((tr) => {
      const cells = [];
      Array.from(tr.children).filter((n) => n.localName === 'table-cell' || n.localName === 'covered-table-cell').forEach((cell) => {
        const span = parseInt(cell.getAttribute('table:number-columns-spanned') || '1', 10) || 1;
        let val = (cell.localName === 'covered-table-cell') ? '' : odtTextoCelula(cell);
        // Números do nosso exportador: o texto visível vem formatado ("60"), mas o valor
        // canônico está em office:value — prefira-o (e datas já vêm como texto dd/mm/aaaa).
        const vt = cell.getAttributeNS(NS_O, 'value-type');
        let ov = cell.getAttributeNS(NS_O, 'value');
        if (ov == null) { const m2 = String(cell.outerHTML || '').match(/office:value="([^"]+)"/); if (m2) ov = m2[1]; }
        if (vt === 'float' && ov != null) val = ov;
        // Texto formatado em pt-BR ("2,49", "1.234") pode virar número também:
        if (vt === 'float' && val === '') val = ov;
        // Se o texto visível já é numérico puro, preserva só dígitos (remove pontos de milhar).
        if (/^-?[0-9][0-9.,]*$/.test(String(val).trim()) && vt === 'float') val = String(val).trim().replace(/\.(?=[0-9]{3}(\D|$))/g, '').replace(',', '.');
        cells.push(val);
      });
      linhas.push(cells);
    });
    return linhas;
  }
  // Datas do ODT (dd/mm/aaaa ou aaaa-mm-dd) -> serial de planilha, p/ reusar parsePitRows.
  function serialDeData(v) {
    const t = String(v || '').trim();
    let m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    let iso = m ? `${m[3]}-${String(+m[2]).padStart(2, '0')}-${String(+m[1]).padStart(2, '0')}` : t;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return v;
    const dt = new Date(iso + 'T00:00:00Z');
    if (isNaN(dt)) return v;
    return String(Math.round((dt - Date.UTC(1899, 11, 30)) / 86400000));
  }
  function importOdt(file) {
    if (!file) return;
    lerArquivo(file, async (bytes) => {
      try {
        if (typeof JSZip === 'undefined') throw new Error('Biblioteca de leitura (JSZip) não carregada.');
        const zip = await JSZip.loadAsync(bytes);
        const arq = zip.file('content.xml');
        if (!arq) throw new Error('content.xml não encontrado (arquivo .odt inválido?).');
        const xml = await arq.async('string');
        const linhas = linhasDoOdt(xml).map((r) => r.map((c) => serialDeData(c)));
        const p = parsePitRows(linhas, file.name);
        p.origem = 'odt';
        db.pits[p.id] = p; cur = p.id; p.rad = {};
        save();
        msgGlobal = `PIT ${p.semestre || ''} importado do ODT (${p.aulas.length} aulas, ${p.apoio.length + p.pesquisa.length + p.extensao.length + p.adm.length} atividades). RAD gerado a partir dele.`;
        go('rad');
      } catch (err) { alert('Não foi possível ler o ODT: ' + err.message); }
    });
  }

  // ---------- importação de PIT em DOCX / MD ----------
  // DOCX: word/document.xml com tabelas w:tbl (uma célula física por entrada, como no ODT).
  function linhasDoDocx(xmlStr) {
    const doc = new DOMParser().parseFromString(xmlStr, 'text/xml');
    const NS_W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
    const tabelas = Array.from(doc.getElementsByTagNameNS(NS_W, 'tbl'));
    let tabela = null;
    tabelas.forEach((t) => { const txt = t.textContent || ''; if (!tabela && (/PLANO INDIVIDUAL/i.test(txt) || /COMPONENTES CURRICULARES/i.test(txt))) tabela = t; });
    if (!tabela && tabelas.length) tabela = tabelas[0];
    if (!tabela) throw new Error('Nenhuma tabela encontrada no DOCX.');
    const linhas = [];
    Array.from(tabela.children).filter((n) => n.localName === 'tr').forEach((tr) => {
      const cells = [];
      Array.from(tr.children).filter((n) => n.localName === 'tc').forEach((tc) => {
        const ps = [];
        Array.from(tc.childNodes).forEach((no) => {
          if (no.localName === 'p') { const t = String(no.textContent || '').replace(/\s+/g, ' ').trim(); if (t) ps.push(t); }
          else if (no.localName === 'tbl') { /* tabela aninhada: ignora o conteúdo interno */ }
        });
        cells.push(ps.join(' '));
      });
      linhas.push(cells);
    });
    return linhas;
  }
  // MD: tabelas Markdown (| a | b |) ou texto com seções "## AULAS" etc.
  function linhasDoMd(texto) {
    const linhas = [];
    let secao = '';
    String(texto || '').split(/\r?\n/).forEach((raw) => {
      const linha = raw.trim();
      if (!linha) return;
      if (/^#{1,6}\s+/.test(linha)) { secao = nt(linha.replace(/^#+\s+/, '')); linhas.push([linha.replace(/^#+\s+/, '')]); return; }
      if (/^\|.*\|\s*$/.test(linha)) {
        if (/^\|[\s:|-]+\|$/.test(linha)) return; // separador da tabela
        const celulas = linha.replace(/^\|/, '').replace(/\|\s*$/, '').split('|').map((c) => c.replace(/\s+/g, ' ').trim());
        if (/^[-: ]+$/.test(celulas.join(''))) return;
        linhas.push(celulas);
        return;
      }
      // Linhas de texto "Chave: valor" do cabeçalho de documentos simples em MD
      const mk = linha.match(/^([^:|]{2,40})\s*:\s*(.+)$/);
      if (mk && linhas.length < 12) linhas.push([mk[1].trim(), mk[2].trim()]);
    });
    return linhas;
  }
  // Importador unificado: detecta o formato e reaproveita parsePitRows.
  async function importPit(file) {
    if (!file) return;
    const nome = String(file.name || '');
    const ehMd = /\.(md|markdown|txt)$/i.test(nome) || /text\/(markdown|plain)/.test(file.type || '');
    if (ehMd) {
      try {
        const texto = await file.text();
        const linhas = linhasDoMd(texto).map((r) => r.map((c) => serialDeData(c)));
        const p = parsePitRows(linhas, nome);
        p.origem = 'md';
        db.pits[p.id] = p; cur = p.id; p.rad = {};
        save();
        msgGlobal = `PIT ${p.semestre || ''} importado do Markdown (${p.aulas.length} aulas, ${p.apoio.length + p.pesquisa.length + p.extensao.length + p.adm.length} atividades). RAD gerado a partir dele.`;
        go('rad');
      } catch (err) { alert('Não foi possível ler o Markdown: ' + err.message); }
      return;
    }
    const ehDocx = /\.docx$/i.test(nome);
    if (ehDocx) {
      lerArquivo(file, async (bytes) => {
        try {
          if (typeof JSZip === 'undefined') throw new Error('Biblioteca de leitura (JSZip) não carregada.');
          const zip = await JSZip.loadAsync(bytes);
          const arq = zip.file('word/document.xml');
          if (!arq) throw new Error('word/document.xml não encontrado (arquivo .docx inválido?).');
          const xml = await arq.async('string');
          const linhas = linhasDoDocx(xml).map((r) => r.map((c) => serialDeData(c)));
          const p = parsePitRows(linhas, nome);
          p.origem = 'docx';
          db.pits[p.id] = p; cur = p.id; p.rad = {};
          save();
          msgGlobal = `PIT ${p.semestre || ''} importado do Word (${p.aulas.length} aulas, ${p.apoio.length + p.pesquisa.length + p.extensao.length + p.adm.length} atividades). RAD gerado a partir dele.`;
          go('rad');
        } catch (err) { alert('Não foi possível ler o Word: ' + err.message); }
      });
      return;
    }
    // XLSX ou ODT (pela extensão; .odt já tinha importador próprio)
    if (/\.odt$/i.test(nome)) return importOdt(file);
    return importXlsx(file);
  }

  function importHorario(file) {
    if (!file) return;
    lerArquivo(file, (bytes) => {
      const wb = XLSX.read(bytes, { type: 'array' });
      db.horario = { arquivo: file.name, slots: parseHorario(wb) };
      save(); msgGlobal = `Horário importado: ${db.horario.slots.length} horários.`; render();
    });
  }

  function importJson(file) {
    if (!file) return;
    const fr = new FileReader();
    fr.onload = () => { try { const d = JSON.parse(fr.result); if (!d.pits) throw new Error('formato'); db = Object.assign({ portarias: [] }, d); save(); msgGlobal = 'Backup restaurado.'; go('inicio'); } catch (e) { alert('Backup inválido.'); } };
    fr.readAsText(file);
  }

  function exportJson() {
    const blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
    baixar(blob, `pit-rad-backup-${new Date().toISOString().slice(0, 10)}.json`);
  }

  function baixar(blob, nome) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nome; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  // ---------- documento PIT/RAD (mesmo layout da planilha de entrada) ----------
  // Um único modelo gera: .xlsx com estilos e mesclagens (sheets PIT e RAD) e visualização HTML para impressão/PDF.
  const COLS_DOC = 7;                                   // colunas A..G, como na planilha
  const LARG_DOC = [46, 14, 14, 30, 18, 18, 18];        // larguras (caracteres)
  const BORDA_DOC = { top: { style: 'thin', color: { rgb: '000000' } }, bottom: { style: 'thin', color: { rgb: '000000' } }, left: { style: 'thin', color: { rgb: '000000' } }, right: { style: 'thin', color: { rgb: '000000' } } };
  const ESTILO_XLSX = {
    titulo: { font: { bold: true, sz: 14, color: { rgb: '000000' } }, alignment: { horizontal: 'center', vertical: 'center' } },
    rotulo: { font: { bold: true, sz: 10 }, alignment: { vertical: 'center' } },
    valor: { font: { sz: 10 }, alignment: { vertical: 'center', wrapText: true }, border: { bottom: { style: 'thin', color: { rgb: '000000' } } } },
    sec: { font: { bold: true, sz: 11, color: { rgb: '000000' } }, alignment: { vertical: 'center' } },
    th: { font: { bold: true, sz: 9 }, fill: { patternType: 'solid', fgColor: { rgb: 'D9D9D9' } }, border: BORDA_DOC, alignment: { horizontal: 'center', vertical: 'center', wrapText: true } },
    td: { font: { sz: 10 }, border: BORDA_DOC, alignment: { vertical: 'center', wrapText: true } },
    tdn: { font: { sz: 10 }, border: BORDA_DOC, alignment: { horizontal: 'center', vertical: 'center' } },
    tot: { font: { bold: true, sz: 10 }, border: BORDA_DOC, alignment: { horizontal: 'center', vertical: 'center' } },
    totL: { font: { bold: true, sz: 10 }, border: BORDA_DOC, alignment: { vertical: 'center' } },
    nota: { font: { italic: true, sz: 9, color: { rgb: '555555' } }, alignment: { vertical: 'top', wrapText: true } },
    txt: { font: { sz: 10 }, alignment: { vertical: 'top', wrapText: true } },
    assin: { font: { sz: 10 }, alignment: { horizontal: 'center', vertical: 'bottom', wrapText: true }, border: { top: { style: 'thin', color: { rgb: '000000' } } } },
    assinrot: { font: { sz: 9 }, alignment: { horizontal: 'center', vertical: 'bottom', wrapText: true }, border: { top: { style: 'thin', color: { rgb: '000000' } } } },
    cent: { font: { sz: 9 }, alignment: { horizontal: 'center', vertical: 'top', wrapText: true } },
    cab: { font: { sz: 10 }, border: BORDA_DOC, alignment: { vertical: 'center', wrapText: true } },
    logo: {},
    cabctot: { font: { bold: true, sz: 10 }, border: BORDA_DOC, alignment: { horizontal: 'center', vertical: 'center', wrapText: true } },
    vazio: {},
  };

  // Constrói linhas de célula: cada item é {v, st, span}; span = colunas mescladas
  function docNovo() {
    const rows = [], merges = [], alturas = {};
    function linha(itens, altura) {
      const r = rows.length, cells = []; let c = 0;
      (itens || []).forEach((it) => {
        if (it === null || typeof it !== 'object') it = { v: it };
        const span = it.span || 1, st = it.st || 'td';
        cells.push({ c: c, v: it.v == null ? '' : it.v, st: st, span: span });
        if (span > 1) merges.push({ s: { r: r, c: c }, e: { r: r, c: c + span - 1 } });
        c += span;
      });
      if (c > COLS_DOC) throw new Error('linha com mais de ' + COLS_DOC + ' colunas');
      if (altura) alturas[r] = altura;
      rows.push(cells);
    }
    return { rows: rows, merges: merges, alturas: alturas, linha: linha };
  }

  function regimeDoc(reg) {
    const m = { '20h': '( ) 20h   ( ) 40h   ( ) DE', '40h': '( ) 20h   ( X ) 40h   ( ) DE', DE: '( ) 20h   ( ) 40h   ( X ) DE' };
    return m[reg] || reg;
  }

  // Cabeçalho idêntico ao da planilha (linhas 2 a 7)
  function docCabecalho(d, p, titulo, comLogo) {
    const L = d.linha;
    L([]);
    if (comLogo) L([{ v: '', st: 'logo', span: 2 }, { v: titulo, st: 'titulo', span: 5 }], 52);
    else L([{ v: titulo, st: 'titulo', span: 7 }], 26);
    L([{ v: '', st: 'vazio', span: 5 }, { v: 'Semestre', st: 'rotulo' }, { v: p.semestre || '', st: 'valor' }]);
    L([]);
    L([{ v: 'CAMPUS: ' + (p.campus || ''), st: 'cab', span: 4 }, { v: 'COORDENAÇÃO: ' + (p.coordenacao || ''), st: 'cab', span: 3 }]);
    L([{ v: 'PROFESSOR (A): ' + (p.professor || ''), st: 'cab', span: 4 }, { v: (p.grupo || ''), st: 'cabctot' }, { v: 'REGIME DE TRABALHO: ' + regimeDoc(p.regime), st: 'cab', span: 2 }]);
  }

  function docPit(p) {
    const d = docNovo(), L = d.linha, T = ch(p);
    docCabecalho(d, p, 'PLANO INDIVIDUAL DE TRABALHO', true);
    L([]);
    L([{ v: 'AS CARGAS HORÁRIAS DEVERÃO SER INFORMADAS EM HORAS DE 60 MINUTOS', st: 'nota', span: 7 }]);
    L([]);
    // AULAS
    L([{ v: 'AULAS', st: 'sec', span: 7 }], 18);
    L([{ v: 'COMPONENTES CURRICULARES', st: 'th', span: 3 }, { v: 'CURSO', st: 'th' }, { v: 'C.H. TOTAL DO COMPONENTE', st: 'th' }, { v: 'C.H. SEMANAL', st: 'th' }, { v: 'C.H. de PREPARAÇÃO DE AULAS', st: 'th' }], 30);
    let somaTotal = 0;
    p.aulas.forEach((a) => {
      somaTotal += num(a.chTotal);
      L([{ v: a.componente || '', st: 'td', span: 3 }, { v: a.curso || '', st: 'td' }, { v: num(a.chTotal), st: 'tdn' }, { v: num(a.chSemanal), st: 'tdn' }, { v: num(a.chPrep), st: 'tdn' }]);
    });
    L([{ v: 'TOTAL', st: 'totL', span: 3 }, { v: '', st: 'tot' }, { v: r2(somaTotal), st: 'tot' }, { v: r2(T.aulas), st: 'tot' }, { v: r2(T.prep), st: 'tot' }]);
    L([]);
    // APOIO AO ENSINO
    L([{ v: 'ATIVIDADES DE APOIO AO ENSINO', st: 'sec', span: 7 }], 18);
    L([{ v: 'ATIVIDADE', st: 'th', span: 3 }, { v: 'Local/Horário/Portaria', st: 'th' }, { v: '', st: 'th', span: 2 }, { v: 'C.H. Semanal', st: 'th' }], 24);
    p.apoio.forEach((x) => L([{ v: nomeAtividade(x), st: 'td', span: 3 }, { v: x.local || x.portaria || '', st: 'td' }, { v: '', st: 'td', span: 2 }, { v: num(x.chSemanal), st: 'tdn' }]));
    L([{ v: 'TOTAL', st: 'totL', span: 6 }, { v: r2(T.apoio), st: 'tot' }]);
    L([]);
    // PESQUISA
    L([{ v: 'ATIVIDADES DE PESQUISA', st: 'sec', span: 7 }], 18);
    L([{ v: 'Descrição da atividade', st: 'th', span: 6 }, { v: 'C.H. Semanal', st: 'th' }], 24);
    if (!p.pesquisa.length) L([{ v: 'Não se aplica', st: 'td', span: 6 }, { v: '', st: 'tdn' }]);
    p.pesquisa.forEach((x) => L([{ v: nomeAtividade(x), st: 'td', span: 6 }, { v: num(x.chSemanal), st: 'tdn' }]));
    L([{ v: 'TOTAL', st: 'totL', span: 6 }, { v: r2(T.pesquisa), st: 'tot' }]);
    L([]);
    // EXTENSÃO
    L([{ v: 'ATIVIDADES DE EXTENSÃO', st: 'sec', span: 7 }], 18);
    L([{ v: 'Projeto', st: 'th', span: 3 }, { v: 'Tipo de Participação', st: 'th' }, { v: 'Início (M/A)', st: 'th' }, { v: 'Término (M/A)', st: 'th' }, { v: 'C.H. Semanal', st: 'th' }], 24);
    p.extensao.forEach((x) => L([{ v: nomeAtividade(x), st: 'td', span: 3 }, { v: x.tipoParticipacao || '', st: 'td' }, { v: dataBR(x.inicio), st: 'tdn' }, { v: dataBR(x.fim), st: 'tdn' }, { v: num(x.chSemanal), st: 'tdn' }]));
    L([{ v: 'TOTAL', st: 'totL', span: 6 }, { v: r2(T.extensao), st: 'tot' }]);
    L([]);
    // ADMINISTRATIVO-PEDAGÓGICO
    L([{ v: 'ATIVIDADES ADMINISTRATIVO-PEDAGÓGICAS', st: 'sec', span: 7 }], 18);
    L([{ v: 'Atividade', st: 'th', span: 3 }, { v: 'Portaria', st: 'th' }, { v: 'Início (M/A)', st: 'th' }, { v: 'Término (M/A)', st: 'th' }, { v: 'C.H. Semanal', st: 'th' }], 24);
    p.adm.forEach((x) => L([{ v: nomeAtividade(x), st: 'td', span: 3 }, { v: x.portaria || '', st: 'td' }, { v: dataBR(x.inicio), st: 'tdn' }, { v: dataBR(x.fim), st: 'tdn' }, { v: num(x.chSemanal), st: 'tdn' }]));
    L([{ v: 'TOTAL', st: 'totL', span: 6 }, { v: r2(T.adm), st: 'tot' }]);
    L([]);
    // DISTRIBUIÇÃO
    L([{ v: 'DISTRIBUIÇÃO DA CARGA HORÁRIA', st: 'sec', span: 7 }], 18);
    L(['AULAS', 'PREPARAÇÃO DE AULAS', 'APOIO AO ENSINO', 'PESQUISA', 'EXTENSÃO', 'ADMINISTRATIVO PEDAGÓGICO', 'TOTAL/SOMA'].map((t) => ({ v: t, st: 'th' })), 30);
    L([{ v: r2(T.aulas), st: 'tot' }, { v: r2(T.prep), st: 'tot' }, { v: r2(T.apoio), st: 'tot' }, { v: r2(T.pesquisa), st: 'tot' }, { v: r2(T.extensao), st: 'tot' }, { v: r2(T.adm), st: 'tot' }, { v: r2(T.total), st: 'tot' }]);
    L([]);
    // COMPLEMENTO
    L([{ v: 'COMPLEMENTO/OBSERVAÇÕES', st: 'sec', span: 7 }], 18);
    L([{ v: p.observacoes || '', st: 'txt', span: 7 }], 60);
    L([]);
    docAssinaturas(d, [['DOCENTE', 'COORDENAÇÃO', 'DEPARTAMENTO'], ['DIREÇÃO DE PESQUISA', 'DIREÇÃO DE EXTENSÃO', 'DIREÇÃO DE ENSINO']]);
    return d;
  }

  function docRad(p) {
    const d = docNovo(), L = d.linha, rad = p.rad || {};
    const r = (k) => rad[k] || {};
    docCabecalho(d, p, 'RELATÓRIO DE ATIVIDADES DESENVOLVIDAS', true);
    L([]);
    L([{ v: 'TODAS AS ATIVIDADES DESENVOLVIDAS DEVERÃO SER COMPROVADAS (ART. 21)', st: 'nota', span: 7 }]);
    L([]);
    const bloco = (titulo, itens) => {
      L([{ v: titulo, st: 'sec', span: 7 }], 18);
      L([{ v: 'Atividade (conforme PIT)', st: 'th', span: 4 }, { v: 'Status', st: 'th' }, { v: 'Relato e comprovação', st: 'th', span: 2 }], 24);
      if (!itens.length) L([{ v: '—', st: 'td', span: 4 }, { v: '', st: 'td' }, { v: '', st: 'td', span: 2 }]);
      itens.forEach((it) => L([{ v: it.texto, st: 'td', span: 4 }, { v: it.status, st: 'tdn' }, { v: it.relato, st: 'td', span: 2 }], 30));
      L([]);
    };
    bloco('ATIVIDADES DE ENSINO', p.aulas.map((a) => {
      const k = 'aula:' + a.id;
      return { texto: `${a.componente} - ${a.curso || ''} - C.H de ${fmt(a.chSemanal)}hr(s) por semana`, status: r(k).status || '', relato: r(k).relato || '' };
    }));
    const outros = (pref, lista) => lista.map((x) => {
      const k = pref + ':' + x.id;
      return { texto: `${nomeAtividade(x)} - C.H de ${fmt(x.chSemanal)}hr(s) por semana`, status: r(k).status || '', relato: r(k).relato || '' };
    });
    bloco('ATIVIDADES DE APOIO AO ENSINO', outros('apoio', p.apoio));
    bloco('ATIVIDADES DE PESQUISA E INOVAÇÃO', outros('pesquisa', p.pesquisa));
    bloco('ATIVIDADES DE EXTENSÃO', outros('extensao', p.extensao));
    bloco('ATIVIDADES ADMINISTRATIVO-PEDAGÓGICAS', outros('adm', p.adm));
    if ((p.naoPrevistas || []).length) {
      L([{ v: 'ATIVIDADES NÃO PREVISTAS NO PIT (ART. 21 §1º)', st: 'sec', span: 7 }], 18);
      L([{ v: 'Descrição', st: 'th', span: 4 }, { v: 'C.H. semanal', st: 'th' }, { v: 'Comprovação', st: 'th', span: 2 }], 24);
      p.naoPrevistas.forEach((x) => L([{ v: x.descricao || '', st: 'td', span: 4 }, { v: num(x.chSemanal), st: 'tdn' }, { v: x.comprovacao || '', st: 'td', span: 2 }]));
      L([]);
    }
    L([{ v: 'COMPLEMENTO/OBSERVAÇÕES', st: 'sec', span: 7 }], 18);
    L([{ v: p.observacoes || '', st: 'txt', span: 7 }], 60);
    L([]);
    docAssinaturas(d, [['DOCENTE', 'COORDENAÇÃO', 'DEPARTAMENTO'], ['DIREÇÃO DE PESQUISA', 'DIREÇÃO DE EXTENSÃO', 'DIREÇÃO DE ENSINO']]);
    return d;
  }

  function docAssinaturas(d, grupos) {
    // Uma linha por grupo: acima, a linha de assinatura; abaixo, o rótulo.
    // Manter juntas evita que a quebra de página separe a linha do rótulo (PDF/ODT/impressão).
    grupos.forEach((rot) => {
      d.linha([
        { v: rot[0], st: 'assinrot', span: 2 },
        { v: '', st: 'vazio' },
        { v: rot[1], st: 'assinrot', span: 2 },
        { v: '', st: 'vazio' },
        { v: rot[2], st: 'assinrot' },
      ], 30);
      d.linha([]);
    });
  }

  function nomeAtividade(x) {
    return (CATID[x.atividadeId] || {}).nome || x.atividade || x.componente || '';
  }

  // Converte o modelo em planilha .xlsx com estilos, mesclagens e larguras
  function paraXlsx(d, nomeAba) {
    const ws = {};
    let maxR = 0;
    d.rows.forEach((cells, r) => {
      maxR = Math.max(maxR, r);
      cells.forEach((cl) => {
        const estilo = ESTILO_XLSX[cl.st] || ESTILO_XLSX.td;
        for (let k = 0; k < cl.span; k++) {
          const addr = XLSX.utils.encode_cell({ r: r, c: cl.c + k });
          if (k === 0) {
            const isNum = typeof cl.v === 'number';
            const cel = { t: isNum ? 'n' : 's', v: isNum ? cl.v : String(cl.v), s: estilo };
            if (isNum) cel.z = '0.00';
            ws[addr] = cel;
          } else {
            ws[addr] = { t: 's', v: '', s: estilo };
          }
        }
      });
    });
    ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: maxR, c: COLS_DOC - 1 } });
    ws['!merges'] = d.merges;
    ws['!cols'] = LARG_DOC.map((w) => ({ wch: w }));
    ws['!rows'] = Object.keys(d.alturas).map((r) => ({ hpt: d.alturas[r] }));
    return ws;
  }

  // Visualização HTML com as mesmas tabelas (para impressão/PDF)
  function paraHtml(d) {
    const cols = LARG_DOC.map((w) => `<col style="width:${(w / LARG_DOC.reduce((a, b) => a + b, 0) * 100).toFixed(2)}%">`).join('');
    let h = `<table class="doc"><colgroup>${cols}</colgroup>`;
    d.rows.forEach((cells, r) => {
      const alt = d.alturas[r] ? ` style="height:${d.alturas[r]}pt"` : '';
      h += `<tr${alt}>`;
      if (!cells.length) h += `<td colspan="${COLS_DOC}" class="c-vazio"></td>`;
      cells.forEach((cl) => {
        const sp = cl.span > 1 ? ` colspan="${cl.span}"` : '';
        const val = typeof cl.v === 'number' ? fmt(cl.v) : esc(String(cl.v));
        h += `<td class="c-${cl.st}"${sp}>${val}</td>`;
      });
      h += '</tr>';
    });
    return h + '</table>';
  }

  function nomeArquivo(p, tipo) {
    return `${tipo}_${(p.professor || 'docente').replace(/\s+/g, '_')}_${p.semestre || ''}.xlsx`;
  }

  // Logo do IFPE embutida nos arquivos exportados (buscada uma vez, em cache).
  let logoCache = null; // 'data:image/png;base64,...' ou null
  function carregarLogo(cb) {
    if (logoCache !== null) { cb(logoCache); return; }
    fetch('img/logo-anexoii.png').then((r) => r.ok ? r.blob() : Promise.reject(new Error('logo ' + r.status)))
      .then((bl) => { const fr = new FileReader(); fr.onload = () => { logoCache = fr.result; cb(logoCache); }; fr.readAsDataURL(bl); })
      .catch(() => { logoCache = ''; cb(''); });
  }
  function zipCru(arquivos) {
    // arquivos: [{nome, _bytes(Uint8Array)}] ou [{nome, texto}] — ZIP método 0, reutiliza crc32 acima
    const enc = new TextEncoder(), partes = [], central = [];
    let offset = 0;
    const junta = (arrs) => { const n = arrs.reduce((a, b) => a + b.length, 0), out = new Uint8Array(n); let off = 0; arrs.forEach((a) => { out.set(a, off); off += a.length; }); return out; };
    arquivos.forEach((a) => {
      const nome = enc.encode(a.nome), dados = a._bytes || a.bytes || enc.encode(a.texto || ''), crc = crc32(dados);
      const cab = new Uint8Array([0x50, 0x4b, 0x03, 0x04, ...u16(20), ...u16(0), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(dados.length), ...u32(dados.length), ...u16(nome.length), ...u16(0)]);
      partes.push(cab, nome, dados);
      const cen = new Uint8Array([0x50, 0x4b, 0x01, 0x02, ...u16(20), ...u16(20), ...u16(0), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(dados.length), ...u32(dados.length), ...u16(nome.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset)]);
      central.push(cen, nome);
      offset += cab.length + nome.length + dados.length;
    });
    const cenTam = central.reduce((a, b) => a + b.length, 0);
    const fim = new Uint8Array([0x50, 0x4b, 0x05, 0x06, ...u16(0), ...u16(0), ...u16(arquivos.length), ...u16(arquivos.length), ...u32(cenTam), ...u32(offset), ...u16(0)]);
    return junta([...partes, ...central, fim]);
  }
  function injetarLogoXlsx(bytes, dataUrl) {
    // Acrescenta a imagem ao .xlsx (drawingML mínimo) sem recomprimir as partes existentes.
    try {
      const enc = new TextEncoder();
      const b64 = dataUrl.split(',')[1] || '';
      const bin = atob(b64), img = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) img[i] = bin.charCodeAt(i);
      const desenho = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><xdr:twoCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>1</xdr:col><xdr:colOff>95250</xdr:colOff><xdr:row>2</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="1" name="logo-ifpe.png"/><xdr:cNvPicPr/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId1" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="952500" cy="1143000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:twoCellAnchor></xdr:wsDr>`;
      const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image1.png"/></Relationships>`;
      const sheetRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/></Relationships>`;
      // Lê o zip gerado e reconstrói com as partes novas (método 0, sem recomprimir via lib).
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const entradas = [];
      let idx = 0;
      while (idx < bytes.length - 4 && !(bytes[idx] === 0x50 && bytes[idx + 1] === 0x4b && bytes[idx + 2] === 0x05 && bytes[idx + 3] === 0x06)) {
        if (!(bytes[idx] === 0x50 && bytes[idx + 1] === 0x4b && bytes[idx + 2] === 0x03 && bytes[idx + 3] === 0x04)) break;
        const metodo = view.getUint16(idx + 8, true);
        const comp = view.getUint32(idx + 18, true), nomeLen = view.getUint16(idx + 26, true), extraLen = view.getUint16(idx + 28, true);
        const nome = new TextDecoder().decode(bytes.subarray(idx + 30, idx + 30 + nomeLen));
        const dados = bytes.subarray(idx + 30 + nomeLen + extraLen, idx + 30 + nomeLen + extraLen + comp);
        entradas.push({ nome, bytes: new Uint8Array(dados), metodo });
        idx += 30 + nomeLen + extraLen + comp;
      }
      // SheetJS grava tudo em método 0; se houver método 8 (deflate), desiste do logo.
      if (entradas.some((e) => e.metodo === 8)) return bytes;
      const temDrawingsContent = entradas.some((e) => e.nome === '[Content_Types].xml');
      const novas = entradas.filter((e) => e.nome !== 'xl/worksheets/_rels/sheet1.xml.rels');
      novas.push({ nome: 'xl/media/image1.png', bytes: img });
      novas.push({ nome: 'xl/drawings/drawing1.xml', bytes: enc.encode(desenho) });
      novas.push({ nome: 'xl/drawings/_rels/drawing1.xml.rels', bytes: enc.encode(rels) });
      novas.push({ nome: 'xl/worksheets/_rels/sheet1.xml.rels', bytes: enc.encode(sheetRels) });
      // [Content_Types].xml precisa declarar png + drawing
      const ctIdx = novas.findIndex((e) => e.nome === '[Content_Types].xml');
      if (ctIdx >= 0) {
        let ct = new TextDecoder().decode(novas[ctIdx].bytes);
        if (!ct.includes('png')) ct = ct.replace('</Types>', '<Default Extension="png" ContentType="image/png"/><Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>');
        novas[ctIdx].bytes = enc.encode(ct);
      }
      return zipCru(novas);
    } catch (e) { return bytes; }
  }
  function exportXlsxUm(p, qual, done) {
    if (!p) return;
    const wb = XLSX.utils.book_new();
    const aba = qual === 'pit' ? 'PIT' : 'RAD';
    const modelo = qual === 'pit' ? docPit(p) : docRad(p);
    XLSX.utils.book_append_sheet(wb, paraXlsx(modelo, aba), aba);
    const bruto = XLSX.write(wb, { bookType: 'xlsx', type: 'array', cellStyles: true });
    carregarLogo((logo) => {
      let bytes = bruto instanceof ArrayBuffer ? new Uint8Array(bruto) : new Uint8Array(bruto);
      if (logo) bytes = injetarLogoXlsx(bytes, logo);
      baixar(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), nomeArquivo(p, aba === 'PIT' ? 'PIT' : 'RAD'));
      if (done) done();
    });
  }
  function exportXlsx(p) { // compatibilidade com testes antigos (gera PIT)
    exportXlsxUm(p, 'pit');
  }

  // Tela "Documento": PIT e RAD no layout da planilha, para imprimir ou salvar em PDF
  function vDocumento() {
    const p = pit();
    if (!p) return '<section class="bloco"><p>Abra um PIT para visualizar o documento.</p></section>';
    return `<section class="bloco nao-imprimir"><h2>Documento (layout da planilha PIT/RAD)</h2>
      <p class="pequeno">Mesmo formato das planilhas de entrada. O PDF e o .odt abrem em qualquer leitor de texto e de PDF.</p>
      <div class="botoes">
        <button class="primario" data-act="xlsxPit" data-id="${p.id}">PIT planilha (.xlsx)</button>
        <button data-act="odtPit" data-id="${p.id}">PIT texto (.odt)</button>
        <button data-act="pdfPit" data-id="${p.id}">PIT PDF</button>
        <button class="primario" data-act="xlsxRad" data-id="${p.id}">RAD planilha (.xlsx)</button>
        <button data-act="odtRad" data-id="${p.id}">RAD texto (.odt)</button>
        <button data-act="pdfRad" data-id="${p.id}">RAD PDF</button> <button data-act="zipRad" data-id="${p.id}">RAD + anexos (.zip)</button>
        <button data-act="print">Imprimir</button>
      </div></section>
      <section class="bloco doc-wrap"><div class="doc-cab"><img class="doc-logo" src="img/logo-anexoii.png" alt="IFPE" width="91" height="110"><h3>PLANO INDIVIDUAL DE TRABALHO</h3></div>${paraHtml(docPit(p))}</section>
      <section class="bloco doc-wrap" style="page-break-before:always"><div class="doc-cab"><img class="doc-logo" src="img/logo-anexoii.png" alt="IFPE" width="91" height="110"><h3>RELATÓRIO DE ATIVIDADES DESENVOLVIDAS</h3></div>${paraHtml(docRad(p))}</section>`;
  }

  // ---------- ODT (LibreOffice/OpenOffice) a partir do mesmo modelo do documento ----------
  const CRC_TAB = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c >>> 0; }
    return t;
  })();
  function crc32(u8) { let crc = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) crc = CRC_TAB[(crc ^ u8[i]) & 0xFF] ^ (crc >>> 8); return (crc ^ 0xFFFFFFFF) >>> 0; }
  function u16(v) { return [v & 0xFF, (v >>> 8) & 0xFF]; }
  function u32(v) { return [v & 0xFF, (v >>> 8) & 0xFF, (v >>> 16) & 0xFF, (v >>> 24) & 0xFF]; }
  // ZIP sem compressão (método 0): exigido para o arquivo "mimetype" do ODT
  function zipSemCompressao(arquivos) {
    const enc = new TextEncoder(), partes = [], central = [];
    let offset = 0;
    const junta = (arrs) => { const n = arrs.reduce((a, b) => a + b.length, 0), out = new Uint8Array(n); let p = 0; arrs.forEach((a) => { out.set(a, p); p += a.length; }); return out; };
    arquivos.forEach((a) => {
      const nome = enc.encode(a.nome), dados = a._bytes || enc.encode(a.texto), crc = crc32(dados);
      const cab = new Uint8Array([0x50, 0x4b, 0x03, 0x04, ...u16(20), ...u16(0), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(dados.length), ...u32(dados.length), ...u16(nome.length), ...u16(0)]);
      partes.push(cab, nome, dados);
      const cen = new Uint8Array([0x50, 0x4b, 0x01, 0x02, ...u16(20), ...u16(20), ...u16(0), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(dados.length), ...u32(dados.length), ...u16(nome.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset)]);
      central.push(cen, nome);
      offset += cab.length + nome.length + dados.length;
    });
    const cenTam = central.reduce((a, b) => a + b.length, 0);
    const fim = new Uint8Array([0x50, 0x4b, 0x05, 0x06, ...u16(0), ...u16(0), ...u16(arquivos.length), ...u16(arquivos.length), ...u32(cenTam), ...u32(offset), ...u16(0)]);
    return junta([...partes, ...central, fim]);
  }

  const ESC_XML = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  // Estilos ODT por tipo de célula (mesma convenção do .xlsx e da tela)
  const ODT_ESTILO = {
    titulo: { cel: 'cNone', par: 'pTitulo' }, rotulo: { cel: 'cNone', par: 'pNegrito' }, valor: { cel: 'cValor', par: 'pNormal' },
    sec: { cel: 'cSec', par: 'pSec' }, th: { cel: 'cTh', par: 'pTh' }, td: { cel: 'cBorda', par: 'pNormal' },
    tdn: { cel: 'cBorda', par: 'pCentro' }, tot: { cel: 'cTot', par: 'pTotC' }, totL: { cel: 'cTot', par: 'pNegrito' },
    nota: { cel: 'cNone', par: 'pNota' }, txt: { cel: 'cBorda', par: 'pNormal' }, assin: { cel: 'cAssin', par: 'pCentro' },
    cent: { cel: 'cNone', par: 'pCentro' }, logo: { cel: 'cNone', par: 'pLogo' }, cab: { cel: 'cBorda', par: 'pNormal' }, cabctot: { cel: 'cBorda', par: 'pTotC' }, assinrot: { cel: 'cAssin', par: 'pCentro' }, vazio: { cel: 'cNone', par: 'pNormal' },
  };
  function odtConteudo(d) {
    const soma = LARG_DOC.reduce((a, b) => a + b, 0);
    const colunas = LARG_DOC.map((w, i) => `<style:style style:name="col${i}" style:family="table-column"><style:table-column-properties style:column-width="${(w / soma * 17).toFixed(3)}cm"/></style:style>`).join('');
    const estilos = `
<style:style style:name="tabela" style:family="table"><style:table-properties style:width="17cm" table:align="left"/></style:style>
${colunas}
<style:style style:name="cNone" style:family="table-cell"><style:table-cell-properties fo:padding="0.1cm" style:vertical-align="middle"/></style:style>
<style:style style:name="cBorda" style:family="table-cell"><style:table-cell-properties fo:padding="0.1cm" fo:border="0.5pt solid #000000" style:vertical-align="middle"/></style:style>
<style:style style:name="cValor" style:family="table-cell"><style:table-cell-properties fo:padding="0.1cm" fo:border-bottom="0.5pt solid #8a9199" style:vertical-align="middle"/></style:style>
<style:style style:name="cSec" style:family="table-cell"><style:table-cell-properties fo:padding="0.12cm" fo:border="0.5pt solid #000000" style:vertical-align="middle"/></style:style>
<style:style style:name="cTh" style:family="table-cell"><style:table-cell-properties fo:padding="0.1cm" fo:background-color="#d9d9d9" fo:border="0.5pt solid #000000" style:vertical-align="middle"/></style:style>
<style:style style:name="cTot" style:family="table-cell"><style:table-cell-properties fo:padding="0.1cm" fo:border="0.5pt solid #000000" style:vertical-align="middle"/></style:style>
<style:style style:name="cAssin" style:family="table-cell"><style:table-cell-properties fo:padding="0.1cm" fo:border-top="0.75pt solid #000000" style:vertical-align="top"/></style:style>
<style:style style:name="pTitulo" style:family="paragraph"><style:paragraph-properties fo:text-align="center"/><style:text-properties fo:font-size="14pt" fo:font-weight="bold" fo:color="#000000"/></style:style>
<style:style style:name="pNegrito" style:family="paragraph"><style:text-properties fo:font-weight="bold"/></style:style>
<style:style style:name="pNormal" style:family="paragraph"><style:text-properties fo:font-size="10pt"/></style:style>
<style:style style:name="pCentro" style:family="paragraph"><style:paragraph-properties fo:text-align="center"/><style:text-properties fo:font-size="10pt"/></style:style>
<style:style style:name="pSec" style:family="paragraph"><style:text-properties fo:font-size="11pt" fo:font-weight="bold" fo:color="#000000"/></style:style>
<style:style style:name="pTh" style:family="paragraph"><style:paragraph-properties fo:text-align="center"/><style:text-properties fo:font-size="9pt" fo:font-weight="bold"/></style:style>
<style:style style:name="pTotC" style:family="paragraph"><style:paragraph-properties fo:text-align="center"/><style:text-properties fo:font-size="10pt" fo:font-weight="bold"/></style:style>
<style:style style:name="pNota" style:family="paragraph"><style:text-properties fo:font-size="9pt" fo:font-style="italic" fo:color="#555555"/></style:style>
<style:style style:name="pLogo" style:family="paragraph"><style:paragraph-properties fo:text-align="left"/></style:style>
<style:style style:name="frLogo" style:family="graphic"><style:graphic-properties style:vertical-pos="middle" style:vertical-rel="paragraph" style:horizontal-pos="left" style:horizontal-rel="paragraph"/></style:style>
<style:style style:name="pQuebra" style:family="paragraph" style:parent-style-name="pNormal"><style:paragraph-properties fo:break-before="page"/></style:style>`;
    const linhas = d.rows.map((cells) => {
      if (!cells.length) return `<table:table-row>${'<table:table-cell/>'.repeat(COLS_DOC)}</table:table-row>`;
      let xml = '<table:table-row>';
      cells.forEach((cl) => {
        const e = ODT_ESTILO[cl.st] || ODT_ESTILO.td;
        const sp = cl.span > 1 ? ` table:number-columns-spanned="${cl.span}"` : '';
        const isNum = typeof cl.v === 'number';
        const val = isNum ? fmt(cl.v) : ESC_XML(cl.v);
        const tipo = isNum ? ` office:value-type="float" office:value="${cl.v}"` : ' office:value-type="string"';
        const conteudo = cl.st === 'logo' ? '__LOGO_CELULA__' : val;
        xml += `<table:table-cell table:style-name="${e.cel}"${sp}${tipo}><text:p text:style-name="${e.par}">${conteudo}</text:p></table:table-cell>`;
        for (let k = 1; k < cl.span; k++) xml += '<table:covered-table-cell/>';
      });
      return xml + '</table:table-row>';
    }).join('\n');
    const colDefs = LARG_DOC.map((_, i) => `<table:table-column table:style-name="col${i}"/>`).join('');
    return { estilos, corpo: `<table:table table:name="Documento" table:style-name="tabela">${colDefs}${linhas}</table:table>` };
  }
  function odtArquivo(modelos, logoB64) {
    const conts = modelos.map((m) => odtConteudo(m));
    const cont = { estilos: conts[0].estilos, corpo: conts.map((c) => logoB64 ? c.corpo.replace('__LOGO_CELULA__', '<draw:frame draw:name="logo-ifpe" draw:style-name="frLogo" draw:z-index="0" svg:width="1.7cm" svg:height="2.05cm"><draw:image xlink:href="Pictures/logo-ifpe.png" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/></draw:frame>') : c.corpo.split('__LOGO_CELULA__').join('')).join('<text:p text:style-name="pQuebra"/>') };
    const ns = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0" xmlns:dc="http://purl.org/dc/elements/1.1/" office:version="1.2"';
    const content = `<?xml version="1.0" encoding="UTF-8"?>\n<office:document-content ${ns}><office:automatic-styles>${cont.estilos}</office:automatic-styles><office:body><office:text>${cont.corpo}</office:text></office:body></office:document-content>`;
    const styles = `<?xml version="1.0" encoding="UTF-8"?>\n<office:document-styles ${ns}><office:styles><style:default-style style:family="paragraph"><style:text-properties style:font-name="Liberation Sans" fo:font-size="10pt" fo:language="pt" fo:country="BR"/></style:default-style></office:styles><office:automatic-styles><style:page-layout style:name="pm1"><style:page-layout-properties fo:page-width="21cm" fo:page-height="29.7cm" fo:margin-top="1.5cm" fo:margin-bottom="1.5cm" fo:margin-left="1.5cm" fo:margin-right="1.5cm"/></style:page-layout></office:automatic-styles><office:master-styles><style:master-page style:name="Standard" style:page-layout-name="pm1"/></office:master-styles></office:document-styles>`;
    const meta = `<?xml version="1.0" encoding="UTF-8"?>\n<office:document-meta ${ns}><office:meta><dc:title>${ESC_XML('PIT e RAD')}</dc:title><dc:language>pt-BR</dc:language></office:meta></office:document-meta>`;
    const manifestoImg = logoB64 ? '<manifest:file-entry manifest:full-path="Pictures/logo-ifpe.png" manifest:media-type="image/png"/>' : '';
    const manifest = `<?xml version="1.0" encoding="UTF-8"?>\n<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2"><manifest:file-entry manifest:full-path="/" manifest:version="1.2" manifest:media-type="application/vnd.oasis.opendocument.text"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/><manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/><manifest:file-entry manifest:full-path="meta.xml" manifest:media-type="text/xml"/>${manifestoImg}</manifest:manifest>`;
    const arquivos = [
      { nome: 'mimetype', texto: 'application/vnd.oasis.opendocument.text' },
      { nome: 'content.xml', texto: content },
      { nome: 'styles.xml', texto: styles },
      { nome: 'meta.xml', texto: meta },
      { nome: 'META-INF/manifest.xml', texto: manifest },
    ];
    if (logoB64) { const bin = atob(logoB64); const arr = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i); arquivos.push({ nome: 'Pictures/logo-ifpe.png', _bytes: arr }); }
    return zipSemCompressao(arquivos);
  }
  // Bytes do .odt de um documento (PIT ou RAD), reusando a logo embutida.
  function odtBytes(p, qual, done) {
    carregarLogo((logo) => {
      const logoB64 = logo ? logo.split(',')[1] : null;
      done(odtArquivo([qual === 'pit' ? docPit(p) : docRad(p)], logoB64), logo);
    });
  }
  // ZIP do RAD: RAD.odt + PIT.odt + anexos/ + portarias.txt
  function exportZipRad(p) {
    if (!p) return;
    odtBytes(p, 'rad', (bytesRad) => {
      odtBytes(p, 'pit', (bytesPit) => {
        const enc = new TextEncoder();
        const arquivos = [
          { nome: 'RAD.odt', _bytes: new Uint8Array(bytesRad) },
          { nome: 'PIT.odt', _bytes: new Uint8Array(bytesPit) },
        ];
        (p.anexos || []).forEach((a) => {
          try {
            const b64 = String(a.dados || '').split(',')[1] || '';
            const bin = atob(b64), arr = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
            arquivos.push({ nome: 'anexos/' + a.nome.replace(/[/\\]/g, '_'), _bytes: arr });
          } catch (e) { /* ignora anexo corrompido */ }
        });
        const linhas = ['PORTARIAS DO RAD', '', ...(p.adm || []).map((x) => `- ${nomeAtividade(x)} — ${x.portaria || 's/ portaria'} (${dataBR(x.inicio)} a ${dataBR(x.fim)})`), '', 'ANEXOS', ...((p.anexos || []).map((a) => `- ${a.nome} (${a.tipo || 'Outros'})`))].join('\n') + '\n';
        arquivos.push({ nome: 'portarias-e-anexos.txt', _bytes: enc.encode(linhas) });
        baixar(new Blob([zipCru(arquivos)], { type: 'application/zip' }), nomeArquivo(p, 'RAD').replace(/\.xlsx$/, '.zip'));
      });
    });
  }

  function exportOdtUm(p, qual) {
    if (!p) return;
    const aba = qual === 'pit' ? 'PIT' : 'RAD';
    carregarLogo((logo) => {
      const logoB64 = logo ? logo.split(',')[1] : null;
      const bytes = odtArquivo([qual === 'pit' ? docPit(p) : docRad(p)], logoB64);
      baixar(new Blob([bytes], { type: 'application/vnd.oasis.opendocument.text' }), nomeArquivo(p, aba).replace(/\.xlsx$/, '.odt'));
    });
  }
  function exportOdt(p) { exportOdtUm(p, 'pit'); }

  // ---------- PDF com tabelas (jsPDF + AutoTable) ----------
  const ESTILO_PDF = {
    titulo: { halign: 'center', fontStyle: 'bold', fontSize: 13, textColor: 0, lineWidth: 0 },
    rotulo: { fontStyle: 'bold', lineWidth: 0 }, valor: { lineWidth: 0.1 },
    sec: { textColor: 0, fontStyle: 'bold', fontSize: 10 },
    th: { fillColor: [217, 217, 217], textColor: 0, fontStyle: 'bold', halign: 'center', fontSize: 7.5 },
    td: {}, tdn: { halign: 'center' },
    tot: { fontStyle: 'bold', halign: 'center' },
    totL: { fontStyle: 'bold' },
    nota: { fontStyle: 'italic', fontSize: 8, lineWidth: 0 }, txt: { valign: 'top' },
    assin: { lineWidth: { top: 0.3, left: 0, right: 0, bottom: 0 }, halign: 'center', valign: 'bottom', fontSize: 8 },
    assinrot: { lineWidth: { top: 0.3, left: 0, right: 0, bottom: 0 }, halign: 'center', valign: 'bottom', fontSize: 7.5 },
    cent: { halign: 'center', fontSize: 8, lineWidth: 0 }, logo: { lineWidth: 0 }, vazio: { lineWidth: 0 }, cab: { fontSize: 9 }, cabctot: { fontStyle: 'bold', halign: 'center', fontSize: 9 },
  };
  function tabelaPdf(pdf, d, inicioY) {
    const corpo = d.rows.map((cells) => {
      if (!cells.length) return [{ content: '', colSpan: COLS_DOC, styles: { lineWidth: 0, minCellHeight: 2 } }];
      return cells.map((cl) => ({
        content: typeof cl.v === 'number' ? fmt(cl.v) : String(cl.v),
        colSpan: cl.span,
        styles: Object.assign({ fontSize: 9 }, ESTILO_PDF[cl.st] || {}),
      }));
    });
    const larguras = {};
    PDF_LARG.forEach((w, i) => { larguras[i] = { cellWidth: w }; });
    // Tabela contínua: o jsPDF quebra entre linhas. Como cada grupo de assinatura
    // é UMA linha (docAssinaturas), linha e rótulo nunca se separam.
    pdf.autoTable({
      body: corpo, startY: inicioY, theme: 'grid', margin: { left: 12, right: 12 },
      styles: { font: 'helvetica', fontSize: 9, cellPadding: 1.6, lineColor: [0, 0, 0], lineWidth: 0.1, textColor: 0, overflow: 'linebreak' },
      columnStyles: larguras,
    });
    return pdf.lastAutoTable ? pdf.lastAutoTable.finalY : undefined;
  }
  // Larguras (mm) das 7 colunas do PDF (A4 retrato, margens 12+12mm => 186mm úteis).
  const PDF_LARG = [48, 17, 17, 32, 20, 20, 32];

  function exportPdfUm(p, qual, done) {
    if (!p) return;
    const jsPDFLib = window.jspdf && window.jspdf.jsPDF;
    if (!jsPDFLib) { alert('Biblioteca de PDF não carregada. Use "Imprimir / salvar em PDF".'); return; }
    const aba = qual === 'pit' ? 'PIT' : 'RAD';
    const pdf = new jsPDFLib({ unit: 'mm', format: 'a4', orientation: 'portrait' });
    pdf.setProperties({ title: aba + ' - ' + (p.professor || '') + ' ' + (p.semestre || ''), subject: aba === 'PIT' ? 'Plano Individual de Trabalho' : 'Relatório de Atividades Desenvolvidas', author: p.professor || '', keywords: 'PIT, RAD, IFPE', creator: 'PIT e RAD IFPE' });
    carregarLogo((logo) => {
      if (logo) { try { pdf.addImage(logo, 'PNG', 12, 8, 22, 26.5); } catch (e) { /* noop */ } }
      tabelaPdf(pdf, qual === 'pit' ? docPit(p) : docRad(p), logo ? 36 : 12);
      pdf.save(nomeArquivo(p, aba).replace(/\.xlsx$/, '.pdf'));
      if (done) done();
    });
  }
  function exportPdf(p) { exportPdfUm(p, 'pit'); }

  // ---------- acessibilidade: tamanho do texto, alto contraste, rótulos e avisos ----------
  const COLAPSO_KEY = 'pitrad.comousar';
  let comoUsarAberto = true;
  try { if (localStorage.getItem(COLAPSO_KEY) === '0') comoUsarAberto = false; } catch (e) { /* ignora */ }
  const PREF_KEY = 'pitrad.prefs';
  let prefs = { fonte: 1, contraste: false };
  try { Object.assign(prefs, JSON.parse(localStorage.getItem(PREF_KEY) || '{}')); } catch (e) { /* ignora */ }
  function aplicarPrefs() {
    const h = document.documentElement;
    h.classList.toggle('fonte-g', prefs.fonte === 2);
    h.classList.toggle('fonte-xg', prefs.fonte === 3);
    h.classList.toggle('contraste', !!prefs.contraste);
    const bt = document.querySelector('[data-pref="contraste"]');
    if (bt) bt.setAttribute('aria-pressed', prefs.contraste ? 'true' : 'false');
    const txt = document.querySelector('[data-pref-fonte-rotulo]');
    if (txt) txt.textContent = ['Texto normal', 'Texto grande', 'Texto muito grande'][prefs.fonte - 1];
  }
  function salvarPrefs() { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); aplicarPrefs(); }
  function prefAcao(acao) {
    if (acao === 'fonte+') prefs.fonte = Math.min(3, prefs.fonte + 1);
    else if (acao === 'fonte-') prefs.fonte = Math.max(1, prefs.fonte - 1);
    else if (acao === 'contraste') prefs.contraste = !prefs.contraste;
    salvarPrefs();
  }

  // Rótulos para leitores de tela em campos sem <label> visível (tabelas de atividades)
  const ROTULOS_CAMPO = {
    chSemanal: 'C.H. semanal em horas-relógio', chTotal: 'C.H. total do componente', chPrep: 'C.H. de preparação de aulas',
    inicio: 'Data de início', fim: 'Data de término', portaria: 'Portaria', atividade: 'Atividade', local: 'Local ou horário',
    descricao: 'Descrição', tipoParticipacao: 'Tipo de participação',
    comprovacao: 'Comprovação', relato: 'Relato e comprovação', status: 'Status do RAD', componente: 'Componente curricular',
    ppcId: 'Curso (PPC)', texto: 'Texto da portaria', semestre: 'Semestre', professor: 'Nome do(a) professor(a)',
    identificadorHorario: 'Nome no horário', campus: 'Campus', coordenacao: 'Coordenação', regime: 'Regime de trabalho',
    grupo: 'Grupo', observacoes: 'Observações', funcaoDirecao: 'Exerce função de coordenação ou direção (grupo V)',
    funcaoReitoria: 'Exerce função de reitoria ou direção geral (grupo VI)',
  };
  const NOME_LISTA = { aulas: 'aula', apoio: 'apoio ao ensino', pesquisa: 'pesquisa', extensao: 'extensão', adm: 'administrativo' };
  function rotularCampos() {
    document.querySelectorAll('#app input, #app select, #app textarea').forEach((el) => {
      if (el.getAttribute('aria-label')) return;
      const f = el.dataset.f || el.dataset.k || '';
      let rot = ROTULOS_CAMPO[f];
      const acao = el.dataset.act;
      if (!rot) {
        rot = { setCat: 'Atividade do Anexo I', setPpc: 'Curso (PPC)', setComp: 'Componente curricular', portaria: 'Portaria cadastrada', importXlsx: 'Arquivo PIT (.xlsx)', importJson: 'Arquivo de backup (.json)', importHorario: 'Planilha de horário (.xlsx)' }[acao] || 'Campo';
      }
      if (el.dataset.rad) rot = el.dataset.f === 'status' ? 'Status do RAD' : 'Relato e comprovação';
      const n = el.dataset.i !== undefined ? ` ${(+el.dataset.i) + 1}` : (el.dataset.np !== undefined ? ` ${(+el.dataset.np) + 1}` : '');
      const lista = NOME_LISTA[el.dataset.lista] ? ` (${NOME_LISTA[el.dataset.lista]}${n})` : (el.dataset.port !== undefined ? ` (portaria ${(+el.dataset.port) + 1})` : '');
      el.setAttribute('aria-label', rot + lista);
    });
  }
  // Ícone + palavra + cor: a informação não depende só da cor (daltonismo)
  const AVISO = { erro: { ico: '✖', rot: 'Erro' }, alerta: { ico: '⚠', rot: 'Atenção' }, info: { ico: 'ℹ', rot: 'Informação' }, ok: { ico: '✔', rot: 'OK' } };
  function msgs(lista) {
    return lista.map((m) => {
      const a = AVISO[m.nivel] || AVISO.info;
      return `<div class="msg ${m.nivel}" role="${m.nivel === 'erro' ? 'alert' : 'status'}"><span aria-hidden="true" class="ico">${a.ico}</span> <strong>${a.rot}:</strong> ${esc(m.msg)}</div>`;
    }).join('');
  }
  function acaoAcessibilidade(e) {
    const b = e.target.closest('[data-pref]');
    if (!b) return false;
    prefAcao(b.dataset.pref === 'fonte+' ? 'fonte+' : b.dataset.pref === 'fonte-' ? 'fonte-' : b.dataset.pref);
    return true;
  }

  // Expõe o pdf.js (módulo) para o restante do app clássico.
  window.__pitPdfReady = new Promise((resolve) => {
    const tenta = () => { const m = document.getElementById('pdfjs-lib'); if (m && m.pdfjs) { resolve(m.pdfjs); return; } setTimeout(tenta, 50); };
    tenta();
    setTimeout(() => resolve(null), 8000);
  });

  // ---------- início ----------
  attachEvents();
  render();
})();
