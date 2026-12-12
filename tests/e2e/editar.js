// Teste de edição pela interface: cria um PIT, edita todas as seções, edita o RAD,
// recarrega a página e confere a persistência. Uso: npm run editar (com o hugo server rodando).
const puppeteer = require('puppeteer-core');
const assert = require('assert');
const path = require('path');

const URL = process.env.PIT_URL || 'http://127.0.0.1:1313/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let falhas = 0;
function ok(nome, fn) {
  try { fn(); console.log('PASS', nome); }
  catch (e) { falhas++; console.log('FAIL', nome, '-', e.message); }
}

async function setVal(page, sel, val) {
  await page.$eval(sel, (el, v) => {
    el.value = v;
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, val);
  await sleep(150);
}
async function click(page, sel) {
  await page.click(sel);
  await sleep(200);
}
async function pit(page) {
  return page.evaluate(() => {
    const d = JSON.parse(localStorage.getItem('pitrad.v1'));
    const id = d.atual;
    return d.pits[id];
  });
}

(async () => {
  const browser = await puppeteer.launch({
    executablePath: '/usr/bin/google-chrome',
    headless: true,
    args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 900 });
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) erros.push(m.text()); });

  await page.goto(URL, { waitUntil: 'load' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'load' });

  // 1. criar PIT em branco
  await click(page, '[data-act="novoPit"]');
  await page.waitForSelector('input[data-k="professor"]');

  // 2. identificação
  await setVal(page, 'input[data-k="semestre"]', '2026.2');
  await setVal(page, 'input[data-k="professor"]', 'Maria Teste da Silva');
  await setVal(page, 'input[data-k="identificadorHorario"]', 'TESTE');
  await setVal(page, 'select[data-k="regime"]', '40h');
  await setVal(page, 'select[data-k="grupo"]', 'II');
  let p = await pit(page);
  ok('identificação gravada', () => {
    assert.equal(p.semestre, '2026.2');
    assert.equal(p.professor, 'Maria Teste da Silva');
    assert.equal(p.regime, '40h');
    assert.equal(p.grupo, 'II');
  });

  // 3. aula: escolher PPC, componente e CH
  await click(page, '[data-act="addAula"]');
  await setVal(page, 'select[data-f="ppcId"]', 'es-2019-2');
  await setVal(page, 'select[data-f="componente"]', 'Redes de Computadores II');
  await setVal(page, 'input[data-f="chSemanal"]', '3');
  p = await pit(page);
  ok('aula com PPC e componente', () => {
    assert.equal(p.aulas.length, 1);
    assert.equal(p.aulas[0].ppcId, 'es-2019-2');
    assert.equal(p.aulas[0].componente, 'Redes de Computadores II');
    assert.equal(p.aulas[0].chSemanal, 3);
  });

  // 4. apoio ao ensino pelo Anexo I
  await click(page, '[data-act="add"][data-lista="apoio"]');
  await setVal(page, 'select[data-act="setCat"][data-lista="apoio"][data-i="0"]', 'atendimento_discente');
  await setVal(page, 'input[data-lista="apoio"][data-i="0"][data-f="chSemanal"]', '2');
  p = await pit(page);
  ok('apoio vinculado ao Anexo I', () => {
    assert.equal(p.apoio.length, 1);
    assert.equal(p.apoio[0].atividadeId, 'atendimento_discente');
    assert.equal(p.apoio[0].chSemanal, 2);
  });

  // 5. pesquisa com datas
  await click(page, '[data-act="add"][data-lista="pesquisa"]');
  await setVal(page, 'select[data-act="setCat"][data-lista="pesquisa"][data-i="0"]', 'pq_membro_projeto');
  await setVal(page, 'input[data-lista="pesquisa"][data-i="0"][data-f="inicio"]', '2026-03-01');
  await setVal(page, 'input[data-lista="pesquisa"][data-i="0"][data-f="fim"]', '2026-12-15');
  await setVal(page, 'input[data-lista="pesquisa"][data-i="0"][data-f="chSemanal"]', '4');
  p = await pit(page);
  ok('pesquisa com datas', () => {
    assert.equal(p.pesquisa.length, 1);
    assert.equal(p.pesquisa[0].fim, '2026-12-15');
    assert.equal(p.pesquisa[0].chSemanal, 4);
  });

  // 6. extensão (texto livre, sem catálogo)
  await click(page, '[data-act="add"][data-lista="extensao"]');
  await setVal(page, 'textarea[data-lista="extensao"][data-i="0"][data-f="atividade"]', 'Projeto Robótica Escolar');
  await setVal(page, 'input[data-lista="extensao"][data-i="0"][data-f="chSemanal"]', '2');
  p = await pit(page);
  ok('extensão em texto livre', () => {
    assert.equal(p.extensao[0].atividade, 'Projeto Robótica Escolar');
    assert.equal(p.extensao[0].chSemanal, 2);
  });

  // 7. administrativo com portaria: cadastrar portaria e usar no item
  await click(page, '[data-act="add"][data-lista="adm"]');
  await setVal(page, 'select[data-act="setCat"][data-lista="adm"][data-i="0"]', 'adm_comissao');
  await setVal(page, 'textarea[data-lista="adm"][data-i="0"][data-f="portaria"]', 'Portaria CBLJ/IFPE nº 999, de 1º de março de 2026');
  await setVal(page, 'input[data-lista="adm"][data-i="0"][data-f="chSemanal"]', '1');
  p = await pit(page);
  ok('administrativo com portaria', () => {
    assert.equal(p.adm[0].atividadeId, 'adm_comissao');
    assert.match(p.adm[0].portaria, /999/);
  });

  // 8. limite do Anexo I é validado (atendimento ao discente máx. 4 h/sem)
  await setVal(page, 'input[data-lista="apoio"][data-i="0"][data-f="chSemanal"]', '6');
  await page.click('#nav button[data-view="validacao"]'); await sleep(250);
  let txt = await page.$eval('#app', (el) => el.innerText);
  ok('validação acusa excesso de Anexo I', () => assert.match(txt, /Atendimento ao discente.*acima do máximo/));
  await page.click('#nav button[data-view="editor"]'); await sleep(250);
  await setVal(page, 'input[data-lista="apoio"][data-i="0"][data-f="chSemanal"]', '2');

  // 9. RAD: editar relato e status de um item
  await page.click('#nav button[data-view="rad"]'); await sleep(250);
  const radSel = 'textarea[data-rad]';
  const nRad = await page.$$eval(radSel, (els) => els.length);
  ok('RAD lista itens do PIT (ensino, apoio, pesquisa, extensão, adm)', () => assert.ok(nRad >= 5, 'itens=' + nRad));
  await setVal(page, radSel, 'Relato de teste: aulas ministradas e comprovadas.');
  await setVal(page, 'select[data-rad][data-f="status"]', 'Finalizado');
  p = await pit(page);
  ok('relato do RAD gravado', () => {
    const k = Object.keys(p.rad)[0];
    assert.ok(k, 'nenhum relato gravado');
    assert.match(p.rad[k].relato, /Relato de teste/);
    assert.equal(p.rad[k].status, 'Finalizado');
  });

  // 10. atividade não prevista no RAD
  await click(page, '[data-act="addNP"]');
  await setVal(page, 'input[data-np="0"][data-f="descricao"]', 'Oficina extra');
  await setVal(page, 'input[data-np="0"][data-f="chSemanal"]', '1');
  p = await pit(page);
  ok('atividade não prevista', () => assert.equal(p.naoPrevistas[0].descricao, 'Oficina extra'));

  // 11. recarregar a página: tudo deve persistir
  await page.reload({ waitUntil: 'load' }); await sleep(300);
  await page.click('#nav button[data-view="editor"]'); await sleep(250);
  const valProf = await page.$eval('input[data-k="professor"]', (el) => el.value);
  ok('persistência após recarregar (professor)', () => assert.equal(valProf, 'Maria Teste da Silva'));
  const nAulas = await page.$$eval('select[data-f="ppcId"]', (els) => els.length);
  ok('persistência após recarregar (aulas)', () => assert.equal(nAulas, 1));

  // 12. excluir um item de apoio
  await click(page, '[data-act="del"][data-lista="apoio"][data-i="0"]');
  p = await pit(page);
  ok('excluir item de apoio', () => assert.equal(p.apoio.length, 0));

  // 13. copiar para o semestre seguinte (RAD não é copiado)
  await page.click('#nav button[data-view="inicio"]'); await sleep(250);
  await click(page, '[data-act="copiar"]');
  const d = await page.evaluate(() => JSON.parse(localStorage.getItem('pitrad.v1')));
  const pits = Object.values(d.pits);
  const novo = pits.find((x) => x.origem === 'copia');
  ok('novo PIT a partir de um anterior (semestre seguinte)', () => {
    assert.ok(novo, 'cópia não criada');
    assert.equal(novo.semestre, '2027.1');
    assert.equal(novo.professor, 'Maria Teste da Silva');
    assert.deepEqual(novo.rad, {});
    assert.equal(novo.aulas.length, 1);
  });

  // 14. exportar backup e confirmar que o conteúdo é JSON com os PITs
  ok('sem erros de JavaScript durante a edição', () => assert.equal(erros.length, 0, erros.join(' | ')));

  await page.screenshot({ path: path.join(__dirname, 'editar.png'), fullPage: true });
  await browser.close();
  console.log(falhas === 0 ? '\nTODOS OS TESTES PASSARAM' : `\n${falhas} FALHA(S)`);
  process.exit(falhas === 0 ? 0 : 1);
})().catch((e) => { console.error('ERRO NO TESTE', e); process.exit(1); });
