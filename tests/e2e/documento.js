// Testa o documento no layout da planilha: tabelas na tela e estrutura/estilos do .xlsx exportado.
const puppeteer = require('puppeteer-core');
const assert = require('assert');
const URL = process.env.PIT_URL || 'http://127.0.0.1:1313/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-gpu','--disable-dev-shm-usage'] });
  const page = await b.newPage();
  await page.setViewport({ width: 1280, height: 900 });
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  await page.goto(URL, { waitUntil: 'load' });
  await page.evaluate(() => {
    localStorage.clear();
    const id = 'teste1';
    const pit = { id, semestre: '2026.2', campus: 'Belo Jardim', coordenacao: 'CCES', professor: 'Maria Teste', identificadorHorario: '', regime: 'DE', grupo: 'IV',
      funcaoDirecao: false, funcaoReitoria: false, observacoes: 'Observação de teste.', naoPrevistas: [], origem: 'manual', rad: { 'aula:a1': { status: 'Finalizado', relato: 'Aulas ministradas.' } },
      aulas: [{ id: 'a1', ppcId: 'es-2019-2', curso: 'Bacharelado em Engenharia de Software', componente: 'Redes de Computadores II', periodo: 5, chTotal: 60, chSemanal: 3, chPrep: 3 }],
      apoio: [{ id: 'p1', atividadeId: 'atendimento_discente', atividade: 'Atendimento ao discente', local: 'Sala 3', chSemanal: 2 }],
      pesquisa: [], extensao: [], adm: [{ id: 'd1', atividadeId: 'adm_comissao', atividade: 'Comissão', portaria: 'Portaria 1/2026', inicio: '2026-02-19', fim: '2027-02-18', chSemanal: 2 }] };
    localStorage.setItem('pitrad.v1', JSON.stringify({ pits: { [id]: pit }, portarias: [], horario: null, atual: id }));
  });
  await page.reload({ waitUntil: 'load' }); await sleep(300);
  await page.click('#nav button[data-view="documento"]'); await sleep(300);
  const html = await page.$eval('#app', (el) => el.innerHTML);
  const texto = await page.$eval('#app', (el) => el.innerText);
  const nTab = await page.$$eval('table.doc', (els) => els.length);
  assert.equal(nTab, 2, 'deveria haver 2 tabelas (PIT e RAD)');
  for (const t of ['PLANO INDIVIDUAL DE TRABALHO', 'COMPONENTES CURRICULARES', 'ATIVIDADES DE APOIO AO ENSINO', 'DISTRIBUIÇÃO DA CARGA HORÁRIA', 'RELATÓRIO DE ATIVIDADES DESENVOLVIDAS', 'Redes de Computadores II']) {
    assert.ok(texto.includes(t), 'texto ausente: ' + t);
  }
  console.log('tela: 2 tabelas, cabeçalhos e conteúdo OK');
  // mesclagens na tabela (colspan) presentes
  assert.ok(html.includes('colspan="3"'), 'faltam células mescladas');

  // exportação: captura o blob gerado (arquivos separados, com logo) e confere estrutura e estilos
  await page.evaluate(() => {
    window.__cap = null;
    const orig = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (bl) => { window.__ultimoBlob = bl; return orig(bl); };
  });
  await page.click('[data-act="xlsxPit"]'); await sleep(1200);
  const cap = await page.evaluate(async () => {
    const bl = window.__ultimoBlob; if (!bl) return null;
    const buf = new Uint8Array(await bl.arrayBuffer());
    let str = ''; for (let i = 0; i < buf.length; i++) str += String.fromCharCode(buf[i]);
    return { nome: 'PIT.xlsx', b64: btoa(str) };
  });
  assert.ok(cap && cap.nome.endsWith('.xlsx'), 'exportação não gerou arquivo');
  require('fs').writeFileSync(require('path').join(__dirname,'.run','ultimo.b64'), cap.b64);
  require('child_process').execFileSync('sh', ['-c', 'base64 -d "$1" > "$2"', 'sh', require('path').join(__dirname,'.run','ultimo.b64'), require('path').join(__dirname,'.run','ultimo.xlsx')]);
  const info = await page.evaluate((b64) => {
    const wb = XLSX.read(b64, { type: 'base64', cellStyles: true });
    const pit = wb.Sheets['PIT'], rad = wb.Sheets['RAD'];
    const celula = (ws, texto) => { for (const k of Object.keys(ws)) if (k[0] !== '!' && ws[k].v === texto) return { k, c: ws[k] }; return null; };
    const secao = celula(pit, 'AULAS');
    const comp = celula(pit, 'Redes de Computadores II');
    return {
      abas: wb.SheetNames,
      mesclagensPIT: (pit['!merges'] || []).length,
      mesclagensRAD: rad ? (rad['!merges'] || []).length : 0,
      corSecao: secao && secao.c.s && secao.c.s.fill && secao.c.s.fill.fgColor && secao.c.s.fill.fgColor.rgb,
      bordaComponente: !!(comp && comp.c.s && comp.c.s.border && comp.c.s.border.top),
      debugS: comp ? JSON.stringify(comp.c.s) : 'nao achou',
      valorTotalHoras: celula(pit, 60) ? 'ok' : 'sem 60',
      colunas: (pit['!cols'] || []).length,
      temRAD: true, // arquivo separado do PIT; RAD conferido no exportar.js
      titulo: Object.values(pit).find((c) => c && typeof c.v === 'string' && c.v.includes('PLANO INDIVIDUAL'))?.v || '',
    };
  }, cap.b64);
  console.log('xlsx:', JSON.stringify(info));
  assert.deepEqual(info.abas, ['PIT']);
  assert.ok(info.mesclagensPIT >= 10, 'poucas mesclagens no PIT: ' + info.mesclagensPIT);
  assert.equal(info.colunas, 7, 'deve ter 7 colunas como na planilha');
  assert.equal(info.titulo, 'PLANO INDIVIDUAL DE TRABALHO');
  const { execFileSync } = require('child_process');
  const xlsxPath = require('path').join(__dirname, '.run', 'ultimo.xlsx');
  const estiloDe = (texto) => JSON.parse(execFileSync('python3', ['-c', `
import zipfile,re,sys,json
z=zipfile.ZipFile(sys.argv[1]); sh=z.read('xl/worksheets/sheet1.xml').decode(); st=z.read('xl/styles.xml').decode()
m=re.search(r'<c r="([A-Z]+\\d+)" s="(\\d+)"[^>]*>(?:(?!</c>).)*'+re.escape(sys.argv[2])+r'(?:(?!</c>).)*</c>', sh)
if not m: print(json.dumps({'achou': False})); sys.exit()
xfs=re.findall(r'<xf\\b.*?(?:/>|</xf>)', re.search(r'<cellXfs.*?</cellXfs>',st,re.S).group(0), re.S)
xf=xfs[int(m.group(2))]
fills=re.findall(r'<fill>.*?</fill>', re.search(r'<fills.*?</fills>',st,re.S).group(0), re.S)
bords=re.findall(r'<border>.*?</border>', re.search(r'<borders.*?</borders>',st,re.S).group(0), re.S)
fid=int(re.search(r'fillId="(\\d+)"', xf).group(1)); bid=int(re.search(r'borderId="(\\d+)"', xf).group(1))
cor=re.search(r'fgColor rgb="([0-9A-Fa-f]{6,8})"', fills[fid]); b=bords[bid]
fundo = cor.group(1)[-6:].upper() if cor else None
print(json.dumps({'achou': True, 'cor': fundo, 'semFundo': fundo is None, 'bordaPreta': ('000000' in b), 'bordaFina': b.count('style="thin"')==4}))
`, xlsxPath, texto]).toString());
  const secaoXml = estiloDe('>AULAS<');
  const compXml = estiloDe('Redes de Computadores II');
  assert.ok(secaoXml.achou && secaoXml.semFundo, 'seção AULAS deve ser monocromática (sem fundo colorido, padrão Anexo II): ' + JSON.stringify(secaoXml));
  assert.ok(compXml.achou && compXml.bordaPreta, 'célula de componente sem borda preta (padrão Anexo II): ' + JSON.stringify(compXml));
  assert.equal(erros.length, 0, erros.join(' | '));
  console.log('DOCUMENTO OK');
  await b.close();
})().catch((e) => { console.error('FALHA:', e.message); process.exit(1); });
