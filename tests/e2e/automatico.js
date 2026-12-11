// Testa o preenchimento automático das horas do componente (conversão hora-aula -> hora-relógio),
// a extensão curricularizada, as optativas e a exportação em texto.
const puppeteer = require('puppeteer-core');
const assert = require('assert');
const URL = process.env.PIT_URL || 'http://127.0.0.1:1313/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function click(page, sel) { await page.click(sel); await sleep(200); }
async function setSel(page, sel, val) {
  await page.$eval(sel, (el, v) => { el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); }, val);
  await sleep(200);
}
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-gpu','--disable-dev-shm-usage'] });
  const page = await b.newPage();
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  await page.goto(URL, { waitUntil: 'load' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'load' });
  await page.click('[data-act="novoPit"]'); await sleep(200);
  const pit = () => page.evaluate(() => { const d = JSON.parse(localStorage.getItem('pitrad.v1')); return d.pits[d.atual]; });
  const casos = [
    // [ppc, componente, periodo-esperado, horas-relogio/semana esperadas, aulas/sem esperadas (min), extensão/sem]
    ['es-2019-2', 'Redes de Computadores II', 3, 4, 45, 0],     // 60 h/r ÷ 20 sem = 3 h/sem; 3 × 60 ÷ 45 = 4 aulas
    ['tec-integrado-2022', 'Língua Portuguesa', 2.49, 3, 50, 0], // 99,6 h/r ÷ 40 sem = 2,49 h/sem; 2,49 × 60 ÷ 50 ≈ 3 aulas
    ['musica-2024', 'Instrumento/Canto 2', 2, 2, 60, 1],         // 40 h ÷ 20 = 2 h/sem; 2 aulas de 60 min; extensão 20 h ÷ 20 = 1 h/sem
  ];
  for (const [ppc, comp, hrSem, aulas, min, ext] of casos) {
    await click(page, '[data-act="addAula"]');
    const idx = (await pit(page)).aulas.length - 1;
    await setSel(page, `select[data-lista="aulas"][data-i="${idx}"][data-f="ppcId"]`, ppc);
    await setSel(page, `select[data-lista="aulas"][data-i="${idx}"][data-f="componente"]`, comp);
    const p = await pit(page);
    const a = p.aulas[idx];
    console.log(`${ppc} / ${comp}: chSemanal=${a.chSemanal} aulas=${a.aulasSemana} min=${a.minutosHoraAula} ext=${a.chExtensao}`);
    assert.equal(a.minutosHoraAula, min, 'minutagem da hora-aula');
    assert.ok(Math.abs(a.chSemanal - hrSem) < 0.01, `h-relógio/sem esperado ${hrSem}, obtido ${a.chSemanal}`);
    assert.ok(Math.abs(a.aulasSemana - aulas) < 0.1, `aulas/sem esperado ${aulas}, obtido ${a.aulasSemana}`);
    assert.ok(Math.abs(a.chExtensao - ext) < 0.01, `extensão/sem esperado ${ext}, obtido ${a.chExtensao}`);
  }
  console.log('conversão hora-aula → hora-relógio: OK');

  // optativas nomeadas do catálogo, sem repetir "Optativa" no mesmo período
  await click(page, '[data-act="addAula"]');
  let idx = (await pit(page)).aulas.length - 1;
  await setSel(page, `select[data-lista="aulas"][data-i="${idx}"][data-f="ppcId"]`, 'es-368-2026');
  await setSel(page, `select[data-lista="aulas"][data-i="${idx}"][data-f="componente"]`, 'Libras');
  let p = await pit(page);
  assert.equal(p.aulas[idx].componente, 'Libras');
  assert.equal(p.aulas[idx].periodo, '');
  console.log('optativa nomeada (Libras, ES 2026): OK');
  // duas "Optativa" no mesmo período devem gerar erro na validação
  await page.evaluate(() => { const d = JSON.parse(localStorage.getItem('pitrad.v1')); const id = d.atual; d.pits[id].aulas.push({ id:'x1', ppcId:'', componente:'Optativa', periodo: 7, chSemanal:3, chPrep:3, chTotal:60, chExtensao:0 }, { id:'x2', ppcId:'', componente:'Optativa', periodo: 7, chSemanal:3, chPrep:3, chTotal:60, chExtensao:0 }); localStorage.setItem('pitrad.v1', JSON.stringify(d)); });
  await page.reload({ waitUntil: 'load' }); await sleep(300);
  await page.click('#nav button[data-view="validacao"]'); await sleep(300);
  const val = await page.$eval('#app', (el) => el.innerText);
  assert.match(val, /Optativa.*mesmo período/);
  console.log('validação: "Optativa" repetida no mesmo período acusada: OK');

  // exportação em texto (SEI) sem erros
  await page.click('#nav button[data-view="rad"]'); await sleep(200);
  await page.click('[data-act="texto"]'); await sleep(500);
  assert.equal(erros.length, 0, 'erros JS: ' + erros.join(' | '));
  console.log('exportação texto (SEI): OK');
  console.log('AUTOMÁTICO OK');
  await b.close();
})().catch((e) => { console.error('FALHA:', e.message); process.exit(1); });
