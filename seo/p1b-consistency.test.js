/**
 * seo/p1b-consistency.test.js — Testes automatizados P1-B
 * Cobre IndexNow, Inventário dinâmico, Saúde Técnica (SEO Health / internal-links),
 * Score On-Page Médio e Simulador GOS, contratos e preservação de segurança/público.
 *
 * Executar: node seo/p1b-consistency.test.js
 */

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const vm = require('vm');

const app = require('../server');
const cache = require('./cache');
const indexnow = require('./indexnow');
const inventory = require('./inventory');
const simulator = require('./gos/simulator');
const gosEngine = require('./gos/engine');
const growthEngine = require('./growth/engine');
const recommend = require('./growth/recommend');
const internalLinks = require('./growth/internal-links');
const trends = require('./growth/trends');
const googleProvider = require('./search-console/index');

let passed = 0;
let failed = 0;
const failures = [];

function assert(condition, name) {
  if (condition) {
    passed++;
    console.log(`  ✅ ${name}`);
  } else {
    failed++;
    failures.push(name);
    console.log(`  ❌ ${name}`);
  }
}

function httpRequest(server, reqPath, options = {}) {
  const addr = server.address();
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: '127.0.0.1',
      port: addr.port,
      path: reqPath,
      method: options.method || 'GET',
      headers: options.headers || {}
    }, (res) => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => resolve({
        status: res.statusCode,
        headers: res.headers,
        body: data
      }));
    });
    req.on('error', reject);
    req.end();
  });
}

function extractInlineScript(htmlPath) {
  const html = fs.readFileSync(htmlPath, 'utf8');
  const start = html.indexOf('<script>');
  const end = html.lastIndexOf('</script>');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error(`Script inline não encontrado em ${htmlPath}`);
  }
  return html.slice(start + '<script>'.length, end);
}

function createDomSandbox(scriptCode, fetchImpl) {
  const elements = Object.create(null);
  const alerts = [];

  function ensureEl(id) {
    if (!elements[id]) {
      elements[id] = {
        id,
        textContent: '',
        innerHTML: '',
        className: '',
        value: '',
        style: {},
        addEventListener() {}
      };
    }
    return elements[id];
  }

  const contextObj = {
    URLSearchParams: class {
      get() { return ''; }
    },
    AbortController,
    setTimeout,
    clearTimeout,
    Promise,
    Date,
    Math,
    JSON,
    Number,
    Array,
    Object,
    String,
    Boolean,
    RegExp,
    Error,
    SyntaxError,
    encodeURIComponent,
    console: { log() {}, warn() {}, error() {} },
    alert(msg) { alerts.push(String(msg)); },
    window: {
      location: { search: '', pathname: '/admin/seo', hash: '' },
      history: { replaceState() {} }
    },
    document: {
      getElementById(id) { return ensureEl(id); },
      querySelectorAll() { return []; }
    },
    fetch: fetchImpl
  };
  contextObj.globalThis = contextObj;

  const ctx = vm.createContext(contextObj);
  vm.runInContext(scriptCode, ctx, { filename: 'inline-admin-script.js' });
  ctx.SEO_RETRY_DELAY = 0;

  return { ctx, elements, alerts };
}

function makeMockResponse({ status = 200, jsonData = null, textData = null, invalidJson = false }) {
  return {
    status,
    ok: status >= 200 && status < 300,
    async json() {
      if (invalidJson) throw new SyntaxError('Unexpected token < in JSON');
      return jsonData;
    },
    async text() {
      if (textData !== null) return textData;
      return JSON.stringify(jsonData || {});
    }
  };
}

async function runTests() {
  console.log('\n📋 P1-B — Consistência SEO, IndexNow, Inventário e Simulador\n');

  const PUBLIC_DIR = path.join(__dirname, '..', 'public');
  const SEO_HTML_PATH = path.join(PUBLIC_DIR, 'admin', 'seo.html');
  const GROWTH_HTML_PATH = path.join(PUBLIC_DIR, 'admin', 'growth.html');
  const seoScript = extractInlineScript(SEO_HTML_PATH);
  const growthScript = extractInlineScript(GROWTH_HTML_PATH);

  // Chaves exclusivamente sintéticas de teste
  const SYNTH_ADMIN_KEY = 'synthetic-p1b-admin-key-0001';
  const SYNTH_INDEXNOW_KEY = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'linkmagico-p1b-'));

  try {
    // =========================================================================
    // 1. INDEXNOW — Validação backend real e sem vazamento de chave
    // =========================================================================
    console.log('⚡ 1. IndexNow (Backend + Segurança)');

    const tmpIndexNowDir = path.join(tmpRoot, 'indexnow-pub');
    fs.mkdirSync(tmpIndexNowDir, { recursive: true });

    const sMissing = indexnow.getStatus({ envKey: '', publicDir: tmpIndexNowDir });
    assert(sMissing.status === 'missing_key' && sMissing.hasEnvKey === false && sMissing.hasVerificationFile === false,
      'IndexNow: variável ausente retorna missing_key');

    const sInvalidFmt = indexnow.getStatus({ envKey: '../bad key!', publicDir: tmpIndexNowDir });
    assert(sInvalidFmt.status === 'invalid_key' && sInvalidFmt.validKeyFormat === false && !JSON.stringify(sInvalidFmt).includes('../bad'),
      'IndexNow: formato inválido retorna invalid_key sem expor valor');

    const sMissingFile = indexnow.getStatus({ envKey: SYNTH_INDEXNOW_KEY, publicDir: tmpIndexNowDir });
    assert(sMissingFile.status === 'missing_verification_file' && sMissingFile.hasEnvKey === true && sMissingFile.hasVerificationFile === false,
      'IndexNow: variável presente sem arquivo retorna missing_verification_file');

    const keyFile = path.join(tmpIndexNowDir, `${SYNTH_INDEXNOW_KEY}.txt`);
    fs.writeFileSync(keyFile, 'outra-chave-incorreta', 'utf8');
    const sWrongContent = indexnow.getStatus({ envKey: SYNTH_INDEXNOW_KEY, publicDir: tmpIndexNowDir });
    assert(sWrongContent.status === 'invalid_verification_file' && sWrongContent.hasVerificationFile === true && sWrongContent.verificationContentMatches === false,
      'IndexNow: arquivo com conteúdo incorreto retorna invalid_verification_file');

    // Presença de outro .txt não deve aprovar se arquivo da chave ativa não bater
    fs.writeFileSync(path.join(tmpIndexNowDir, 'ffff0000eeee1111dddd2222cccc3333.txt'), 'ffff0000eeee1111dddd2222cccc3333', 'utf8');
    const sOtherFileOnly = indexnow.getStatus({ envKey: SYNTH_INDEXNOW_KEY, publicDir: tmpIndexNowDir });
    assert(sOtherFileOnly.status === 'invalid_verification_file',
      'IndexNow: outro .txt válido não causa falso positivo para chave configurada');

    fs.writeFileSync(keyFile, SYNTH_INDEXNOW_KEY, 'utf8');
    const sConfigured = indexnow.getStatus({ envKey: SYNTH_INDEXNOW_KEY, publicDir: tmpIndexNowDir });
    assert(sConfigured.status === 'configured' && sConfigured.hasEnvKey === true && sConfigured.hasVerificationFile === true && sConfigured.verificationContentMatches === true,
      'IndexNow: arquivo correspondente e conteúdo exato retornam configured');

    fs.writeFileSync(keyFile, `${SYNTH_INDEXNOW_KEY}\r\n`, 'utf8');
    const sConfiguredNewline = indexnow.getStatus({ envKey: SYNTH_INDEXNOW_KEY, publicDir: tmpIndexNowDir });
    assert(sConfiguredNewline.status === 'configured' && sConfiguredNewline.verificationContentMatches === true,
      'IndexNow: tolera quebra de linha final única no arquivo de verificação');

    const sReadErr = indexnow.getStatus({
      envKey: SYNTH_INDEXNOW_KEY,
      publicDir: tmpIndexNowDir,
      fsImpl: {
        statSync() { return { isFile: () => true }; },
        readFileSync() { const err = new Error(`EACCES: permission denied ${keyFile}`); err.code = 'EACCES'; throw err; }
      }
    });
    assert(sReadErr.status === 'error' && !JSON.stringify(sReadErr).includes(SYNTH_INDEXNOW_KEY) && !JSON.stringify(sReadErr).includes(tmpIndexNowDir),
      'IndexNow: erro de leitura retorna error sem vazar chave nem caminho do arquivo');

    // =========================================================================
    // 2. INVENTÁRIO — Repositório real + Fixtures dinâmicas + Segurança
    // =========================================================================
    console.log('\n📁 2. Inventário Dinâmico');

    const realInv = inventory.getInventory();
    assert(realInv.totalHtmlFiles === 81, `Inventário real: totalHtmlFiles dinâmico (${realInv.totalHtmlFiles} === 81)`);
    assert(realInv.growthAnalyzedPages === 80, `Inventário real: growthAnalyzedPages (${realInv.growthAnalyzedPages} === 80)`);
    assert(realInv.sitemapUrls === 79, `Inventário real: sitemapUrls (${realInv.sitemapUrls} === 79)`);
    assert(
      realInv.clusters && realInv.clusters.totalClusters === 5 &&
      realInv.clusters.totalAssets === 25 && realInv.clusters.totalPages === 30,
      'Inventário real (B5): clusters calculados dinamicamente (5 clusters, 25 ativos, 30 páginas)'
    );

    const urls = realInv.pages.map(p => p.url);
    assert(new Set(urls).size === urls.length, 'Inventário real: zero URLs duplicadas');
    assert(!urls.some(u => u.includes('/admin')), 'Inventário real: public/admin/ excluído');
    assert(!urls.some(u => u.includes('.bak-fase5')), 'Inventário real: arquivos de backup excluídos');
    const rec404 = realInv.pages.find(p => p.url === '/404');
    const recBemvindo = realInv.pages.find(p => p.url === '/BEMVINDO');
    assert(rec404 && rec404.inSitemap === false && rec404.growthEligible === false, 'Inventário real: /404 excluído de sitemap e Growth');
    assert(recBemvindo && recBemvindo.inSitemap === false && recBemvindo.growthEligible === true, 'Inventário real: /BEMVINDO fora do sitemap e elegível ao Growth');
    assert(realInv.excludedFromGrowth.some(e => e.url === '/404'), 'Inventário real: excludedFromGrowth registra /404');
    assert(realInv.excludedFromSitemap.some(e => e.url === '/404') && realInv.excludedFromSitemap.some(e => e.url === '/BEMVINDO'),
      'Inventário real: excludedFromSitemap registra /404 e /BEMVINDO');

    const expectedSeven = [
      '/blog/alternativa-botconversa',
      '/blog/alternativa-manychat',
      '/blog/chatbot-ia-vs-fluxo',
      '/blog/melhor-chatbot-whatsapp-2026',
      '/blog/quanto-custa-chatbot-2026',
      '/ebook',
      '/glossario/llm'
    ];
    assert(expectedSeven.every(u => urls.includes(u)), 'Inventário real: inclui todas as 7 páginas anteriormente omitidas');
    assert(!JSON.stringify(realInv).includes(process.cwd()) && !/[A-Z]:\\\\/i.test(JSON.stringify(realInv)),
      'Inventário real: nenhum caminho absoluto do servidor exposto');

    // Fixtures dinâmicas (adição e remoção alteram as contagens)
    const fxPub = path.join(tmpRoot, 'inv-fixture-pub');
    fs.mkdirSync(path.join(fxPub, 'admin'), { recursive: true });
    fs.mkdirSync(path.join(fxPub, 'blog'), { recursive: true });
    fs.writeFileSync(path.join(fxPub, 'index.html'), '<h1>Home</h1>');
    fs.writeFileSync(path.join(fxPub, 'sobre.html'), '<h1>Sobre</h1>');
    fs.writeFileSync(path.join(fxPub, '404.html'), '<h1>404</h1>');
    fs.writeFileSync(path.join(fxPub, 'BEMVINDO.html'), '<h1>Bemvindo</h1>');
    fs.writeFileSync(path.join(fxPub, 'admin', 'seo.html'), '<h1>Admin</h1>');
    fs.writeFileSync(path.join(fxPub, 'index.html.bak-fase5'), '<h1>Backup</h1>');
    fs.writeFileSync(path.join(fxPub, 'sitemap.xml'),
      '<urlset><url><loc>https://site.linkmagico.app.br/</loc></url><url><loc>https://site.linkmagico.app.br/sobre</loc></url></urlset>');

    const fx1 = inventory.getInventory({ publicDir: fxPub });
    assert(fx1.totalHtmlFiles === 4 && fx1.growthAnalyzedPages === 3 && fx1.sitemapUrls === 2,
      'Fixture inventário inicial: 4 HTML, 3 Growth, 2 Sitemap (admin e backup ignorados)');

    // Adicionar página e atualizar sitemap
    fs.writeFileSync(path.join(fxPub, 'blog', 'novo-artigo.html'), '<h1>Novo</h1>');
    fs.writeFileSync(path.join(fxPub, 'sitemap.xml'),
      '<urlset><url><loc>https://site.linkmagico.app.br/</loc></url><url><loc>https://site.linkmagico.app.br/sobre</loc></url><url><loc>https://site.linkmagico.app.br/blog/novo-artigo</loc></url></urlset>');
    const fx2 = inventory.getInventory({ publicDir: fxPub });
    assert(fx2.totalHtmlFiles === 5 && fx2.growthAnalyzedPages === 4 && fx2.sitemapUrls === 3 && fx2.pages.some(p => p.url === '/blog/novo-artigo'),
      'Fixture inventário após adição: contagens sobem dinamicamente para 5, 4, 3');

    // Remover página e URL do sitemap
    fs.unlinkSync(path.join(fxPub, 'sobre.html'));
    fs.writeFileSync(path.join(fxPub, 'sitemap.xml'),
      '<urlset><url><loc>https://site.linkmagico.app.br/</loc></url><url><loc>https://site.linkmagico.app.br/blog/novo-artigo</loc></url></urlset>');
    const fx3 = inventory.getInventory({ publicDir: fxPub });
    assert(fx3.totalHtmlFiles === 4 && fx3.growthAnalyzedPages === 3 && fx3.sitemapUrls === 2 && !fx3.pages.some(p => p.url === '/sobre'),
      'Fixture inventário após remoção: contagens caem dinamicamente para 4, 3, 2');

    // =========================================================================
    // 3. HTTP BACKEND (Routes + Auth P1-A + IndexNow + Inventário + Simulador)
    // =========================================================================
    console.log('\n🌐 3. Rotas HTTP, Auth P1-A, Simulador e Segurança');

    const server = http.createServer(app);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));

    const prevAdminKey = process.env.SITE_ADMIN_KEY;
    const prevIndexNowKey = process.env.INDEXNOW_KEY;
    const origGetIntelligence = gosEngine.getIntelligence;
    const capturedConsole = [];
    const origLog = console.log;
    const origWarn = console.warn;
    const origErr = console.error;

    try {
      process.env.SITE_ADMIN_KEY = SYNTH_ADMIN_KEY;
      console.warn = (...a) => capturedConsole.push(a.join(' '));
      console.error = (...a) => capturedConsole.push(a.join(' '));

      // Auth obrigatória
      const invUnauth = await httpRequest(server, '/api/seo/inventory');
      const simUnauth = await httpRequest(server, '/api/seo/gos/simulate');
      assert(invUnauth.status === 401 && simUnauth.status === 401,
        'Endpoints P1-B (/inventory e /gos/simulate) exigem autenticação (401 sem credencial)');

      // Compatibilidade x-admin-key + coerência /status vs /health (sem chave IndexNow)
      delete process.env.INDEXNOW_KEY;
      const stMissing = await httpRequest(server, '/api/seo/status', { headers: { 'x-admin-key': SYNTH_ADMIN_KEY } });
      const hlMissing = await httpRequest(server, '/api/seo/health', { headers: { 'x-admin-key': SYNTH_ADMIN_KEY } });
      const stJsonM = JSON.parse(stMissing.body);
      const hlJsonM = JSON.parse(hlMissing.body);
      assert(stMissing.status === 200 && hlMissing.status === 200, '/api/seo/status e /health respondem 200 com x-admin-key');
      assert(stJsonM.indexnow.status === 'missing_key' && JSON.stringify(stJsonM.indexnow) === JSON.stringify(hlJsonM.indexnow),
        'Coerência /status e /health quando INDEXNOW_KEY ausente');

      // Chave sintética com formato inválido sobre HTTP /status vs /health
      process.env.INDEXNOW_KEY = '../invalid key!';
      const stInvKey = await httpRequest(server, '/api/seo/status', { headers: { 'x-admin-key': SYNTH_ADMIN_KEY } });
      const hlInvKey = await httpRequest(server, '/api/seo/health', { headers: { 'x-admin-key': SYNTH_ADMIN_KEY } });
      assert(
        JSON.parse(stInvKey.body).indexnow.status === 'invalid_key' &&
        stInvKey.body.includes('invalid_key') &&
        JSON.stringify(JSON.parse(stInvKey.body).indexnow) === JSON.stringify(JSON.parse(hlInvKey.body).indexnow) &&
        !stInvKey.body.includes('../invalid'),
        'Coerência /status e /health quando INDEXNOW_KEY tem formato inválido sem expor chave'
      );

      // Chave sintética sem arquivo em public/ -> nunca exposta na resposta nem logs
      process.env.INDEXNOW_KEY = SYNTH_INDEXNOW_KEY;
      const stSynth = await httpRequest(server, '/api/seo/status', { headers: { 'x-admin-key': SYNTH_ADMIN_KEY } });
      const hlSynth = await httpRequest(server, '/api/seo/health', { headers: { 'x-admin-key': SYNTH_ADMIN_KEY } });
      const stJsonS = JSON.parse(stSynth.body);
      const hlJsonS = JSON.parse(hlSynth.body);
      assert(stJsonS.indexnow.status === 'missing_verification_file' && JSON.stringify(stJsonS.indexnow) === JSON.stringify(hlJsonS.indexnow),
        'Coerência /status e /health quando arquivo de verificação ausente');
      assert(!stSynth.body.includes(SYNTH_INDEXNOW_KEY) && !hlSynth.body.includes(SYNTH_INDEXNOW_KEY),
        'Nenhuma chave IndexNow é exposta nas respostas JSON de /status ou /health');

      // Rotas públicas preservadas sem dados administrativos
      const pubRoot = await httpRequest(server, '/');
      const pubSm = await httpRequest(server, '/sitemap.xml');
      const pubRt = await httpRequest(server, '/robots.txt');
      assert(pubRoot.status === 200 && !pubRoot.body.includes('growthAnalyzedPages'), 'Rota pública / preservada sem dados admin');
      assert(pubSm.status === 200 && (pubSm.body.match(/<loc>/g) || []).length === 79, 'Rota pública /sitemap.xml preservada com 79 URLs');
      assert(pubRt.status === 200 && pubRt.body.includes('Sitemap:'), 'Rota pública /robots.txt preservada');

      // Inventário via HTTP sem caminhos absolutos
      const invAuth = await httpRequest(server, '/api/seo/inventory', { headers: { 'x-admin-key': SYNTH_ADMIN_KEY } });
      const invJson = JSON.parse(invAuth.body);
      assert(invAuth.status === 200 && invJson.totalHtmlFiles === 81 && invJson.growthAnalyzedPages === 80 && invJson.sitemapUrls === 79,
        'GET /api/seo/inventory autenticado retorna inventário real completo');
      assert(!invAuth.body.includes(process.cwd()) && !invAuth.body.includes('site_repo'),
        'GET /api/seo/inventory não expõe caminhos absolutos do servidor');

      // Simulador GOS — valor real (intel.averageScore = 77)
      const simReal = await httpRequest(server, '/api/seo/gos/simulate?missions=3', { headers: { 'x-admin-key': SYNTH_ADMIN_KEY } });
      const simRealJson = JSON.parse(simReal.body);
      assert(simReal.status === 200 && !simRealJson.error && simRealJson.before.seoHealth === 77 && simRealJson.before.seoHealth !== 75,
        `GET /api/seo/gos/simulate usa intel.averageScore real (${simRealJson.before.seoHealth} === 77, sem hardcode 75)`);

      // Simulador GOS — outros cenários controlados
      gosEngine.getIntelligence = async () => ({ averageScore: 64, totalPages: 80 });
      const sim64 = JSON.parse((await httpRequest(server, '/api/seo/gos/simulate?missions=2', { headers: { 'x-admin-key': SYNTH_ADMIN_KEY } })).body);
      assert(!sim64.error && sim64.before.seoHealth === 64 && sim64.after.seoHealth === 68,
        'Simulador propaga valor arbitrário de intel.averageScore (64 -> 68)');

      gosEngine.getIntelligence = async () => ({ averageScore: 0, totalPages: 80 });
      const simZero = JSON.parse((await httpRequest(server, '/api/seo/gos/simulate?missions=3', { headers: { 'x-admin-key': SYNTH_ADMIN_KEY } })).body);
      assert(!simZero.error && simZero.before.seoHealth === 0 && simZero.after.seoHealth === 6,
        'Simulador aceita valor zero válido (0 -> 6, sem fallback para 60 ou 75)');

      gosEngine.getIntelligence = async () => ({ totalOpportunities: 0, error: true, message: 'Google indisponível' });
      const simUnavail = JSON.parse((await httpRequest(server, '/api/seo/gos/simulate', { headers: { 'x-admin-key': SYNTH_ADMIN_KEY } })).body);
      assert(simUnavail.error === true && simUnavail.before === undefined,
        'Simulador rejeita inteligência indisponível com { error: true } sem inventar 75');
      const gsUnavail = JSON.parse((await httpRequest(server, '/api/seo/gos/growth-score', { headers: { 'x-admin-key': SYNTH_ADMIN_KEY } })).body);
      assert(gsUnavail.error === true && gsUnavail.score === undefined,
        'B3 HTTP: /growth-score rejeita inteligência indisponível sem calcular score falso de 20%');

      for (const badVal of ['75', NaN, -1, 101, null, undefined]) {
        gosEngine.getIntelligence = async () => ({ averageScore: badVal });
        const simBad = JSON.parse((await httpRequest(server, '/api/seo/gos/simulate', { headers: { 'x-admin-key': SYNTH_ADMIN_KEY } })).body);
        assert(simBad.error === true && simBad.before === undefined,
          `Simulador rejeita averageScore inválido (${String(badVal)}) sem inventar 75`);
      }

      // Validação direta de simulator.simulate()
      assert(simulator.simulate({ currentScore: 0, currentSEOHealth: 0, missionsToComplete: 1 }).before.seoHealth === 0,
        'simulator.simulate() direto preserva currentSEOHealth = 0');
      assert(simulator.simulate({ currentScore: 10, currentSEOHealth: 150 }).error === true,
        'simulator.simulate() direto rejeita valor fora da escala 0-100');

      const allCaptured = capturedConsole.join('\n');
      assert(!allCaptured.includes(SYNTH_INDEXNOW_KEY) && !allCaptured.includes(SYNTH_ADMIN_KEY),
        'Logs capturados não vazam chave IndexNow nem chave admin');
    } finally {
      console.log = origLog;
      console.warn = origWarn;
      console.error = origErr;
      gosEngine.getIntelligence = origGetIntelligence;
      if (prevAdminKey === undefined) delete process.env.SITE_ADMIN_KEY;
      else process.env.SITE_ADMIN_KEY = prevAdminKey;
      if (prevIndexNowKey === undefined) delete process.env.INDEXNOW_KEY;
      else process.env.INDEXNOW_KEY = prevIndexNowKey;
      await new Promise(resolve => server.close(resolve));
    }

    // =========================================================================
    // 4. FRONTEND SEO.HTML — Saúde Técnica, internal-links, IndexNow e Inventário
    // =========================================================================
    console.log('\n🖥️ 4. Frontend seo.html (SEO Health, internal-links, IndexNow, Inventário)');

    async function runHealthScenario(ilResponseOrThrow, indexNowStatusObj = { status: 'configured', hasEnvKey: true, validKeyFormat: true, hasVerificationFile: true, verificationContentMatches: true, message: 'OK' }) {
      const fetchMock = async (url) => {
        if (url === '/api/seo/health') {
          return makeMockResponse({
            status: 200,
            jsonData: {
              google: { jwt: true, token: true },
              bing: { api: true },
              indexnow: indexNowStatusObj
            }
          });
        }
        if (url === '/api/seo/status') {
          return makeMockResponse({
            status: 200,
            jsonData: { google: { status: 'ready' }, bing: { status: 'ready' }, indexnow: indexNowStatusObj }
          });
        }
        if (url === '/api/seo/inventory') {
          return makeMockResponse({ status: 200, jsonData: realInv });
        }
        if (url === '/sitemap.xml') {
          return makeMockResponse({ status: 200, textData: '<urlset><url><loc>https://site.linkmagico.app.br/</loc></url></urlset>' });
        }
        if (url === '/robots.txt') {
          return makeMockResponse({ status: 200, textData: 'User-agent: *\nSitemap: https://site.linkmagico.app.br/sitemap.xml' });
        }
        if (url === '/') {
          return makeMockResponse({ status: 200, textData: '<script type="application/ld+json">{}</script>' });
        }
        if (url === '/api/seo/growth/internal-links') {
          if (typeof ilResponseOrThrow === 'function') return ilResponseOrThrow();
          return ilResponseOrThrow;
        }
        return makeMockResponse({ status: 404, textData: '' });
      };

      const sandbox = createDomSandbox(seoScript, fetchMock);
      await sandbox.ctx.loadSEOHealth();
      await sandbox.ctx.loadIntegrationSummary();
      await sandbox.ctx.loadInventory();
      return sandbox;
    }

    // 4a. internal-links OK sem órfãs indexáveis (100% de 75 = 100%, /BEMVINDO em utilityOrphans)
    const sbNoOrphans = await runHealthScenario(makeMockResponse({
      status: 200,
      jsonData: {
        orphanPages: [],
        utilityOrphans: [{ url: '/BEMVINDO', classification: 'Utilitária / pós-compra', inSitemap: false, reason: 'Página utilitária fora do sitemap' }],
        stats: { totalPages: 80, totalLinks: 1045, orphanCount: 0, utilityOrphanCount: 1 }
      }
    }));
    assert(sbNoOrphans.elements['health-score'].textContent === '100%',
      'SEO Health: sem órfãs indexáveis + todas integrações válidas => 100%');
    assert(sbNoOrphans.elements['health-checks'].innerHTML.includes('Sem páginas órfãs') && sbNoOrphans.elements['health-checks'].innerHTML.includes('(APROVADO)'),
      'SEO Health: internal-links [] exibe APROVADO');
    assert(sbNoOrphans.elements['stat-links'].textContent === '1045', 'SEO Health atualiza total real de links internos');
    sbNoOrphans.ctx.renderInternalLinks({
      orphanPages: [],
      utilityOrphans: [{ url: '/BEMVINDO', classification: 'Utilitária / pós-compra', inSitemap: false, reason: 'Página utilitária fora do sitemap' }],
      suggestions: [],
      stats: { totalPages: 80, totalLinks: 1045, avgLinksPerPage: 13.1, orphanCount: 0, utilityOrphanCount: 1 }
    });
    assert(
      sbNoOrphans.elements['internallinks-content'].innerHTML.includes('/BEMVINDO') &&
      sbNoOrphans.elements['internallinks-content'].innerHTML.includes('Utilitária'),
      'B6: renderInternalLinks mantém /BEMVINDO visível como utilitária sem falso erro de SEO'
    );

    // 4b. internal-links com 1 órfã indexável (65/75 = 87%)
    const sbWithOrphan = await runHealthScenario(makeMockResponse({
      status: 200,
      jsonData: { orphanPages: ['/blog/artigo-orfao'], stats: { totalLinks: 1045 } }
    }));
    assert(sbWithOrphan.elements['health-score'].textContent === '87%',
      'SEO Health: 1 página órfã indexável reprova peso 10 (65/75 = 87%)');
    assert(sbWithOrphan.elements['health-checks'].innerHTML.includes('REPROVADO (1)'),
      'SEO Health: internal-links com órfã indexável exibe REPROVADO (1)');

    // 4c. TODOS cenários de falha em internal-links => INDISPONÍVEL (exclui peso 10 do denominador: 65/65 = 100%, mas SEM conceder pontos da órfã!)
    const failureCases = [
      ['HTTP 401', makeMockResponse({ status: 401, jsonData: { error: true } })],
      ['HTTP 403', makeMockResponse({ status: 403, jsonData: { error: true } })],
      ['HTTP 500', makeMockResponse({ status: 500, jsonData: { error: true } })],
      ['Timeout', () => { const e = new Error('Aborted'); e.name = 'AbortError'; throw e; }],
      ['JSON inválido', makeMockResponse({ status: 200, invalidJson: true })],
      ['orphanPages ausente', makeMockResponse({ status: 200, jsonData: { stats: { totalLinks: 100 } } })],
      ['orphanPages tipo errado (string)', makeMockResponse({ status: 200, jsonData: { orphanPages: 'none' } })],
      ['orphanPages tipo errado (number)', makeMockResponse({ status: 200, jsonData: { orphanPages: 0 } })]
    ];

    for (const [label, mockResp] of failureCases) {
      const sbFail = await runHealthScenario(mockResp);
      const html = sbFail.elements['health-checks'].innerHTML;
      assert(html.includes('Sem páginas órfãs') && html.includes('(INDISPONÍVEL)') && !html.includes('Sem páginas órfãs <span style="font-size:.65rem;opacity:.7">(APROVADO)'),
        `internal-links falha [${label}]: marca INDISPONÍVEL e nunca APROVADO`);
      assert(sbFail.elements['stat-links'].textContent === '—',
        `internal-links falha [${label}]: #stat-links não exibe contagem falsa`);
    }

    // 4d. Verificação matemática explícita do denominador (excluindo unknown: true) + B2 (sem falso 0%)
    const formulaCheck = sbNoOrphans.ctx.computeTechnicalHealthScore([
      { weight: 15, ok: true },
      { weight: 10, ok: false },
      { weight: 5, ok: true },
      { weight: 15, ok: true },
      { weight: 10, ok: true },
      { weight: 15, ok: false, unknown: true }, // Links quebrados
      { weight: 10, ok: false, unknown: true, integrationError: true }, // internal-links indisponível
      { weight: 10, ok: true },
      { weight: 10, ok: false, unknown: true }  // Core Web Vitals
    ]);
    assert(formulaCheck.totalWeight === 65 && formulaCheck.totalScore === 55 && formulaCheck.pct === 85 && formulaCheck.status === 'partial',
      'Fórmula Saúde Técnica exclui critérios unknown:true e marca parcial (55/65 = 85%)');

    const formulaAllUnknownFail = sbNoOrphans.ctx.computeTechnicalHealthScore([
      { weight: 15, ok: false, unknown: true, integrationError: true },
      { weight: 10, ok: false, unknown: true, integrationError: true }
    ]);
    assert(formulaAllUnknownFail.pct === null && formulaAllUnknownFail.status === 'integration_failure',
      'B2: todos critérios com falha retornam pct=null e integration_failure (nunca falso 0%)');

    const formulaAllInsufficient = sbNoOrphans.ctx.computeTechnicalHealthScore([
      { weight: 15, ok: false, unknown: true, integrationError: false },
      { weight: 10, ok: false, unknown: true, integrationError: false }
    ]);
    assert(formulaAllInsufficient.pct === null && formulaAllInsufficient.status === 'insufficient_data',
      'B2: critérios apenas pendentes sem dados retornam pct=null e insufficient_data');

    const formulaRealZero = sbNoOrphans.ctx.computeTechnicalHealthScore([
      { weight: 15, ok: false, unknown: false },
      { weight: 10, ok: false, unknown: false }
    ]);
    assert(formulaRealZero.pct === 0 && formulaRealZero.status === 'zero',
      'B2: reprovação real de todos critérios medidos preserva pontuação real 0%');

    const sbAllBroken = await runHealthScenario(makeMockResponse({ status: 500, jsonData: { error: true } }));
    sbAllBroken.elements['health-score'].textContent = '';
    // Forçar cenário em que até sitemap/robots/schema falham (HTTP 500)
    const fetchAllDown = async () => makeMockResponse({ status: 500, jsonData: { error: true, message: 'Falha total' } });
    const sbAllDown = createDomSandbox(seoScript, fetchAllDown);
    await sbAllDown.ctx.loadSEOHealth();
    assert(
      sbAllDown.elements['health-score'].textContent === '—' &&
      sbAllDown.elements['health-status-note'].textContent.includes('Indisponível'),
      'B2 DOM: falha total em todas as fontes exibe — e estado Indisponível (sem 0% falso)'
    );

    // Cenário real de reprovação total em todos os critérios medidos (404 / not configured / órfã) -> 0% legítimo
    const fetchRealZero = async (url) => {
      if (url === '/api/seo/health') return makeMockResponse({ status: 200, jsonData: { google: { jwt: false, token: false }, bing: { api: false }, indexnow: { status: 'missing_key', hasEnvKey: false, hasVerificationFile: false, verificationContentMatches: false, message: 'Ausente' } } });
      if (url === '/api/seo/growth/internal-links') return makeMockResponse({ status: 200, jsonData: { orphanPages: ['/blog/sem-link'], stats: { totalLinks: 0 } } });
      if (url === '/sitemap.xml' || url === '/robots.txt') return makeMockResponse({ status: 404, textData: '' });
      if (url === '/') return makeMockResponse({ status: 200, textData: '<html><body>Sem schema</body></html>' });
      return makeMockResponse({ status: 200, jsonData: {} });
    };
    const sbRealZero = createDomSandbox(seoScript, fetchRealZero);
    await sbRealZero.ctx.loadSEOHealth();
    assert(
      sbRealZero.elements['health-score'].textContent === '0%' &&
      sbRealZero.elements['health-status-note'].textContent.includes('parcialmente'),
      'B2 DOM: reprovação real de todos critérios medidos preserva pontuação real 0%'
    );

    // 4d-bis. B1: Diagnóstico do Bing e demais integrações (runDiagnostico / evaluateDiagnostics)
    const diagNotConf = sbNoOrphans.ctx.evaluateDiagnostics(
      { google: { jwt: false, token: false, api: false }, bing: { api: false, backlinks: false }, indexnow: { status: 'missing_key', message: 'Chave ausente' }, cache: { entries: 1, valid: 1 } },
      { google: { status: 'not_configured', message: 'Configure Google' }, bing: { status: 'not_configured', message: 'Configure Bing' }, indexnow: { status: 'missing_key', message: 'Chave ausente' } }
    );
    const diagBingCredNC = diagNotConf.find(c => c.name === 'Credenciais Bing');
    const diagBingApiNC = diagNotConf.find(c => c.name === 'API Bing');
    assert(diagBingCredNC && diagBingCredNC.status === 'fail' && diagBingApiNC && diagBingApiNC.status === 'fail',
      'B1: Bing não configurado com health.bing.api=false marca fail (não ok)');

    const diagBingOk = sbNoOrphans.ctx.evaluateDiagnostics(
      { google: { jwt: true, token: true, api: true }, bing: { api: true, backlinks: true }, indexnow: { status: 'configured', message: 'OK' }, cache: { entries: 2, valid: 2 } },
      { google: { status: 'ready', message: 'OK' }, bing: { status: 'ready', message: 'OK' }, indexnow: { status: 'configured', message: 'OK' } }
    );
    assert(diagBingOk.find(c => c.name === 'API Bing').status === 'ok' && diagBingOk.find(c => c.name === 'API Google').status === 'ok',
      'B1: Bing e Google configurados e respondendo marcam ok');

    const diagBingFail = sbNoOrphans.ctx.evaluateDiagnostics(
      { google: { jwt: true, token: false, api: false }, bing: { api: false, backlinks: false }, indexnow: { status: 'configured', message: 'OK' }, cache: { entries: 1, valid: 1 } },
      { google: { status: 'ready', message: 'OK' }, bing: { status: 'ready', message: 'OK' }, indexnow: { status: 'configured', message: 'OK' } }
    );
    assert(diagBingFail.find(c => c.name === 'API Bing').status === 'fail' && diagBingFail.find(c => c.name === 'API Google').status === 'fail',
      'B1: Credencial configurada com falha na API marca erro de integração (fail)');

    const diagDown = sbNoOrphans.ctx.evaluateDiagnostics(
      { error: true, message: 'HTTP 500' },
      { error: true, message: 'HTTP 500' }
    );
    assert(
      diagDown.find(c => c.name === 'API Bing').status === 'warn' &&
      diagDown.find(c => c.name === 'Cache').status === 'warn' &&
      diagDown.find(c => c.name === 'Status Geral').status === 'warn',
      'B1: Falha ao consultar endpoints marca Indisponível (warn), nunca Cache Ativo falso'
    );

    // 4e. Coerência visual IndexNow no seo.html (configured vs missing_verification_file vs erro API)
    assert(
      sbNoOrphans.elements['indexnow-sync-badge'].textContent === 'Configurado' &&
      sbNoOrphans.elements['int-indexnow-status'].innerHTML.includes('Configurado') &&
      sbNoOrphans.elements['indexnow-section-badge'].textContent === 'Configurado' &&
      sbNoOrphans.elements['in-check-match'].innerHTML.includes('check-icon--pass'),
      'IndexNow configured: Card Dashboard, Integrações e #section-indexnow exibem o mesmo estado'
    );
    await sbNoOrphans.ctx.testConnection('indexnow');
    assert(sbNoOrphans.alerts[0].includes('INDEXNOW: Configurado'),
      'testConnection(indexnow) retorna estado consistente quando configurado');

    const sbInMissing = await runHealthScenario(
      makeMockResponse({ status: 200, jsonData: { orphanPages: [], stats: { totalLinks: 100 } } }),
      { status: 'missing_verification_file', hasEnvKey: true, validKeyFormat: true, hasVerificationFile: false, verificationContentMatches: false, message: 'Arquivo ausente' }
    );
    assert(
      sbInMissing.elements['indexnow-sync-badge'].textContent === 'Arquivo ausente' &&
      sbInMissing.elements['int-indexnow-status'].innerHTML.includes('Arquivo ausente') &&
      sbInMissing.elements['indexnow-section-badge'].textContent === 'Arquivo ausente' &&
      sbInMissing.elements['in-check-file'].innerHTML.includes('check-icon--fail') &&
      !sbInMissing.elements['health-checks'].innerHTML.includes('IndexNow configurado <span style="font-size:.65rem;opacity:.7">(APROVADO)'),
      'IndexNow missing_verification_file: sem falso positivo em nenhum card/seção/check'
    );
    await sbInMissing.ctx.testConnection('indexnow');
    assert(sbInMissing.alerts[0].includes('INDEXNOW: Arquivo ausente'),
      'testConnection(indexnow) reporta Arquivo ausente de forma coerente');

    // 4f. Inventário e Clusters dinâmicos no DOM de seo.html (B5)
    assert(
      sbNoOrphans.elements['stat-pages'].textContent === '81' &&
      sbNoOrphans.elements['stat-growth-pages'].textContent === '80' &&
      sbNoOrphans.elements['stat-sitemap'].textContent === '79' &&
      sbNoOrphans.elements['stat-clusters-val'].textContent === '5' &&
      sbNoOrphans.elements['cluster-grid'].innerHTML.includes('Clínicas'),
      'seo.html exibe contagens dinâmicas distintas 81/80/79 e clusters dinâmicos do inventário'
    );
    const tbodyHtml = sbNoOrphans.elements['pages-tbody'].innerHTML;
    assert(expectedSeven.every(u => tbodyHtml.includes(u)),
      'Tabela dinâmica #pages-tbody em seo.html renderiza todas as 7 páginas anteriormente ausentes');
    sbAllDown.ctx.applyInventoryData({ error: true, message: 'Indisponível' });
    assert(
      sbAllDown.elements['stat-clusters-val'].textContent === '—' &&
      sbAllDown.elements['cluster-grid'].innerHTML.includes('indisponível'),
      'B5: falha no inventário oculta contagens de clusters sem exibir 5/25/6 falsos'
    );

    // 4g. B4 Frontend renderTrends sem falsos zeros em falha/indisponibilidade e com zero real
    sbNoOrphans.ctx.renderTrends({
      error: true,
      dataStatus: 'integration_failure',
      message: 'Falha ao consultar Google Search Console',
      periods: {},
      trends: {}
    });
    assert(
      !sbNoOrphans.elements['trends-content'].innerHTML.includes('7d:') &&
      sbNoOrphans.elements['trends-content'].innerHTML.includes('Falha ao consultar'),
      'B4 UI: falha em Trends não renderiza cards com 7d: 0 / 30d: 0 / 90d: 0 falsos'
    );
    sbNoOrphans.ctx.renderTrends({
      error: false,
      dataStatus: 'partial',
      partial: true,
      periods: {
        '7d': { available: true, impressions: 0, clicks: 0, ctr: 0, position: 0 },
        '30d': { available: false, impressions: null, clicks: null, ctr: null, position: null },
        '90d': { available: true, impressions: 12, clicks: 1, ctr: 8.3, position: 19 }
      },
      trends: { impressions: { direction: '—', change: 'Indisponível', status: 'unavailable' } },
      insights: []
    });
    assert(
      sbNoOrphans.elements['trends-content'].innerHTML.includes('7d: <strong style="color:var(--text)">0</strong>') &&
      sbNoOrphans.elements['trends-content'].innerHTML.includes('30d: <strong style="color:var(--text)">—</strong>'),
      'B4 UI: dados parciais preservam zero real em 7d e exibem — no período indisponível'
    );

    // =========================================================================
    // 5. FRONTEND GROWTH.HTML — Label Score On-Page Médio + Simulador
    // =========================================================================
    console.log('\n🚀 5. Frontend growth.html (Score On-Page Médio e Simulador)');

    const growthHtmlRaw = fs.readFileSync(GROWTH_HTML_PATH, 'utf8');
    assert(growthHtmlRaw.includes('Score On-Page Médio') && !growthHtmlRaw.includes('>SEO Health<'),
      'growth.html renomeia SEO Health para Score On-Page Médio');

    const sbGrowth = createDomSandbox(growthScript, async (url) => {
      if (url.endsWith('/growth-score')) return makeMockResponse({ status: 200, jsonData: { score: 62, projection: { projected: 70, missionsNeeded: 3 } } });
      if (url.endsWith('/intelligence')) return makeMockResponse({ status: 200, jsonData: { averageScore: 77, totalPages: 80 } });
      if (url.includes('/simulate')) return makeMockResponse({
        status: 200,
        jsonData: {
          before: { growthScore: 62, seoHealth: 77, ctr: '2%', positionAvg: 40 },
          after: { growthScore: 70, seoHealth: 83, ctr: '3.2%', positionAvg: 31 },
          deltas: { growthScore: '+8', seoHealth: '+6', ctr: '+1.2%', positionAvg: -9 }
        }
      });
      return makeMockResponse({ status: 200, jsonData: { actions: [], total: 0 } });
    });
    await sbGrowth.ctx.loadScores();
    await sbGrowth.ctx.runSim();
    assert(
      sbGrowth.elements['seo-health-val'].textContent === '77/100' &&
      sbGrowth.elements['seo-health-detail'].textContent.includes('80 páginas analisadas'),
      'growth.html exibe Score On-Page Médio em escala 0-100 e contagem real de páginas'
    );
    assert(
      sbGrowth.elements['sim-results'].innerHTML.includes('77/100') &&
      sbGrowth.elements['sim-results'].innerHTML.includes('Score On-Page Médio'),
      'Simulador em growth.html exibe Score On-Page Médio real (77/100)'
    );

    const sbGrowthErr = createDomSandbox(growthScript, async () => makeMockResponse({ status: 500, jsonData: { error: true, message: 'Indisponível' } }));
    await sbGrowthErr.ctx.loadScores();
    await sbGrowthErr.ctx.runSim();
    assert(
      sbGrowthErr.elements['seo-health-val'].textContent === '—' &&
      sbGrowthErr.elements['seo-health-detail'].textContent === 'Indisponível' &&
      sbGrowthErr.elements['growth-score-val'].textContent === '—',
      'growth.html mostra — e Indisponível quando /intelligence ou /growth-score falha (sem 0% falso)'
    );
    assert(sbGrowthErr.elements['sim-results'].innerHTML.includes('Acesso negado') || sbGrowthErr.elements['sim-results'].innerHTML.includes('Indisponível') || sbGrowthErr.elements['sim-results'].innerHTML.includes('HTTP 500'),
      'Simulador em growth.html exibe falha quando /simulate falha');

    // =========================================================================
    // 6. REGRESSÃO B3/B4/B6 — Engine erros vs zero, Trends e Links Utilitários
    // =========================================================================
    console.log('\n🧪 6. Regressão Backend B3, B4 e B6');

    // B6 real + fixtures: /BEMVINDO classificado como utilitária fora de orphanPages
    cache.clearAll();
    const realIL = await internalLinks.analyze();
    assert(
      Array.isArray(realIL.orphanPages) &&
      realIL.orphanPages.length === 0 &&
      Array.isArray(realIL.utilityOrphans) &&
      realIL.utilityOrphans.some(u => u.url === '/BEMVINDO' && u.inSitemap === false) &&
      !realIL.suggestions.some(s => s.target === '/BEMVINDO'),
      'B6: /BEMVINDO fica em utilityOrphans com justificativa e zero falsas órfãs indexáveis'
    );

    const fxLinksDir = path.join(tmpRoot, 'links-fixture-pub');
    fs.mkdirSync(path.join(fxLinksDir, 'blog'), { recursive: true });
    fs.writeFileSync(path.join(fxLinksDir, 'index.html'), '<a href="/sobre">Sobre</a>');
    fs.writeFileSync(path.join(fxLinksDir, 'sobre.html'), '<a href="/">Home</a>');
    fs.writeFileSync(path.join(fxLinksDir, 'BEMVINDO.html'), '<h1>Obrigado</h1>');
    fs.writeFileSync(path.join(fxLinksDir, 'obrigado-vip.html'), '<html><head><meta name="robots" content="noindex, nofollow"></head><body>VIP</body></html>');
    fs.writeFileSync(path.join(fxLinksDir, 'blog', 'esquecido.html'), '<h1>Artigo esquecido</h1>');
    fs.writeFileSync(path.join(fxLinksDir, 'sitemap.xml'), '<urlset><url><loc>https://site.linkmagico.app.br/</loc></url><url><loc>https://site.linkmagico.app.br/sobre</loc></url><url><loc>https://site.linkmagico.app.br/blog/esquecido</loc></url></urlset>');
    const fxLinksRes = await internalLinks.analyze({ publicDir: fxLinksDir });
    assert(
      fxLinksRes.orphanPages.length === 1 &&
      fxLinksRes.orphanPages[0] === '/blog/esquecido' &&
      fxLinksRes.utilityOrphans.some(u => u.url === '/BEMVINDO') &&
      fxLinksRes.utilityOrphans.some(u => u.url === '/obrigado-vip'),
      'B6 fixture: artigo indexável sem links continua órfão; utilitária e noindex vão para utilityOrphans'
    );

    // B3: engine.js propaga falha de recommend.analyzeAll sem converter em 0, mas preserva 0 real
    const origAnalyzeAll = recommend.analyzeAll;
    const origGetSummary = googleProvider.getSummary;
    try {
      cache.clearAll();
      recommend.analyzeAll = async () => ({ pages: [], total: 0, averageScore: 0, error: true, message: 'Falha simulada recommend' });
      const errIntelGos = await gosEngine.getIntelligence();
      const errIntelGrowth = await growthEngine.generateIntelligence();
      assert(
        errIntelGos.error === true && errIntelGos.averageScore === null &&
        errIntelGrowth.error === true && errIntelGrowth.averageScore === null,
        'B3: erro em recommend.analyzeAll retorna error=true em GOS e Growth (sem averageScore=0 falso)'
      );

      cache.clearAll();
      recommend.analyzeAll = async () => ({ pages: [{ page: '/', scores: { overall: 0, content: 0 } }], total: 1, averageScore: 0 });
      const zeroIntelGos = await gosEngine.getIntelligence();
      assert(
        !zeroIntelGos.error && zeroIntelGos.averageScore === 0 && zeroIntelGos.totalPages === 1,
        'B3: averageScore=0 legítimo sem error é preservado integralmente em getIntelligence()'
      );

      // B4: trends.js diferencia integração falha, parcial, não configurada e zero real
      cache.clearAll();
      googleProvider.getSummary = async (p) => ({ impressions: 0, clicks: 0, ctr: 0, position: 0, period: p, error: true, message: 'Google API HTTP 503' });
      const trFail = await trends.analyze();
      assert(
        trFail.error === true &&
        trFail.dataStatus === 'integration_failure' &&
        trFail.periods['7d'].available === false &&
        trFail.periods['7d'].impressions === null &&
        trFail.trends.impressions.status === 'unavailable',
        'B4: falha na API do Google marca integration_failure sem métricas zeradas nem cache'
      );

      cache.clearAll();
      googleProvider.getSummary = async (p) => (
        p === '30d'
          ? { impressions: 0, clicks: 0, ctr: 0, position: 0, period: p, error: true, message: 'Timeout 30d' }
          : { impressions: 0, clicks: 0, ctr: 0, position: 0, period: p }
      );
      const trPartial = await trends.analyze();
      assert(
        trPartial.dataStatus === 'partial' &&
        trPartial.partial === true &&
        trPartial.periods['7d'].available === true &&
        trPartial.periods['7d'].impressions === 0 &&
        trPartial.periods['30d'].available === false &&
        trPartial.trends.impressions.status === 'unavailable',
        'B4: falha parcial diferencia período disponível (0 real) de indisponível (null)'
      );

      cache.clearAll();
      googleProvider.getSummary = async (p) => ({ impressions: 0, clicks: 0, ctr: 0, position: 0, period: p });
      const trZero = await trends.analyze();
      assert(
        trZero.error === false &&
        trZero.dataStatus === 'ok' &&
        trZero.periods['7d'].impressions === 0 &&
        trZero.trends.impressions.status === 'stable' &&
        trZero.trends.impressions.change === '0%',
        'B4: zeros legítimos do Google preservam dataStatus=ok e tendência stable 0%'
      );
    } finally {
      recommend.analyzeAll = origAnalyzeAll;
      googleProvider.getSummary = origGetSummary;
      cache.clearAll();
    }

  } finally {
    // Remover diretório temporário de fixtures
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }

  console.log('\n' + '═'.repeat(50));
  console.log(`\n📊 Resultado: ${passed} passed, ${failed} failed\n`);
  if (failures.length > 0) {
    console.log('❌ Falhas:');
    failures.forEach(f => console.log(`   - ${f}`));
  }
  process.exit(failed > 0 ? 1 : 0);
}

runTests().catch(e => {
  console.error('\n💥 Erro fatal:', e);
  process.exit(1);
});
