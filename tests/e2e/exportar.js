// Testa acessibilidade (tamanho do texto, alto contraste, rótulos, avisos) e exportações ODT e PDF.
// O ODT é aberto e convertido pelo LibreOffice, e o PDF é lido com pdftotext: valida o arquivo de verdade.
const puppeteer = require('puppeteer-core');
const assert = require('assert');
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');
const URL = process.env.PIT_URL || 'http://127.0.0.1:1313/';
const RUN = path.join(__dirname, '.run');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-gpu','--disable-dev-shm-usage'] });
  const page = await b.newPage(); await page.setViewport({ width: 1280, height: 900 });
  const erros = []; page.on('pageerror', (e) => erros.push(e.message));
  await page.goto(URL, { waitUntil: 'load' });
  await page.evaluate(() => {
    localStorage.clear();
    const id = 'teste1';
    const pit = { id, semestre: '2026.2', campus: 'Belo Jardim', coordenacao: 'CCES', professor: 'Maria Teste', identificadorHorario: '', regime: 'DE', grupo: 'IV', funcaoDirecao: false, funcaoReitoria: false, observacoes: 'Observação de teste.', naoPrevistas: [], origem: 'manual', rad: { 'aula:a1': { status: 'Finalizado', relato: 'Aulas ministradas e comprovadas.' } },
      aulas: [{ id: 'a1', ppcId: 'es-2019-2', curso: 'Bacharelado em Engenharia de Software', componente: 'Redes de Computadores II', periodo: 5, chTotal: 60, chSemanal: 3, chPrep: 3 }],
      apoio: [{ id: 'p1', atividadeId: 'atendimento_discente', atividade: 'Atendimento ao discente', local: 'Sala 3', chSemanal: 2 }],
      pesquisa: [], extensao: [], adm: [{ id: 'd1', atividadeId: 'adm_comissao', atividade: 'Comissão', portaria: 'Portaria 1/2026', inicio: '2026-02-19', fim: '2027-02-18', chSemanal: 2 }] };
    localStorage.setItem('pitrad.v1', JSON.stringify({ pits: { [id]: pit }, portarias: [], horario: null, atual: id }));
  });
  await page.reload({ waitUntil: 'load' }); await sleep(300);

  // --- acessibilidade ---
  await page.click('[data-pref="fonte+"]'); await sleep(150);
  assert.ok(await page.evaluate(() => document.documentElement.classList.contains('fonte-g')), 'A+ não aumentou o texto');
  await page.click('[data-pref="fonte+"]'); await sleep(150);
  assert.ok(await page.evaluate(() => document.documentElement.classList.contains('fonte-xg')), 'segundo A+ deveria chegar ao máximo');
  await page.click('[data-pref="contraste"]'); await sleep(150);
  assert.equal(await page.$eval('[data-pref="contraste"]', (el) => el.getAttribute('aria-pressed')), 'true');
  await page.reload({ waitUntil: 'load' }); await sleep(300);
  assert.ok(await page.evaluate(() => document.documentElement.classList.contains('contraste') && document.documentElement.classList.contains('fonte-xg')), 'preferências não persistiram após recarregar');
  console.log('acessibilidade: tamanho do texto, alto contraste e persistência OK');

  // campos de edição com nome para leitor de tela
  await page.click('#nav button[data-view="editor"]'); await sleep(250);
  const semRotulo = await page.$$eval('#app input, #app select, #app textarea', (els) => els.filter((e) => !e.getAttribute('aria-label') && !(e.labels && e.labels.length) && e.type !== 'file').length);
  assert.equal(semRotulo, 0, `${semRotulo} campo(s) sem nome acessível`);
  console.log('campos com nome acessível: OK');

  // avisos com ícone e palavra (não só cor)
  await page.click('#nav button[data-view="validacao"]'); await sleep(250);
  const temIcone = await page.$$eval('#app .msg .ico', (els) => els.length > 0);
  assert.ok(temIcone, 'avisos sem ícone');
  console.log('avisos com ícone e texto: OK');

  // --- exportações: captura os blobs gerados ---
  await page.evaluate(() => {
    window.__blobs = [];
    const orig = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (bl) => { window.__blobs.push(bl); return orig(bl); };
  });
  await page.click('#nav button[data-view="documento"]'); await sleep(300);
  await page.click('[data-act="odt"]'); await sleep(500);
  await page.click('[data-act="pdf"]'); await sleep(1500);
  const blobs = await page.evaluate(async () => {
    const out = [];
    for (const bl of window.__blobs) {
      const buf = new Uint8Array(await bl.arrayBuffer());
      let s = ''; for (let i = 0; i < buf.length; i++) s += String.fromCharCode(buf[i]);
      out.push({ tipo: bl.type, b64: btoa(s) });
    }
    return out;
  });
  assert.ok(blobs.length >= 2, 'exportação não gerou arquivos (' + blobs.length + ')');
  const odtB = blobs.find((x) => x.tipo.includes('opendocument'));
  const pdfB = blobs.find((x) => x.tipo.includes('pdf') || x.tipo === '');
  assert.ok(odtB, 'ODT não gerado');
  fs.writeFileSync(path.join(RUN, 'out.odt'), Buffer.from(odtB.b64, 'base64'));
  // PDF: o jsPDF pode gerar Blob sem tipo; aceita o segundo arquivo
  const pdfCand = blobs.filter((x) => x !== odtB)[0];
  assert.ok(pdfCand, 'PDF não gerado');
  fs.writeFileSync(path.join(RUN, 'out-app.pdf'), Buffer.from(pdfCand.b64, 'base64'));
  console.log('arquivos gerados:', blobs.map((x) => x.tipo || '(sem tipo)').join(', '));

  const txtPdfNorm = (t) => t.replace(/\s+/g, ' ');
  // valida o ODT: LibreOffice converte para PDF e o texto deve estar lá
  execFileSync('soffice', ['-env:UserInstallation=file://' + path.join(RUN, 'lo-profile'), '--headless', '--convert-to', 'pdf', '--outdir', RUN, path.join(RUN, 'out.odt')], { stdio: 'ignore', timeout: 120000 });
  const txtOdt = execFileSync('pdftotext', ['-layout', path.join(RUN, 'out.pdf'), '-']).toString();
  const txtOdtN = txtPdfNorm(txtOdt);
  for (const t of ['PLANO INDIVIDUAL DE TRABALHO', 'Redes de Computadores II', 'RELATÓRIO DE ATIVIDADES DESENVOLVIDAS', 'DISTRIBUIÇÃO DA CARGA HORÁRIA']) assert.ok(txtOdtN.includes(t), 'ODT sem: ' + t);
  console.log('ODT aberto pelo LibreOffice: texto e tabelas OK');

  // valida o PDF gerado pela aplicação
  const txtPdf = txtPdfNorm(execFileSync('pdftotext', ['-layout', path.join(RUN, 'out-app.pdf'), '-']).toString());
  for (const t of ['PLANO INDIVIDUAL DE TRABALHO', 'Redes de Computadores II', 'RELATÓRIO DE ATIVIDADES DESENVOLVIDAS', 'Aulas ministradas', 'Finalizado']) assert.ok(txtPdf.includes(t), 'PDF sem: ' + t);
  const info = execFileSync('pdfinfo', [path.join(RUN, 'out-app.pdf')]).toString();
  assert.ok(/Pages:\s+[2-9]/.test(info), 'PDF deveria ter PIT e RAD em páginas separadas: ' + info);
  console.log('PDF: texto, tabelas e 2 páginas OK');
  assert.equal(erros.length, 0, erros.join(' | '));
  console.log('EXPORTAR E ACESSIBILIDADE OK');
  await b.close();
})().catch((e) => { console.error('FALHA:', e.message); process.exit(1); });
