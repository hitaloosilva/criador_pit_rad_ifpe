// Testa a importação da planilha de horário e as sugestões de aulas, e a exportação do PIT.
const puppeteer = require('puppeteer-core');
const assert = require('assert');
const path = require('path');
const URL = process.env.PIT_URL || 'http://127.0.0.1:1313/';
const HORARIO = path.join(__dirname, '../../fontes/2026.2/HORÁRIO GERAL 2026.2.xlsx');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-gpu','--disable-dev-shm-usage'] });
  const page = await b.newPage();
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  await page.goto(URL, { waitUntil: 'load' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'load' });
  await page.click('[data-act="novoPit"]'); await sleep(200);
  await page.$eval('input[data-k="identificadorHorario"]', (el) => { el.value = 'SAMARONE'; el.dispatchEvent(new Event('change', { bubbles: true })); });
  await sleep(150);
  // Horário é importado na tela inicial (sem sair dela); sugestões via link "Horário".
  await page.click('#nav button[data-view="inicio"]'); await sleep(200);
  const input = await page.waitForSelector('input[data-act="importHorario"]');
  await input.uploadFile(HORARIO);
  await page.waitForFunction(() => document.body.innerText.includes('horários importados'), { timeout: 30000 });
  await sleep(400);
  await page.click('button[data-act="go"][data-view="horario"]'); await sleep(300);
  const txt = await page.$eval('#app', (el) => el.innerText);
  console.log(txt.slice(0, 600));
  const nSug = await page.$$eval('button[data-act="addSug"]', (els) => els.length);
  console.log('sugestões:', nSug);
  assert.ok(nSug > 0, 'nenhuma sugestão do horário para SAMARONE');
  await page.click('button[data-act="addSug"][data-i="0"]'); await sleep(300);
  const d = await page.evaluate(() => JSON.parse(localStorage.getItem('pitrad.v1')));
  const p = d.pits[d.atual];
  console.log('aula adicionada do horário:', JSON.stringify(p.aulas[0]));
  assert.equal(p.aulas.length, 1);
  assert.ok(p.aulas[0].chSemanal > 0);
  // exportação .xlsx a partir do RAD (não pode gerar erro de JavaScript)
  await page.click('#nav button[data-view="documento"]'); await sleep(300);
  await page.click('[data-act="xlsxPit"]'); await sleep(800);
  assert.equal(erros.length, 0, 'erro na exportação: ' + erros.join(' | '));
  console.log('EXPORTAÇÃO .xlsx OK');
  console.log('HORÁRIO OK');
  console.log('erros JS:', erros.length ? erros.join(' | ') : 'nenhum');
  await b.close();
})().catch((e) => { console.error('FALHA', e.message); process.exit(1); });
