const puppeteer = require('puppeteer-core');
const path = require('path');

const path = require('path');
const PIT = path.join(__dirname, '../../fontes/Pit_hitalo_2026.2.xlsx');
const URL = process.env.PIT_URL || 'http://127.0.0.1:1313/';

(async () => {
  const browser = await puppeteer.launch({
    executablePath: '/usr/bin/google-chrome',
    headless: true,
    args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'],
  });
  const page = await browser.newPage();
  const erros = [];
  page.on('pageerror', (e) => erros.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') erros.push('console: ' + m.text()); });
  await page.goto(URL, { waitUntil: 'load' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'load' });

  // importa o PIT
  const input = await page.waitForSelector('input[data-act="importXlsx"]');
  await input.uploadFile(PIT);
  await new Promise((r) => setTimeout(r, 1500));

  // a importação leva para a aba RAD
  const radTxt = await page.$eval('#app', (el) => el.innerText);
  console.log('--- RAD (primeiros 900 chars) ---');
  console.log(radTxt.slice(0, 900));

  // dados gravados
  const dados = await page.evaluate(() => JSON.parse(localStorage.getItem('pitrad.v1')));
  const pits = Object.values(dados.pits);
  const p = pits[0];
  console.log('--- PIT importado ---');
  console.log(JSON.stringify({
    semestre: p.semestre, professor: p.professor, campus: p.campus, coordenacao: p.coordenacao,
    grupo: p.grupo, regime: p.regime,
    aulas: p.aulas.map((a) => [a.componente, a.curso, a.ppcId, a.chSemanal, a.chPrep]),
    apoio: p.apoio.map((a) => [a.atividade, a.atividadeId, a.chSemanal]),
    pesquisa: p.pesquisa.length, extensao: p.extensao.length,
    adm: p.adm.map((a) => [a.atividade, a.atividadeId, a.portaria, a.inicio, a.fim, a.chSemanal]),
    portarias: dados.portarias.length,
  }, null, 1));

  // validação
  await page.click('#nav button[data-view="validacao"]');
  await new Promise((r) => setTimeout(r, 400));
  const val = await page.$eval('#app', (el) => el.innerText);
  console.log('--- VALIDAÇÃO ---');
  console.log(val.slice(0, 1800));

  // editor
  await page.click('#nav button[data-view="editor"]');
  await new Promise((r) => setTimeout(r, 400));
  const ed = await page.$eval('#app', (el) => el.innerText);
  console.log('--- EDITOR (primeiros 600) ---');
  console.log(ed.slice(0, 600));

  await page.screenshot({ path: path.join(__dirname, 'editor.png'), fullPage: true });
  console.log('--- ERROS JS ---');
  console.log(erros.join('\n') || 'nenhum');
  await browser.close();
})().catch((e) => { console.error('FALHA', e); process.exit(1); });
