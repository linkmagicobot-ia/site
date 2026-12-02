/**
 * middleware/admin-auth.test.js — Testes P1-A (Sessão administrativa HMAC + HTTP 403)
 *
 * Executar: node middleware/admin-auth.test.js
 */

'use strict';

const fs = require('fs');
const http = require('http');
const path = require('path');

const auth = require('./admin-auth');
const app = require('../server');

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

function request(server, reqPath, options = {}) {
  const addr = server.address();
  const method = options.method || 'GET';
  const headers = { ...(options.headers || {}) };
  const body = options.body || null;
  if (body && !headers['Content-Length']) {
    headers['Content-Length'] = Buffer.byteLength(body);
  }

  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: '127.0.0.1',
      port: addr.port,
      path: reqPath,
      method,
      headers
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
    if (body) req.write(body);
    req.end();
  });
}

function extractCookiePair(setCookieHeaders) {
  if (!Array.isArray(setCookieHeaders)) return '';
  for (const h of setCookieHeaders) {
    if (h.startsWith(auth.SESSION_COOKIE_NAME + '=')) {
      return h.split(';')[0];
    }
  }
  return '';
}

async function runTests() {
  console.log('\n📋 P1-A — Autenticação GOS e Sessão HMAC\n');

  const TEST_KEY = 'test-admin-secret-key-xyz-987654';
  const ALT_KEY = 'rotated-admin-secret-key-abc-123';

  // ===== 1. TOKEN HMAC E PARSE DE COOKIE =====
  console.log('🔐 Tokens HMAC e Cookie Parser');
  const now = 1700000000000;
  const token = auth.createSessionToken(TEST_KEY, now, 3600);
  const parts = token.split('.');
  assert(parts.length === 2, 'token possui formato payload.assinatura');
  assert(!token.includes(TEST_KEY), 'token bruto não contém SITE_ADMIN_KEY');
  const decodedPayload = Buffer.from(parts[0], 'base64url').toString('utf8');
  assert(!decodedPayload.includes(TEST_KEY), 'payload decodificado não contém SITE_ADMIN_KEY');
  assert(auth.verifySessionToken(token, TEST_KEY, now + 1000) !== null, 'verifySessionToken aceita token válido');
  assert(auth.verifySessionToken(token, TEST_KEY, now + 3600 * 1000) === null, 'verifySessionToken rejeita token expirado');
  assert(auth.verifySessionToken(token, ALT_KEY, now + 1000) === null, 'rotação de SITE_ADMIN_KEY invalida sessão anterior');

  const tamperedPayload = Buffer.from(JSON.stringify({ v: 1, iat: Math.floor(now / 1000), exp: Math.floor(now / 1000) + 99999 }), 'utf8').toString('base64url');
  assert(auth.verifySessionToken(`${tamperedPayload}.${parts[1]}`, TEST_KEY, now + 1000) === null, 'payload adulterado é rejeitado');
  const badSig = parts[1].slice(0, -1) + (parts[1].endsWith('A') ? 'B' : 'A');
  assert(auth.verifySessionToken(`${parts[0]}.${badSig}`, TEST_KEY, now + 1000) === null, 'assinatura adulterada é rejeitada');
  assert(auth.verifySessionToken('malformed.token.extra', TEST_KEY, now + 1000) === null, 'token com mais de 2 partes é rejeitado');

  const parsed = auth.parseCookies(`foo=bar; ${auth.SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; malformed=%E0%A4%A; __proto__=polluted`);
  assert(parsed[auth.SESSION_COOKIE_NAME] === token, 'parseCookies extrai cookie de sessão');
  assert(parsed.foo === 'bar', 'parseCookies extrai múltiplos cookies');
  assert(parsed.malformed === '%E0%A4%A', 'parseCookies não quebra em encoding inválido');
  assert(!Object.prototype.hasOwnProperty.call(parsed, '__proto__'), 'parseCookies bloqueia prototype pollution');

  // ===== 2. SERVIDOR HTTP E FLUXO COMPLETO =====
  console.log('\n🌐 Fluxo HTTP E2E (Login, F5, Navegação, APIs, Segurança)');
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));

  const prevAdminKey = process.env.SITE_ADMIN_KEY;
  const origWarn = console.warn;
  const warnLogs = [];
  console.warn = (...args) => warnLogs.push(args.join(' '));

  try {
    // 2a. Sem SITE_ADMIN_KEY configurada -> 503
    delete process.env.SITE_ADMIN_KEY;
    const unconfiguredPage = await request(server, '/admin/seo', { headers: { 'X-Forwarded-For': '198.51.100.1' } });
    assert(unconfiguredPage.status === 503, 'sem SITE_ADMIN_KEY retorna 503 na página admin');
    const unconfiguredApi = await request(server, '/api/seo/status', { headers: { 'X-Forwarded-For': '198.51.100.1' } });
    assert(unconfiguredApi.status === 503, 'sem SITE_ADMIN_KEY retorna 503 na API admin');

    // Definir chave para demais cenários
    process.env.SITE_ADMIN_KEY = TEST_KEY;

    // 2b. Acesso sem credencial -> 403 HTML / 401 JSON + no-store
    const noAuthSeo = await request(server, '/admin/seo', { headers: { 'X-Forwarded-For': '198.51.100.2' } });
    assert(noAuthSeo.status === 403, 'GET /admin/seo sem chave retorna 403');
    assert((noAuthSeo.headers['cache-control'] || '').includes('no-store'), '403 admin retorna Cache-Control no-store');

    const noAuthGrowthHtml = await request(server, '/admin/growth.html', { headers: { 'X-Forwarded-For': '198.51.100.3' } });
    assert(noAuthGrowthHtml.status === 403, 'GET /admin/growth.html sem chave retorna 403');

    const noAuthApi = await request(server, '/api/seo/status', { headers: { 'X-Forwarded-For': '198.51.100.4' } });
    assert(noAuthApi.status === 401, 'GET /api/seo/status sem chave retorna 401');

    // 2c. Acesso inicial via ?key= sobre HTTP local -> 200 + Set-Cookie HttpOnly SameSite=Lax (sem Secure em HTTP puro)
    const initialHttp = await request(server, `/admin/seo?key=${encodeURIComponent(TEST_KEY)}`, {
      headers: { 'X-Forwarded-For': '198.51.100.10' }
    });
    assert(initialHttp.status === 200, 'GET /admin/seo?key=... válido retorna 200');
    const httpSetCookies = initialHttp.headers['set-cookie'] || [];
    const httpSessionCookie = httpSetCookies.find(c => c.startsWith(auth.SESSION_COOKIE_NAME + '='));
    assert(Boolean(httpSessionCookie), 'login inicial via ?key= emite cookie de sessão');
    assert(/;\s*HttpOnly/i.test(httpSessionCookie), 'cookie possui HttpOnly');
    assert(/;\s*SameSite=Lax/i.test(httpSessionCookie), 'cookie possui SameSite=Lax');
    assert(/;\s*Path=\//i.test(httpSessionCookie), 'cookie possui Path=/');
    assert(!/;\s*Secure/i.test(httpSessionCookie), 'em HTTP local sem proxy HTTPS, cookie omite Secure para viabilizar dev');
    assert((initialHttp.headers['cache-control'] || '').includes('no-store'), '/admin/seo autenticado retorna Cache-Control private, no-store');

    const cookieHeader = extractCookiePair(httpSetCookies);
    assert(cookieHeader.length > 0 && !cookieHeader.includes(TEST_KEY), 'valor do cookie não vaza SITE_ADMIN_KEY');

    // 2d. Acesso inicial via HTTPS proxy (X-Forwarded-Proto: https + trust proxy) -> inclui Secure
    const initialHttps = await request(server, `/admin/seo?key=${encodeURIComponent(TEST_KEY)}`, {
      headers: { 'X-Forwarded-For': '198.51.100.11', 'X-Forwarded-Proto': 'https' }
    });
    assert(initialHttps.status === 200, 'login via proxy HTTPS retorna 200');
    const httpsSessionCookie = (initialHttps.headers['set-cookie'] || []).find(c => c.startsWith(auth.SESSION_COOKIE_NAME + '='));
    assert(/;\s*HttpOnly/i.test(httpsSessionCookie) && /;\s*Secure/i.test(httpsSessionCookie) && /;\s*SameSite=Lax/i.test(httpsSessionCookie),
      'em HTTPS (Render X-Forwarded-Proto: https), cookie inclui HttpOnly, Secure e SameSite=Lax');

    // 2e. Simulação de F5 após replaceState remover ?key=
    const refreshSeo = await request(server, '/admin/seo', {
      headers: { Cookie: cookieHeader, 'X-Forwarded-For': '198.51.100.10' }
    });
    assert(refreshSeo.status === 200 && refreshSeo.body.includes('Dashboard'), 'F5 em /admin/seo com cookie (sem ?key=) retorna 200');

    const refreshSeoHtml = await request(server, '/admin/seo.html', {
      headers: { Cookie: cookieHeader, 'X-Forwarded-For': '198.51.100.10' }
    });
    assert(refreshSeoHtml.status === 200 && (refreshSeoHtml.headers['cache-control'] || '').includes('no-store'),
      'GET /admin/seo.html com cookie retorna 200 com Cache-Control no-store');

    // 2f. Navegação entre painéis /admin/seo <-> /admin/growth
    const navGrowth = await request(server, '/admin/growth', {
      headers: { Cookie: cookieHeader, 'X-Forwarded-For': '198.51.100.10' }
    });
    assert(navGrowth.status === 200 && navGrowth.body.includes('Growth'), 'navegação para /admin/growth com cookie retorna 200');

    const refreshGrowth = await request(server, '/admin/growth.html', {
      headers: { Cookie: cookieHeader, 'X-Forwarded-For': '198.51.100.10' }
    });
    assert(refreshGrowth.status === 200, 'F5 / acesso direto em /admin/growth.html com cookie retorna 200');

    // 2g. APIs SEO e GOS autenticadas apenas por cookie (sem x-admin-key)
    const apiSeoStatusCookie = await request(server, '/api/seo/status', {
      headers: { Cookie: cookieHeader, 'X-Forwarded-For': '198.51.100.10' }
    });
    assert(apiSeoStatusCookie.status === 200 && JSON.parse(apiSeoStatusCookie.body).version === 'v1',
      'GET /api/seo/status funciona apenas com cookie após refresh');

    const apiGosIntelCookie = await request(server, '/api/seo/gos/intelligence', {
      headers: { Cookie: cookieHeader, 'X-Forwarded-For': '198.51.100.10' }
    });
    assert(apiGosIntelCookie.status === 200 && typeof JSON.parse(apiGosIntelCookie.body).averageScore === 'number',
      'GET /api/seo/gos/intelligence funciona apenas com cookie após refresh');

    const apiGosPostCookie = await request(server, '/api/seo/gos/missions/test_1/status', {
      method: 'POST',
      headers: {
        Cookie: cookieHeader,
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.10'
      },
      body: JSON.stringify({ status: 'STATUS_INVALIDO_TESTE' })
    });
    assert(apiGosPostCookie.status === 400,
      'POST /api/seo/gos/missions/:id/status passa auth por cookie (chega à validação 400 sem alterar dados)');

    // 2h. Compatibilidade com header x-admin-key sem cookie
    const apiHeaderOnly = await request(server, '/api/seo/status', {
      headers: { 'x-admin-key': TEST_KEY, 'X-Forwarded-For': '198.51.100.20' }
    });
    assert(apiHeaderOnly.status === 200 && !(apiHeaderOnly.headers['set-cookie'] || []).length,
      'cliente existente via header x-admin-key continua funcionando com 200 (sem exigir cookie)');

    // Chave errada explícita deve falhar mesmo se houver cookie válido
    const wrongHeaderWithCookie = await request(server, '/api/seo/status', {
      headers: { 'x-admin-key': 'wrong-key', Cookie: cookieHeader, 'X-Forwarded-For': '198.51.100.21' }
    });
    assert(wrongHeaderWithCookie.status === 401, 'header x-admin-key inválido falha com 401 mesmo com cookie presente');

    // 2i. Cookie adulterado falha e limpa cookie no browser
    const tamperedCookieReq = await request(server, '/admin/seo', {
      headers: { Cookie: `${auth.SESSION_COOKIE_NAME}=${parts[0]}.assinaturaInvalida`, 'X-Forwarded-For': '198.51.100.22' }
    });
    assert(tamperedCookieReq.status === 403, 'cookie adulterado retorna 403 em página admin');
    const clearedSetCookie = (tamperedCookieReq.headers['set-cookie'] || []).join(';');
    assert(clearedSetCookie.includes(`${auth.SESSION_COOKIE_NAME}=`) && (/Max-Age=0/i.test(clearedSetCookie) || /Expires=Thu, 01 Jan 1970/i.test(clearedSetCookie)),
      'cookie inválido é limpo na resposta 403');

    // 2j. Rate limiting por IP real via X-Forwarded-For
    const bruteIp = '198.51.100.99';
    for (let i = 0; i < 10; i++) {
      await request(server, '/api/seo/status', { headers: { 'x-admin-key': 'bad', 'X-Forwarded-For': bruteIp } });
    }
    const rateLimited = await request(server, '/api/seo/status', { headers: { 'x-admin-key': TEST_KEY, 'X-Forwarded-For': bruteIp } });
    assert(rateLimited.status === 429, 'após 10 falhas do mesmo IP retorna 429');
    const otherIp = await request(server, '/api/seo/status', { headers: { 'x-admin-key': TEST_KEY, 'X-Forwarded-For': '198.51.100.100' } });
    assert(otherIp.status === 200, 'trust proxy isola rate limit por IP sem bloquear outros IPs');

    // 2k. Rotas públicas preservadas intactas
    const pubHome = await request(server, '/', { headers: { 'X-Forwarded-For': '198.51.100.30' } });
    const pubHealth = await request(server, '/health', { headers: { 'X-Forwarded-For': '198.51.100.30' } });
    assert(pubHome.status === 200 && (pubHome.headers['cache-control'] || '').includes('max-age='),
      'site público (/) preservado com 200 e cache estático');
    assert(pubHealth.status === 200 && JSON.parse(pubHealth.body).status === 'ok', 'GET /health preservado');

    // 2l. Verificação de segurança: nenhum log ou resposta expôs a chave
    const allTexts = [
      noAuthSeo.body,
      noAuthApi.body,
      tamperedCookieReq.body,
      ...warnLogs
    ].join('\n');
    assert(!allTexts.includes(TEST_KEY), 'logs e respostas de erro não expõem SITE_ADMIN_KEY');

    // 2m. Verificação dos frontends seo.html e growth.html
    const seoHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'admin', 'seo.html'), 'utf8');
    const growthHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'admin', 'growth.html'), 'utf8');
    assert(seoHtml.includes('href="/admin/growth"'), 'seo.html aponta para /admin/growth');
    assert(seoHtml.includes("credentials: 'same-origin'"), 'seoFetch envia credentials: same-origin');
    assert(growthHtml.includes('href="/admin/seo"'), 'growth.html aponta para /admin/seo');
    assert(growthHtml.includes("credentials:'same-origin'") && growthHtml.includes("credentials: 'same-origin'"),
      'gf e completeMission em growth.html enviam credentials same-origin');
  } finally {
    console.warn = origWarn;
    if (prevAdminKey === undefined) delete process.env.SITE_ADMIN_KEY;
    else process.env.SITE_ADMIN_KEY = prevAdminKey;
    await new Promise(resolve => server.close(resolve));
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
