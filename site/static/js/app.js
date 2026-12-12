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
    // componentes repetidos
    const vistos = {};
    p.aulas.forEach((a) => { const k = a.ppcId + '|' + nt(a.componente) + '|' + a.periodo; if (vistos[k]) add('alerta', `Componente repetido: ${a.componente}.`); vistos[k] = 1; });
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
      if (c.por_estudante) add('info', `"${c.nome}": limite de ${c.por_estudante} h por estudante; confira o número de estudantes.`);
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
    const tx = (c) => String(c == null ? '' : c).trim();
    const findRow = (fn, from) => { for (let i = from || 0; i < rows.length; i++) if (fn(rows[i] || [], i)) return i; return -1; };
    const celulaComTexto = (row, re) => row.findIndex((c) => re.test(nt(c)));
    // cabeçalho
    let i = findRow((r) => celulaComTexto(r, /^campus:?$/) >= 0);
    if (i >= 0) { const c = celulaComTexto(rows[i], /^campus:?$/); p.campus = tx(rows[i][c + 1]) || p.campus; }
    i = findRow((r) => celulaComTexto(r, /^coordenacao:?$/) >= 0 || celulaComTexto(r, /^coordenação:?$/) >= 0);
    if (i >= 0) { const c = Math.max(celulaComTexto(rows[i], /^coordena/), 0); p.coordenacao = tx(rows[i][c + 1]) || p.coordenacao; }
    i = findRow((r) => celulaComTexto(r, /^professor/) >= 0);
    if (i >= 0) { const c = celulaComTexto(rows[i], /^professor/); p.professor = tx((rows[i + 1] || [])[c]); }
    i = findRow((r) => celulaComTexto(r, /^grupo$/) >= 0);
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
      const ppcItem = findPpcComponent(comp, curso);
      p.aulas.push({ id: uid(), ppcId: ppcItem ? ppcItem.ppcId : '', curso: curso, componente: comp, periodo: ppcItem ? ppcItem.periodo : '', chTotal: num(r[4]), chSemanal: num(r[5]), chPrep: num(r[6]), obs: '' });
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
      p.extensao.push({ id: uid(), atividadeId: matchCat(d, 'extensao'), atividade: d, tipoParticipacao: tx(r[3]), inicio: serialToISO(r[4]), fim: serialToISO(r[5]), chSemanal: v, status: '', relato: '' });
    });
    linhas(idxAdm).forEach((r) => {
      const at = tx(r[0]); const v = num(r[6]);
      if (!at || v <= 0) return;
      p.adm.push({ id: uid(), atividadeId: matchCat(at, 'adm'), atividade: at, portaria: tx(r[3]), inicio: serialToISO(r[4]), fim: serialToISO(r[5]), chSemanal: v, status: '', relato: '' });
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

  function findPpcComponent(nome, curso) {
    const n = nt(nome);
    for (const k of Object.keys(PPC)) {
      const p = PPC[k];
      if (curso && nt(p.curso_chave) !== nt(curso) && nt(p.curso_nome) !== nt(curso)) continue;
      const c = p.componentes.find((x) => nt(x.nome) === n);
      if (c) return { ppcId: k, periodo: c.periodo };
    }
    return null;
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
      const hdr = rows.findIndex((r) => r.filter((c) => /TURMA/i.test(String(c))).length >= 2);
      if (hdr < 0) return;
      const turmas = {};
      rows[hdr].forEach((c, col) => { if (/TURMA/i.test(String(c))) turmas[col] = String(c).replace(/\s+/g, ' ').trim(); });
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
          slots.push({ sheet: sn, dia, horario: h, turma: turmas[col], disciplina: disc.trim(), professor: prof.trim() });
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
    const lista = CAT.filter((c) => c.categoria === cat).map((c) => [c.id, c.nome]);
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
    let html = `<section class="bloco"><h2>Como usar</h2>
      <ol class="pequeno">
        <li><b>Importar</b> o PIT do semestre anterior (.xlsx). O RAD desse semestre é gerado automaticamente.</li>
        <li><b>Editar</b> o PIT: aulas (componentes do PPC), apoio ao ensino, pesquisa, extensão e administrativo-pedagógico (Anexo I). Use <i>PIT</i> no menu.</li>
        <li><b>Validar</b> o grupo docente e os limites da Res. 8/2020 em <i>Validação</i>.</li>
        <li><b>Preencher o RAD</b> em <i>RAD</i>: relato, comprovação e status de cada atividade.</li>
        <li><b>Gerar o PIT do próximo semestre</b> com <i>Novo PIT a partir deste</i>, ou exportar .xlsx / backup .json.</li>
      </ol></section>
      <section class="bloco"><h2>Ações</h2>
      <button class="primario" data-act="novoPit">+ PIT em branco</button>
      <label class="nao-imprimir"> Importar PIT (.xlsx): <input type="file" accept=".xlsx" data-act="importXlsx"></label>
      <label class="nao-imprimir"> Importar backup (.json): <input type="file" accept=".json" data-act="importJson"></label>
      <button data-act="exportJson">Exportar backup (.json)</button>
      <p class="pequeno">Ao importar o PIT do semestre anterior, o RAD do semestre é gerado automaticamente a partir dele.</p>
    </section>`;
    html += `<section class="bloco"><h2>PITs e RADs salvos (${lista.length})</h2>`;
    if (!lista.length) html += '<p>Nenhum PIT salvo. Importe um PIT .xlsx ou crie um em branco.</p>';
    html += '<div class="cards">' + lista.map((p) => {
      const T = ch(p); const v = validar(p);
      const erros = v.filter((x) => x.nivel === 'erro').length;
      return `<div class="card"><b>${esc(p.semestre || 's/ semestre')}</b> — ${esc(p.professor || 'sem nome')}<br>
        <span class="pequeno">${esc(p.campus)} · ${esc(p.coordenacao)} · grupo ${esc(p.grupo)} · ${esc(p.regime)}</span><br>
        <span class="pequeno">Total ${fmt(T.total)} h/sem · ${erros ? `<span style="color:#c62828">${erros} erro(s)</span>` : 'sem erros'} · origem: ${esc(p.origem)}</span>
        <div style="margin-top:6px">
          <button data-act="abrir" data-id="${p.id}">Abrir</button>
          <button data-act="copiar" data-id="${p.id}" title="Gera um PIT novo com base neste">Novo PIT a partir deste</button>
          <button data-act="radAbrir" data-id="${p.id}">RAD</button>
          <button data-act="xlsx" data-id="${p.id}">Exportar .xlsx</button>
          <button class="perigo" data-act="excluir" data-id="${p.id}">Excluir</button>
        </div></div>`;
    }).join('') + '</div></section>';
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
      <label class="campo">Nome no horário (para sugestões)<input data-k="identificadorHorario" value="${esc(p.identificadorHorario)}" placeholder="ex.: HÍTALO"></label>
      <label class="campo">Campus<input data-k="campus" value="${esc(p.campus)}"></label>
      <label class="campo">Coordenação<input data-k="coordenacao" value="${esc(p.coordenacao)}"></label>
      <label class="campo">Regime de trabalho<select data-k="regime">${regimes}</select></label>
      <label class="campo">Grupo (Art. 2º)<select data-k="grupo">${grupos}</select></label>
      <label class="campo"><span><input type="checkbox" data-k="funcaoDirecao" ${p.funcaoDirecao ? 'checked' : ''}> Coordenação/direção de área (Grupo V)</span></label>
      <label class="campo"><span><input type="checkbox" data-k="funcaoReitoria" ${p.funcaoReitoria ? 'checked' : ''}> Reitor/pró-reitor/diretor geral (Grupo VI)</span></label>
    </div>
    <div class="resumo">
      <div>Aulas <b>${fmt(T.aulas)}</b></div><div>Preparação <b>${fmt(T.prep)}</b></div>
      <div>Apoio <b>${fmt(T.apoio)}</b></div><div>Pesquisa <b>${fmt(T.pesquisa)}</b></div>
      <div>Extensão <b>${fmt(T.extensao)}</b></div><div>Adm.-ped. <b>${fmt(T.adm)}</b></div>
      <div>Total <b>${fmt(T.total)}</b> / ${regimeTotal(p.regime)} h</div>
    </div></section>`;

    // aulas
    html += `<section class="bloco"><h2>Aulas (componentes curriculares dos PPCs)</h2>
      <table><thead><tr><th>Curso / PPC (ano de aprovação)</th><th>Componente</th><th>Período</th><th>CH total (h-relógio)</th><th>CH semanal (h-relógio)</th><th>Preparação</th><th></th></tr></thead><tbody>`;
    p.aulas.forEach((a, i) => { html += aulaRow(a, i); });
    html += `</tbody></table>
      <div style="margin-top:6px"><button data-act="addAula">+ Aula</button></div></section>`;

    // apoio
    html += `<section class="bloco"><h2>Atividades de apoio ao ensino</h2><table><thead><tr><th>Atividade (Anexo I)</th><th>Local / portaria</th><th>C.H. semanal</th><th>Estudantes</th><th></th></tr></thead><tbody>`;
    p.apoio.forEach((it, i) => {
      const c = CATID[it.atividadeId];
      html += `<tr><td>${selectCat('apoio', it.atividadeId).replace('data-act="setCat"', `data-act="setCat" data-lista="apoio" data-i="${i}"`)}<div class="pequeno">${c ? esc(c.nome) + (c.max != null ? ` · máx ${c.max} h/sem` : '') + (c.por_estudante ? ` · ${c.por_estudante} h por estudante` : '') : esc(it.atividade || '')}</div></td>
        <td>${portariaSelect('apoio', i, it.portaria || it.local)}<input data-lista="apoio" data-i="${i}" data-f="local" value="${esc(it.local || '')}" style="width:100%"></td>
        <td><input class="num" data-lista="apoio" data-i="${i}" data-f="chSemanal" data-num="1" value="${fmt(it.chSemanal)}"></td>
        <td><input class="num" data-lista="apoio" data-i="${i}" data-f="nEstudantes" data-num="1" value="${it.nEstudantes || ''}"></td>
        <td><button class="perigo" data-act="del" data-lista="apoio" data-i="${i}">×</button></td></tr>`;
    });
    html += `</tbody></table><div style="margin-top:6px"><button data-act="add" data-lista="apoio">+ Apoio ao ensino</button></div></section>`;

    // pesquisa, extensão, adm
    html += bloco3('pesquisa', 'Atividades de pesquisa e inovação', p.pesquisa, ['Descrição (atividade)', 'Início', 'Término']);
    html += bloco3('extensao', 'Atividades de extensão', p.extensao, ['Projeto (atividade)', 'Início', 'Término']);
    html += bloco3('adm', 'Atividades administrativo-pedagógicas', p.adm, ['Atividade', 'Início', 'Término'], true);

    html += `<section class="bloco"><h2>Complemento / observações</h2>
      <textarea data-k="observacoes">${esc(p.observacoes)}</textarea></section>`;
    html += `<section class="bloco"><h2>Validação rápida</h2>${msgs(validar(p).filter((m) => m.nivel !== 'ok').slice(0, 12))}
      <button data-act="go" data-view="validacao">Ver validação completa</button>
      <button data-act="go" data-view="rad">Ver RAD</button>
      <button data-act="sugerirHorario">Sugestões do horário</button></section>`;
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
    const ppcSel = ppcList().map((pp) => `<option value="${pp.ppc_id}" ${a.ppcId === pp.ppc_id ? 'selected' : ''}>${esc(pp.curso_nome)} — ${pp.ano_aprovacao} (${esc(pp.resolucao)})</option>`).join('');
    let compSel = '';
    const pp = ppcPorId(a.ppcId);
    if (pp) {
      compSel = `<select data-lista="aulas" data-i="${i}" data-f="componente" data-act="setComp">` +
        pp.componentes.map((c) => `<option value="${esc(c.nome)}" data-periodo="${esc(c.periodo == null ? '' : c.periodo)}" ${nt(a.componente) === nt(c.nome) && String(a.periodo == null ? '' : a.periodo) === String(c.periodo == null ? '' : c.periodo) ? 'selected' : ''}>${esc(c.nome)}${c.periodo == null ? ' (optativo)' : ' (' + c.periodo + 'º)'}</option>`).join('') + '</select>';
    } else {
      compSel = `<input data-lista="aulas" data-i="${i}" data-f="componente" value="${esc(a.componente)}" placeholder="componente">`;
    }
    return `<tr>
      <td><select data-lista="aulas" data-i="${i}" data-f="ppcId" data-act="setPpc"><option value="">— PPC —</option>${ppcSel}</select>
          <div class="pequeno">${esc(a.curso || '')}</div></td>
      <td>${compSel}</td>
      <td>${a.periodo === '' || a.periodo == null ? 'optativo' : esc(a.periodo) + 'º'}</td>
      <td><input class="num" data-lista="aulas" data-i="${i}" data-f="chTotal" data-num="1" value="${a.chTotal ? fmt(a.chTotal) : ''}"></td>
      <td><input class="num" data-lista="aulas" data-i="${i}" data-f="chSemanal" data-num="1" value="${fmt(a.chSemanal)}">
          <div class="pequeno">${a.aulasSemana != null ? fmt(a.aulasSemana) + ' aula(s)/sem de ' + (a.minutosHoraAula || '?') + ' min' : 'hora-relógio/sem'}</div></td>
      <td><input class="num" data-lista="aulas" data-i="${i}" data-f="chPrep" data-num="1" value="${fmt(a.chPrep)}"></td>
      <td><button class="perigo" data-act="del" data-lista="aulas" data-i="${i}">×</button></td></tr>`;
  }

  function portariaSelect(lista, i, atual) {
    if (!db.portarias.length) return '';
    return `<select data-act="portaria" data-lista="${lista}" data-i="${i}"><option value="">portaria cadastrada…</option>${db.portarias.map((x) => `<option value="${x.id}" ${atual === x.texto ? 'selected' : ''}>${esc(x.texto).slice(0, 60)}</option>`).join('')}</select>`;
  }

  function bloco3(lista, titulo, arr, cols, adm) {
    let h = `<section class="bloco"><h2>${titulo}</h2><table><thead><tr><th>Atividade (Anexo I)</th>${adm ? '<th>Portaria</th>' : '<th>Descrição</th>'}<th>${cols[1]}</th><th>${cols[2]}</th><th>C.H. semanal</th><th></th></tr></thead><tbody>`;
    arr.forEach((it, i) => {
      const c = CATID[it.atividadeId];
      h += `<tr><td>${selectCat(lista, it.atividadeId).replace('data-act="setCat"', `data-act="setCat" data-lista="${lista}" data-i="${i}"`)}
          <div class="pequeno">${c && c.max != null ? `máx ${c.max} h/sem` : ''} ${c && c.nota ? esc(c.nota) : ''}</div></td>
        <td>${adm ? `${portariaSelect(lista, i, it.portaria)}<input data-lista="${lista}" data-i="${i}" data-f="portaria" value="${esc(it.portaria || '')}" style="width:100%">` : `<input data-lista="${lista}" data-i="${i}" data-f="atividade" value="${esc(it.atividade || '')}" style="width:100%">`}</td>
        <td><input type="date" data-lista="${lista}" data-i="${i}" data-f="inicio" value="${esc(it.inicio || '')}"></td>
        <td><input type="date" data-lista="${lista}" data-i="${i}" data-f="fim" value="${esc(it.fim || '')}"></td>
        <td><input class="num" data-lista="${lista}" data-i="${i}" data-f="chSemanal" data-num="1" value="${fmt(it.chSemanal)}"></td>
        <td><button class="perigo" data-act="del" data-lista="${lista}" data-i="${i}">×</button></td></tr>`;
    });
    h += `</tbody></table><div style="margin-top:6px"><button data-act="add" data-lista="${lista}">+ ${CATEGORIAS[lista]}</button></div></section>`;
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
    h += `<section class="bloco rad"><h2>Atividades de ensino</h2>` + p.aulas.map((a) => linhaRad('aula:' + a.id, `${a.componente} - ${a.curso || ''} - C.H de ${fmt(a.chSemanal)}hr(s) por semana`, `Período ${a.periodo || '—'} · PPC ${esc(a.ppcId)}`)).join('') + `</section>`;
    h += `<section class="bloco rad"><h2>Atividades de apoio ao ensino</h2>` + p.apoio.map((it) => linhaRad('apoio:' + it.id, `${(CATID[it.atividadeId] || {}).nome || it.atividade || ''} - ${it.local || ''} - C.H de ${fmt(it.chSemanal)}hr(s) por semana`, '')).join('') + `</section>`;
    h += `<section class="bloco rad"><h2>Atividades de pesquisa e inovação</h2>` + p.pesquisa.map((it) => linhaRad('pesquisa:' + it.id, `${it.atividade || (CATID[it.atividadeId] || {}).nome || ''} - C.H de ${fmt(it.chSemanal)}hr(s) por semana`, '')).join('') + `</section>`;
    h += `<section class="bloco rad"><h2>Atividades de extensão</h2>` + p.extensao.map((it) => linhaRad('extensao:' + it.id, `${it.atividade || ''} - ${it.tipoParticipacao || ''} - C.H de ${fmt(it.chSemanal)}hr(s) por semana`, `${dataBR(it.inicio)} a ${dataBR(it.fim)}`)).join('') + `</section>`;
    h += `<section class="bloco rad"><h2>Atividades administrativo-pedagógicas</h2>` + p.adm.map((it) => linhaRad('adm:' + it.id, `${(CATID[it.atividadeId] || {}).nome || it.atividade || ''} - Portaria: ${it.portaria || '—'} - C.H de ${fmt(it.chSemanal)}hr(s) por semana`, `${dataBR(it.inicio)} a ${dataBR(it.fim)}`)).join('') + `</section>`;
    h += `<section class="bloco"><h2>Atividades não previstas no PIT (Art. 21 §1º)</h2>
      <table><thead><tr><th>Descrição</th><th>C.H semanal</th><th>Comprovação</th><th></th></tr></thead><tbody>
      ${(p.naoPrevistas || []).map((x, i) => `<tr><td><input data-np="${i}" data-f="descricao" value="${esc(x.descricao)}" style="width:100%"></td><td><input class="num" data-np="${i}" data-f="chSemanal" value="${fmt(x.chSemanal)}"></td><td><input data-np="${i}" data-f="comprovacao" value="${esc(x.comprovacao || '')}"></td><td><button class="perigo" data-act="delNP" data-i="${i}">×</button></td></tr>`).join('')}
      </tbody></table><button data-act="addNP">+ Atividade não prevista</button></section>`;
    h += `<section class="bloco"><h2>Complemento / observações</h2><textarea data-k="observacoes">${esc(p.observacoes)}</textarea>
      <div class="nao-imprimir" style="margin-top:8px"><button class="primario" data-act="print">Imprimir / salvar em PDF</button> <button data-act="xlsx" data-id="${p.id}">Exportar .xlsx</button></div></section>`;
    return h;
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

  function vPortarias() {
    let h = `<section class="bloco"><h2>Portarias cadastradas</h2>
      <p class="pequeno">Atividades com portaria podem ser preenchidas automaticamente no PIT. Portarias são criadas a partir do PIT importado.</p>
      <table><thead><tr><th>Portaria (texto)</th><th>Atividade</th><th>Início</th><th>Término</th><th>C.H semanal</th><th></th></tr></thead><tbody>`;
    db.portarias.forEach((x, i) => {
      h += `<tr><td><input data-port="${i}" data-f="texto" value="${esc(x.texto)}" style="width:100%"></td>
        <td><input data-port="${i}" data-f="atividade" value="${esc(x.atividade || '')}"></td>
        <td><input type="date" data-port="${i}" data-f="inicio" value="${esc(x.inicio || '')}"></td>
        <td><input type="date" data-port="${i}" data-f="fim" value="${esc(x.fim || '')}"></td>
        <td><input class="num" data-port="${i}" data-f="chSemanal" value="${esc(x.chSemanal || '')}"></td>
        <td><button class="perigo" data-act="delPort" data-i="${i}">×</button></td></tr>`;
    });
    h += `</tbody></table><button data-act="addPort">+ Portaria</button></section>`;
    return h;
  }

  function vHorario() {
    const p = pit();
    const slots = db.horario && db.horario.slots ? db.horario.slots : [];
    let h = `<section class="bloco"><h2>Horário de aulas (planilha HORÁRIO GERAL)</h2>
      <p class="pequeno">Importe a planilha de horário. Os horários são procurados pelo "nome no horário" do PIT aberto. Cada aula é 50 min (hora-aula) = 0,83 h-relógio (Art. 4º §5º).</p>
      <input type="file" accept=".xlsx" data-act="importHorario"> <span class="pequeno">${slots.length} horários importados</span></section>`;
    if (!p) return h + '<p>Abra um PIT para sugerir aulas.</p>';
    const ident = nt(p.identificadorHorario);
    if (!ident) return h + '<p>Informe "nome no horário" no PIT para filtrar.</p>';
    const achados = slots.filter((s) => nt(s.professor).includes(ident));
    const agreg = {};
    achados.forEach((s) => { const k = s.turma + '|' + s.disciplina; agreg[k] = agreg[k] || { turma: s.turma, disciplina: s.disciplina, n: 0, dias: new Set() }; agreg[k].n++; agreg[k].dias.add(s.dia); });
    const lista = Object.values(agreg);
    h += `<section class="bloco"><h2>Sugestões para "${esc(p.identificadorHorario)}" (${lista.length})</h2>`;
    if (!lista.length) h += '<p>Nenhum horário encontrado com este nome.</p>';
    h += `<table><thead><tr><th>Turma</th><th>Disciplina</th><th>Aulas/semana</th><th>C.H (h-relógio)</th><th></th></tr></thead><tbody>`;
    lista.forEach((x, i) => {
      const chs = r2(x.n * 50 / 60);
      h += `<tr><td>${esc(x.turma)}</td><td>${esc(x.disciplina)}</td><td>${x.n}</td><td>${fmt(chs)}</td><td><button data-act="addSug" data-i="${i}">Adicionar como aula</button></td></tr>`;
    });
    h += '</tbody></table></section>';
    sugestoes = lista.map((x) => ({ turma: x.turma, disciplina: x.disciplina, chSemanal: r2(x.n * 50 / 60) }));
    return h;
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
      if (act === 'novoPit') { const q = novoPit(null); db.pits[q.id] = q; cur = q.id; save(); go('editor'); }
      else if (act === 'abrir') { cur = b.dataset.id; save(); go('editor'); }
      else if (act === 'radAbrir') { cur = b.dataset.id; save(); go('rad'); }
      else if (act === 'copiar') {
        const base = db.pits[b.dataset.id]; const q = novoPit(base); db.pits[q.id] = q; cur = q.id; save();
        msgGlobal = `PIT ${q.semestre} criado a partir de ${base.semestre}. Revise aulas e atividades.`; go('editor');
      }
      else if (act === 'excluir') { if (confirm('Excluir este PIT e seu RAD?')) { delete db.pits[b.dataset.id]; if (cur === b.dataset.id) cur = null; save(); go('inicio'); } }
      else if (act === 'xlsx') { cur = b.dataset.id || cur; save(); exportXlsx(db.pits[cur]); }
      else if (act === 'odt') { cur = b.dataset.id || cur; save(); exportOdt(db.pits[cur]); }
      else if (act === 'pdf') { cur = b.dataset.id || cur; save(); exportPdf(db.pits[cur]); }
      else if (act === 'go') go(b.dataset.view);
      else if (act === 'print') window.print();
      else if (act === 'exportJson') exportJson();
      else if (act === 'add' && p) { const l = b.dataset.lista; const novo = l === 'aulas' ? { id: uid(), ppcId: '', curso: '', componente: '', periodo: '', chTotal: 0, chSemanal: 0, chPrep: 0 } : l === 'apoio' ? { id: uid(), atividadeId: '', atividade: '', local: '', portaria: '', chSemanal: 0, nEstudantes: 0 } : { id: uid(), atividadeId: '', atividade: '', portaria: '', inicio: '', fim: '', chSemanal: 0, status: '', relato: '' }; if (l === 'pesquisa' || l === 'extensao') novo.atividade = ''; p[l].push(novo); save(); render(); }
      else if (act === 'addAula' && p) { p.aulas.push({ id: uid(), ppcId: '', curso: '', componente: '', periodo: '', chTotal: 0, chSemanal: 0, chPrep: 0 }); save(); render(); }
      else if (act === 'del' && p) { p[b.dataset.lista].splice(+b.dataset.i, 1); save(); render(); }
      else if (act === 'addNP' && p) { p.naoPrevistas.push({ descricao: '', chSemanal: 0, comprovacao: '' }); save(); render(); }
      else if (act === 'delNP' && p) { p.naoPrevistas.splice(+b.dataset.i, 1); save(); render(); }
      else if (act === 'addPort') { db.portarias.push({ id: uid(), texto: '', atividade: '', inicio: '', fim: '', chSemanal: '' }); save(); render(); }
      else if (act === 'delPort') { db.portarias.splice(+b.dataset.i, 1); save(); render(); }
      else if (act === 'sugerirHorario') go('horario');
      else if (act === 'addSug' && p) {
        const s = sugestoes[+b.dataset.i];
        if (s) { p.aulas.push({ id: uid(), ppcId: '', curso: s.turma, componente: s.disciplina, periodo: '', chTotal: '', chSemanal: s.chSemanal, chPrep: s.chSemanal, obs: 'Horário' }); save(); msgGlobal = 'Aula adicionada a partir do horário.'; go('editor'); }
      }
    });

    app.addEventListener('change', (e) => {
      const t = e.target;
      const p = pit();
      if (t.dataset.act === 'importXlsx') return importXlsx(t.files[0]);
      if (t.dataset.act === 'importJson') return importJson(t.files[0]);
      if (t.dataset.act === 'importHorario') return importHorario(t.files[0]);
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
  function docCabecalho(d, p, titulo) {
    const L = d.linha;
    L([]);
    L([{ v: titulo, st: 'titulo', span: 7 }], 26);
    L([{ v: '', st: 'vazio', span: 5 }, { v: 'Semestre', st: 'rotulo' }, { v: p.semestre || '', st: 'valor' }]);
    L([]);
    L([{ v: 'CAMPUS: ' + (p.campus || ''), st: 'cab', span: 4 }, { v: 'COORDENAÇÃO: ' + (p.coordenacao || ''), st: 'cab', span: 3 }]);
    L([{ v: 'PROFESSOR (A): ' + (p.professor || ''), st: 'cab', span: 4 }, { v: (p.grupo || ''), st: 'cabctot' }, { v: 'REGIME DE TRABALHO: ' + regimeDoc(p.regime), st: 'cab', span: 2 }]);
  }

  function docPit(p) {
    const d = docNovo(), L = d.linha, T = ch(p);
    docCabecalho(d, p, 'PLANO INDIVIDUAL DE TRABALHO');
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
    docCabecalho(d, p, 'RELATÓRIO DE ATIVIDADES DESENVOLVIDAS');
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

  function exportXlsx(p) {
    if (!p) return;
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, paraXlsx(docPit(p), 'PIT'), 'PIT');
    XLSX.utils.book_append_sheet(wb, paraXlsx(docRad(p), 'RAD'), 'RAD');
    XLSX.writeFile(wb, nomeArquivo(p, 'PIT_RAD'), { cellStyles: true });
  }

  // Tela "Documento": PIT e RAD no layout da planilha, para imprimir ou salvar em PDF
  function vDocumento() {
    const p = pit();
    if (!p) return '<section class="bloco"><p>Abra um PIT para visualizar o documento.</p></section>';
    return `<section class="bloco nao-imprimir"><h2>Documento (layout da planilha PIT/RAD)</h2>
      <p class="pequeno">Mesmo formato das planilhas de entrada. O PDF e o .odt abrem em qualquer leitor de texto e de PDF.</p>
      <div class="botoes">
        <button class="primario" data-act="xlsx" data-id="${p.id}">Baixar planilha (.xlsx)</button>
        <button class="primario" data-act="odt" data-id="${p.id}">Baixar texto (.odt)</button>
        <button class="primario" data-act="pdf" data-id="${p.id}">Baixar PDF</button>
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
      const nome = enc.encode(a.nome), dados = enc.encode(a.texto), crc = crc32(dados);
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
    cent: { cel: 'cNone', par: 'pCentro' }, cab: { cel: 'cBorda', par: 'pNormal' }, cabctot: { cel: 'cBorda', par: 'pTotC' }, assinrot: { cel: 'cAssin', par: 'pCentro' }, vazio: { cel: 'cNone', par: 'pNormal' },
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
        xml += `<table:table-cell table:style-name="${e.cel}"${sp}${tipo}><text:p text:style-name="${e.par}">${val}</text:p></table:table-cell>`;
        for (let k = 1; k < cl.span; k++) xml += '<table:covered-table-cell/>';
      });
      return xml + '</table:table-row>';
    }).join('\n');
    const colDefs = LARG_DOC.map((_, i) => `<table:table-column table:style-name="col${i}"/>`).join('');
    return { estilos, corpo: `<table:table table:name="Documento" table:style-name="tabela">${colDefs}${linhas}</table:table>` };
  }
  function odtArquivo(modelos) {
    const conts = modelos.map((m) => odtConteudo(m));
    const cont = { estilos: conts[0].estilos, corpo: conts.map((c) => c.corpo).join('<text:p text:style-name="pQuebra"/>') };
    const ns = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0" xmlns:dc="http://purl.org/dc/elements/1.1/" office:version="1.2"';
    const content = `<?xml version="1.0" encoding="UTF-8"?>\n<office:document-content ${ns}><office:automatic-styles>${cont.estilos}</office:automatic-styles><office:body><office:text>${cont.corpo}</office:text></office:body></office:document-content>`;
    const styles = `<?xml version="1.0" encoding="UTF-8"?>\n<office:document-styles ${ns}><office:styles><style:default-style style:family="paragraph"><style:text-properties style:font-name="Liberation Sans" fo:font-size="10pt" fo:language="pt" fo:country="BR"/></style:default-style></office:styles><office:automatic-styles><style:page-layout style:name="pm1"><style:page-layout-properties fo:page-width="21cm" fo:page-height="29.7cm" fo:margin-top="1.5cm" fo:margin-bottom="1.5cm" fo:margin-left="1.5cm" fo:margin-right="1.5cm"/></style:page-layout></office:automatic-styles><office:master-styles><style:master-page style:name="Standard" style:page-layout-name="pm1"/></office:master-styles></office:document-styles>`;
    const meta = `<?xml version="1.0" encoding="UTF-8"?>\n<office:document-meta ${ns}><office:meta><dc:title>${ESC_XML('PIT e RAD')}</dc:title><dc:language>pt-BR</dc:language></office:meta></office:document-meta>`;
    const manifest = `<?xml version="1.0" encoding="UTF-8"?>\n<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2"><manifest:file-entry manifest:full-path="/" manifest:version="1.2" manifest:media-type="application/vnd.oasis.opendocument.text"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/><manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/><manifest:file-entry manifest:full-path="meta.xml" manifest:media-type="text/xml"/></manifest:manifest>`;
    return zipSemCompressao([
      { nome: 'mimetype', texto: 'application/vnd.oasis.opendocument.text' },
      { nome: 'content.xml', texto: content },
      { nome: 'styles.xml', texto: styles },
      { nome: 'meta.xml', texto: meta },
      { nome: 'META-INF/manifest.xml', texto: manifest },
    ]);
  }
  function exportOdt(p) {
    if (!p) return;
    // PIT e RAD em um único arquivo: RAD começa em nova página
    const bytes = odtArquivo([docPit(p), docRad(p)]);
    baixar(new Blob([bytes], { type: 'application/vnd.oasis.opendocument.text' }), nomeArquivo(p, 'PIT_RAD').replace(/\.xlsx$/, '.odt'));
  }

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
    cent: { halign: 'center', fontSize: 8, lineWidth: 0 }, vazio: { lineWidth: 0 }, cab: { fontSize: 9 }, cabctot: { fontStyle: 'bold', halign: 'center', fontSize: 9 },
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

  function exportPdf(p) {
    if (!p) return;
    const jsPDFLib = window.jspdf && window.jspdf.jsPDF;
    if (!jsPDFLib) { alert('Biblioteca de PDF não carregada. Use "Imprimir / salvar em PDF".'); return; }
    const pdf = new jsPDFLib({ unit: 'mm', format: 'a4', orientation: 'portrait' });
    pdf.setProperties({ title: 'PIT e RAD - ' + (p.professor || '') + ' ' + (p.semestre || ''), subject: 'Plano Individual de Trabalho e Relatório de Atividades Desenvolvidas', author: p.professor || '', keywords: 'PIT, RAD, IFPE', creator: 'PIT e RAD IFPE' });
    // Logo do Anexo II no topo de cada documento (carregada uma única vez).
    let logoData = null;
    try {
      const img = new Image();
      img.src = 'img/logo-anexoii.png';
      // sincronia imperfeita: se ainda não carregou, o PDF sai sem o logo (aceitável)
      if (img.complete && img.naturalWidth) {
        const cv = document.createElement('canvas'); cv.width = img.naturalWidth; cv.height = img.naturalHeight;
        cv.getContext('2d').drawImage(img, 0, 0); logoData = cv.toDataURL('image/png');
      }
    } catch (e) { /* noop */ }
    const desenhaLogo = (pdfDoc) => { if (logoData) { try { pdfDoc.addImage(logoData, 'PNG', 12, 8, 22, 26.5); } catch (e) { /* noop */ } } };
    desenhaLogo(pdf);
    const yPit = tabelaPdf(pdf, docPit(p), 36);
    pdf.addPage();
    desenhaLogo(pdf);
    const yRad = tabelaPdf(pdf, docRad(p), 36);
    // Remove SOMENTE a última página se estiver em branco (yRad == início e só há ela além da esperada).
    // Nunca apaga página com conteúdo: yRad > 12 indica que algo foi desenhado.
    try {
      const paginas = pdf.getNumberOfPages();
      if (paginas > 2 && typeof yRad === 'number' && yRad <= 12.5) {
        pdf.deletePage(paginas);
      }
    } catch (e) { /* noop */ }
    pdf.save(nomeArquivo(p, 'PIT_RAD').replace(/\.xlsx$/, '.pdf'));
  }

  // ---------- acessibilidade: tamanho do texto, alto contraste, rótulos e avisos ----------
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
    descricao: 'Descrição', tipoParticipacao: 'Tipo de participação', nEstudantes: 'Número de estudantes',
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

  // ---------- início ----------
  attachEvents();
  render();
})();
