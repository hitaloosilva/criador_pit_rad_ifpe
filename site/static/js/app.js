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
    t.extensaoAulas = p.aulas.reduce((x, a) => x + num(a.chExtensao), 0);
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
    const chExt = r2(num(comp.ch_extensao) / w);
    const aulas = r2(chSemanal * 60 / min);
    return { chTotal: chTotal, chSemanal: chSemanal, chPrep: chSemanal, chExtensao: chExt, aulas: aulas, minutos: min };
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
    // extensão curricularizada já está dentro das aulas (não somar de novo)
    if (T.extensaoAulas > 0) add('info', `Extensão curricularizada nas aulas: ${fmt(T.extensaoAulas)} h/sem (já incluída na C.H. das aulas; não somar em Extensão).`);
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
  function msgs(lista) {
    return lista.map((m) => `<div class="msg ${m.nivel}">${esc(m.msg)}</div>`).join('');
  }

  // ---------- views ----------
  function render() {
    document.querySelectorAll('#nav button').forEach((b) => b.classList.toggle('ativo', b.dataset.view === view));
    const el = $('#app');
    const fn = { inicio: vInicio, editor: vEditor, validacao: vValidacao, rad: vRad, ppc: vPpc, portarias: vPortarias, horario: vHorario }[view] || vInicio;
    const salvo = ultimoSalvo ? `<p class="pequeno nao-imprimir">Alterações salvas automaticamente neste navegador às ${ultimoSalvo.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.</p>` : '';
    el.innerHTML = (msgGlobal ? `<div class="msg info">${esc(msgGlobal)}</div>` : '') + fn() + salvo;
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
          <button data-act="texto" data-id="${p.id}" title="Texto para colar no SEI">Texto (SEI)</button>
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
      <table><thead><tr><th>Curso / PPC (ano de aprovação)</th><th>Componente</th><th>Período</th><th>CH total (h-relógio)</th><th>CH semanal (h-relógio)</th><th>Preparação</th><th>Extensão</th><th></th></tr></thead><tbody>`;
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
    a.chTotal = v.chTotal; a.chSemanal = v.chSemanal; a.chPrep = v.chPrep; a.chExtensao = v.chExtensao;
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
      <td><input class="num" data-lista="aulas" data-i="${i}" data-f="chExtensao" data-num="1" value="${fmt(a.chExtensao || 0)}"><div class="pequeno">ext. h/sem</div></td>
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
      <div class="nao-imprimir" style="margin-top:8px"><button class="primario" data-act="print">Imprimir / salvar em PDF</button> <button data-act="xlsx" data-id="${p.id}">Exportar .xlsx</button> <button data-act="texto" data-id="${p.id}">Texto para o SEI (.txt)</button></div></section>`;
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
      else if (act === 'go') go(b.dataset.view);
      else if (act === 'print') window.print();
      else if (act === 'texto') { cur = b.dataset.id || cur; save(); exportTexto(db.pits[cur]); }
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

  // Texto simples (UTF-8) do PIT e do RAD, para colar no editor do SEI ou anexar como .txt
  function textoPitRad(p) {
    const T = ch(p);
    const L = [];
    const nome = (x) => (CATID[x.atividadeId] || {}).nome || x.atividade || x.componente || '';
    const reg = p.regime === 'DE' ? '40h DE' : p.regime;
    L.push('PLANO INDIVIDUAL DE TRABALHO E RELATÓRIO DE ATIVIDADES DESENVOLVIDAS');
    L.push(`Semestre: ${p.semestre || ''}`);
    L.push(`Campus: ${p.campus || ''}    Coordenação: ${p.coordenacao || ''}`);
    L.push(`Professor(a): ${p.professor || ''}`);
    L.push(`Regime de trabalho: ${reg}    Grupo: ${p.grupo}`);
    L.push('');
    L.push('1. AULAS (C.H. em horas-relógio por semana)');
    p.aulas.forEach((a) => L.push(`- ${a.componente} (${a.curso || ''}${a.periodo !== '' && a.periodo != null ? ', ' + a.periodo + 'º período' : ', optativo'}): ${fmt(a.chSemanal)} h/sem; preparação ${fmt(a.chPrep)} h/sem${a.chExtensao ? '; extensão ' + fmt(a.chExtensao) + ' h/sem' : ''}`));
    L.push(`Subtotal aulas: ${fmt(T.aulas)} h/sem    Preparação: ${fmt(T.prep)} h/sem`);
    L.push('');
    L.push('2. ATIVIDADES DE APOIO AO ENSINO');
    p.apoio.forEach((x) => L.push(`- ${nome(x)} (${x.local || x.portaria || 's/ portaria'}): ${fmt(x.chSemanal)} h/sem`));
    L.push(`Subtotal: ${fmt(T.apoio)} h/sem`);
    L.push('');
    L.push('3. ATIVIDADES DE PESQUISA E INOVAÇÃO');
    p.pesquisa.forEach((x) => L.push(`- ${nome(x)}: ${fmt(x.chSemanal)} h/sem${x.inicio ? ' (' + dataBR(x.inicio) + ' a ' + dataBR(x.fim) + ')' : ''}`));
    L.push(`Subtotal: ${fmt(T.pesquisa)} h/sem`);
    L.push('');
    L.push('4. ATIVIDADES DE EXTENSÃO');
    p.extensao.forEach((x) => L.push(`- ${x.atividade || nome(x)} (${x.tipoParticipacao || ''}): ${fmt(x.chSemanal)} h/sem${x.inicio ? ' (' + dataBR(x.inicio) + ' a ' + dataBR(x.fim) + ')' : ''}`));
    L.push(`Subtotal: ${fmt(T.extensao)} h/sem`);
    L.push('');
    L.push('5. ATIVIDADES ADMINISTRATIVO-PEDAGÓGICAS');
    p.adm.forEach((x) => L.push(`- ${nome(x)} (Portaria: ${x.portaria || 's/ portaria'}): ${fmt(x.chSemanal)} h/sem${x.inicio ? ' (' + dataBR(x.inicio) + ' a ' + dataBR(x.fim) + ')' : ''}`));
    L.push(`Subtotal: ${fmt(T.adm)} h/sem`);
    L.push('');
    L.push(`TOTAL: ${fmt(T.total)} h/sem (regime ${reg})`);
    L.push('');
    L.push('RELATO DAS ATIVIDADES (RAD)');
    const rad = p.rad || {};
    const relato = (k) => (rad[k] && rad[k].relato) ? rad[k].relato : '—';
    const status = (k) => (rad[k] && rad[k].status) ? ' [' + rad[k].status + ']' : '';
    p.aulas.forEach((a) => L.push(`- Ensino: ${a.componente}${status('aula:' + a.id)}: ${relato('aula:' + a.id)}`));
    [['apoio', p.apoio], ['pesquisa', p.pesquisa], ['extensao', p.extensao], ['adm', p.adm]].forEach(([k, lista]) => lista.forEach((x) => L.push(`- ${nome(x)}${status(k + ':' + x.id)}: ${relato(k + ':' + x.id)}`)));
    (p.naoPrevistas || []).forEach((x) => L.push(`- Não prevista no PIT: ${x.descricao} (${fmt(x.chSemanal)} h/sem). Comprovação: ${x.comprovacao || '—'}`));
    L.push('');
    L.push('OBSERVAÇÕES');
    L.push(p.observacoes || '—');
    L.push('');
    L.push('Documento gerado pela aplicação PIT e RAD (Res. CONSUP/IFPE nº 8/2020).');
    return L.join('\n');
  }
  function exportTexto(p) {
    if (!p) return;
    baixar(new Blob([textoPitRad(p)], { type: 'text/plain;charset=utf-8' }), `PIT-RAD_${(p.professor || 'docente').replace(/\s+/g, '_')}_${p.semestre || ''}.txt`);
  }

  function exportJson() {
    const blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
    baixar(blob, `pit-rad-backup-${new Date().toISOString().slice(0, 10)}.json`);
  }

  function baixar(blob, nome) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nome; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  function exportXlsx(p) {
    if (!p) return;
    const T = ch(p);
    const aoa = [['PLANO INDIVIDUAL DE TRABALHO'], ['Semestre', p.semestre], ['Campus', p.campus], ['Coordenação', p.coordenacao], ['Professor(a)', p.professor], ['Grupo', p.grupo], ['Regime', p.regime], [],
      ['AULAS'], ['Componente', 'Curso', 'Período', 'C.H. total', 'C.H. semanal', 'Preparação']];
    p.aulas.forEach((a) => aoa.push([a.componente, a.curso, a.periodo, a.chTotal, a.chSemanal, a.chPrep]));
    aoa.push(['TOTAL', '', '', '', T.aulas, T.prep], [], ['ATIVIDADES DE APOIO AO ENSINO'], ['Atividade', 'Local/Portaria', 'C.H. semanal']);
    p.apoio.forEach((a) => aoa.push([(CATID[a.atividadeId] || {}).nome || a.atividade, a.local, a.chSemanal]));
    aoa.push([], ['ATIVIDADES DE PESQUISA'], ['Atividade', 'C.H. semanal']);
    p.pesquisa.forEach((a) => aoa.push([(CATID[a.atividadeId] || {}).nome || a.atividade, a.chSemanal]));
    aoa.push([], ['ATIVIDADES DE EXTENSÃO'], ['Projeto', 'Participação', 'Início', 'Término', 'C.H. semanal']);
    p.extensao.forEach((a) => aoa.push([a.atividade, a.tipoParticipacao, a.inicio, a.fim, a.chSemanal]));
    aoa.push([], ['ATIVIDADES ADMINISTRATIVO-PEDAGÓGICAS'], ['Atividade', 'Portaria', 'Início', 'Término', 'C.H. semanal']);
    p.adm.forEach((a) => aoa.push([(CATID[a.atividadeId] || {}).nome || a.atividade, a.portaria, a.inicio, a.fim, a.chSemanal]));
    aoa.push([], ['DISTRIBUIÇÃO', 'Aulas', 'Preparação', 'Apoio', 'Pesquisa', 'Extensão', 'Adm.-ped.', 'Total'], ['h/sem', T.aulas, T.prep, T.apoio, T.pesquisa, T.extensao, T.adm, T.total]);
    aoa.push([], ['VALIDAÇÃO'], ...validar(p).map((m) => [m.nivel, m.msg]));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'PIT');
    const rad = p.rad || {};
    const linhasRad = [['RELATÓRIO DE ATIVIDADES DESENVOLVIDAS', p.semestre], ['Professor(a)', p.professor], [], ['Tipo', 'Atividade', 'C.H. semanal', 'Status', 'Relato e comprovação']];
    const nome = (x) => (CATID[x.atividadeId] || {}).nome || x.atividade || x.componente || '';
    const tipos = [['Ensino', p.aulas, 'aula'], ['Apoio ao ensino', p.apoio, 'apoio'], ['Pesquisa e inovação', p.pesquisa, 'pesquisa'], ['Extensão', p.extensao, 'extensao'], ['Administrativo-pedagógico', p.adm, 'adm']];
    tipos.forEach(([rot, lista, pref]) => lista.forEach((x) => {
      const r = rad[pref + ':' + x.id] || {};
      linhasRad.push([rot, nome(x), x.chSemanal, r.status || '', r.relato || '']);
    }));
    linhasRad.push([], ['Atividades não previstas no PIT']);
    (p.naoPrevistas || []).forEach((x) => linhasRad.push(['Não prevista', x.descricao, x.chSemanal, '', x.comprovacao || '']));
    linhasRad.push([], ['Observações', p.observacoes || '']);
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(linhasRad), 'RAD');
    XLSX.writeFile(wb, `PIT_${(p.professor || 'docente').replace(/\s+/g, '_')}_${p.semestre || ''}.xlsx`);
  }

  // ---------- início ----------
  attachEvents();
  render();
})();
