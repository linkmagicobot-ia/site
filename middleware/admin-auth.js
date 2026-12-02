/**
 * middleware/admin-auth.js — Autenticação administrativa para o site institucional
 *
 * Protege dashboards e APIs GOS/SEO contra acesso não autorizado.
 *
 * Mecanismo:
 * - Variável de ambiente SITE_ADMIN_KEY define a chave de acesso.
 * - O acesso inicial via browser (?key=...) ou header 'x-admin-key' emite um
 *   cookie de sessão assinado com HMAC-SHA256 (HttpOnly, SameSite=Lax, Secure em HTTPS).
 * - Preserva compatibilidade total com clientes/APIs que enviam 'x-admin-key' ou '?key='.
 * - Se SITE_ADMIN_KEY não estiver definida, todas as rotas protegidas
 *   retornam 503 (serviço não configurado), impedindo acesso aberto.
 * - Comparação timing-safe para prevenir timing attacks.
 *
 * REGRAS:
 * - Nunca registra o valor da chave ou tokens nos logs.
 * - Nunca expõe a chave nas respostas de erro ou no cookie.
 * - Não depende de nenhuma infraestrutura do SaaS.
 */

'use strict';

const crypto = require('crypto');

const SESSION_COOKIE_NAME = 'lm_admin_session';
const SESSION_TTL_SEC = 8 * 60 * 60; // 8 horas
const SESSION_TTL_MS = SESSION_TTL_SEC * 1000;
const SESSION_HMAC_CONTEXT = 'linkmagico-gos-admin-session-v1';

/**
 * Deriva chave de assinatura HMAC a partir de SITE_ADMIN_KEY.
 * Se SITE_ADMIN_KEY for rotacionada, todas as sessões anteriores invalidam imediatamente.
 */
function deriveSessionKey(adminKey) {
  return crypto.createHmac('sha256', adminKey).update(SESSION_HMAC_CONTEXT).digest();
}

/**
 * Cria token de sessão assinado HMAC-SHA256 (nunca contém a chave bruta).
 */
function createSessionToken(adminKey, nowMs = Date.now(), ttlSec = SESSION_TTL_SEC) {
  if (typeof adminKey !== 'string' || adminKey.length === 0) {
    throw new Error('SITE_ADMIN_KEY inválida para criar sessão');
  }
  const iat = Math.floor(nowMs / 1000);
  const exp = iat + ttlSec;
  const payload = {
    v: 1,
    iat,
    exp,
    jti: crypto.randomBytes(8).toString('hex')
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sigB64 = crypto
    .createHmac('sha256', deriveSessionKey(adminKey))
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sigB64}`;
}

/**
 * Verifica assinatura HMAC e expiração do token de sessão.
 * @returns {object|null} payload decodificado se válido, ou null
 */
function verifySessionToken(token, adminKey, nowMs = Date.now()) {
  if (typeof token !== 'string' || typeof adminKey !== 'string' || adminKey.length === 0) {
    return null;
  }

  const parts = token.split('.');
  if (parts.length !== 2) return null;

  const [payloadB64, sigB64] = parts;
  if (!/^[A-Za-z0-9_-]+$/.test(payloadB64) || !/^[A-Za-z0-9_-]+$/.test(sigB64)) {
    return null;
  }

  const expectedSigB64 = crypto
    .createHmac('sha256', deriveSessionKey(adminKey))
    .update(payloadB64)
    .digest('base64url');

  if (!safeCompare(sigB64, expectedSigB64)) {
    return null;
  }

  let payload;
  try {
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    return null;
  }

  if (
    !payload ||
    payload.v !== 1 ||
    !Number.isInteger(payload.iat) ||
    !Number.isInteger(payload.exp) ||
    payload.exp <= payload.iat
  ) {
    return null;
  }

  const nowSec = Math.floor(nowMs / 1000);
  if (nowSec < payload.iat - 5 || nowSec >= payload.exp) {
    return null;
  }

  return payload;
}

/**
 * Parser seguro e sem dependências do header Cookie.
 */
function parseCookies(cookieHeader) {
  const cookies = Object.create(null);
  if (typeof cookieHeader !== 'string' || cookieHeader.length === 0) {
    return cookies;
  }

  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const eqIdx = pair.indexOf('=');
    if (eqIdx <= 0) continue;

    const name = pair.slice(0, eqIdx).trim();
    if (!name || name === '__proto__' || name === 'constructor' || name === 'prototype') {
      continue;
    }

    const rawVal = pair.slice(eqIdx + 1).trim();
    try {
      cookies[name] = decodeURIComponent(rawVal);
    } catch {
      cookies[name] = rawVal;
    }
  }
  return cookies;
}

function getStringParam(val) {
  return typeof val === 'string' ? val : '';
}

function isHttpsRequest(req) {
  if (req && req.secure) return true;
  const xfProto = req && req.headers && req.headers['x-forwarded-proto'];
  if (typeof xfProto === 'string') {
    const firstProto = xfProto.split(',')[0].trim().toLowerCase();
    if (firstProto === 'https') return true;
  }
  return false;
}

function getSessionCookieOptions(req) {
  return {
    httpOnly: true,
    secure: isHttpsRequest(req),
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_TTL_MS
  };
}

function formatFallbackCookie(value, maxAgeSec, opts) {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(value)}`,
    `Max-Age=${maxAgeSec}`,
    `Path=${opts.path}`,
    'HttpOnly',
    'SameSite=Lax'
  ];
  if (opts.secure) parts.push('Secure');
  return parts.join('; ');
}

function setSessionCookie(res, req, token) {
  const opts = getSessionCookieOptions(req);
  if (typeof res.cookie === 'function') {
    res.cookie(SESSION_COOKIE_NAME, token, opts);
    return;
  }
  res.setHeader('Set-Cookie', formatFallbackCookie(token, SESSION_TTL_SEC, opts));
}

function clearSessionCookie(res, req) {
  const opts = getSessionCookieOptions(req);
  if (typeof res.clearCookie === 'function') {
    res.clearCookie(SESSION_COOKIE_NAME, {
      httpOnly: opts.httpOnly,
      secure: opts.secure,
      sameSite: opts.sameSite,
      path: opts.path
    });
    return;
  }
  res.setHeader('Set-Cookie', formatFallbackCookie('', 0, opts));
}

function setNoStoreHeaders(res) {
  res.setHeader('Cache-Control', 'private, no-store');
}

/**
 * Rate limiter simples em memória — proteção contra brute force
 */
const rateLimiter = {
  _attempts: new Map(),
  _maxAttempts: 10,       // máximo de tentativas
  _windowMs: 15 * 60 * 1000, // 15 minutos

  check(ip) {
    const now = Date.now();
    const entry = this._attempts.get(ip);

    if (!entry) return true;
    if (now - entry.firstAttempt > this._windowMs) {
      this._attempts.delete(ip);
      return true;
    }
    return entry.count < this._maxAttempts;
  },

  record(ip) {
    const now = Date.now();
    const entry = this._attempts.get(ip);

    if (!entry || (now - entry.firstAttempt > this._windowMs)) {
      this._attempts.set(ip, { count: 1, firstAttempt: now });
    } else {
      entry.count++;
    }

    // Limpeza periódica (máx 1000 entries)
    if (this._attempts.size > 1000) {
      for (const [key, val] of this._attempts) {
        if (now - val.firstAttempt > this._windowMs) {
          this._attempts.delete(key);
        }
      }
    }
  }
};

/**
 * Middleware de autenticação para páginas admin (HTML).
 * Aceita chave via query param 'key' ou header 'x-admin-key' (emitindo cookie de sessão HMAC)
 * ou cookie de sessão assinado válido ('lm_admin_session').
 * Retorna 403 (HTML) se não autorizado.
 */
function requireAdminPage(req, res, next) {
  const adminKey = process.env.SITE_ADMIN_KEY;
  setNoStoreHeaders(res);

  if (!adminKey) {
    return res.status(503).send(`
      <!DOCTYPE html>
      <html lang="pt-BR"><head><meta charset="UTF-8"><title>Admin — Não configurado</title></head>
      <body style="font-family:sans-serif;padding:40px;text-align:center">
        <h1>⚙️ Dashboard não configurado</h1>
        <p>Defina <code>SITE_ADMIN_KEY</code> nas variáveis de ambiente do Render para habilitar o acesso administrativo.</p>
      </body></html>
    `);
  }

  const ip = req.ip || req.connection?.remoteAddress || 'unknown';
  if (!rateLimiter.check(ip)) {
    return res.status(429).send(`
      <!DOCTYPE html>
      <html lang="pt-BR"><head><meta charset="UTF-8"><title>Admin — Bloqueado</title></head>
      <body style="font-family:sans-serif;padding:40px;text-align:center">
        <h1>🛑 Muitas tentativas</h1>
        <p>Aguarde 15 minutos antes de tentar novamente.</p>
      </body></html>
    `);
  }

  const providedKey = getStringParam(req.query && req.query.key) || getStringParam(req.headers && req.headers['x-admin-key']);
  const cookies = parseCookies(req.headers && req.headers.cookie);
  const sessionToken = cookies[SESSION_COOKIE_NAME] || '';

  if (providedKey) {
    if (safeCompare(providedKey, adminKey)) {
      setSessionCookie(res, req, createSessionToken(adminKey));
      req.adminAuthenticated = true;
      req.adminAuthMethod = 'key';
      return next();
    }
    if (sessionToken) {
      clearSessionCookie(res, req);
    }
  } else if (sessionToken) {
    const payload = verifySessionToken(sessionToken, adminKey);
    if (payload) {
      const remainingSec = payload.exp - Math.floor(Date.now() / 1000);
      if (remainingSec < SESSION_TTL_SEC / 2) {
        setSessionCookie(res, req, createSessionToken(adminKey));
      }
      req.adminAuthenticated = true;
      req.adminAuthMethod = 'session';
      return next();
    }
    clearSessionCookie(res, req);
  }

  rateLimiter.record(ip);
  console.warn(`[ADMIN-AUTH] Acesso negado a ${req.path} de ${ip}`);
  return res.status(403).send(`
    <!DOCTYPE html>
    <html lang="pt-BR"><head><meta charset="UTF-8"><title>Admin — Acesso Negado</title></head>
    <body style="font-family:sans-serif;padding:40px;text-align:center">
      <h1>🔒 Acesso negado</h1>
      <p>Chave administrativa inválida ou sessão expirada.</p>
      <p><small>Acesse com <code>?key=SUA_CHAVE</code> na URL para iniciar uma nova sessão.</small></p>
    </body></html>
  `);
}

/**
 * Middleware de autenticação para APIs admin (JSON).
 * Aceita chave via header 'x-admin-key' / query param 'key' ou cookie de sessão HMAC válido.
 * Retorna JSON 401 se não autorizado.
 */
function requireAdminAPI(req, res, next) {
  const adminKey = process.env.SITE_ADMIN_KEY;
  setNoStoreHeaders(res);

  if (!adminKey) {
    return res.status(503).json({
      error: true,
      message: 'Admin API não configurada. Defina SITE_ADMIN_KEY no Render.'
    });
  }

  const ip = req.ip || req.connection?.remoteAddress || 'unknown';
  if (!rateLimiter.check(ip)) {
    return res.status(429).json({
      error: true,
      message: 'Muitas tentativas. Aguarde 15 minutos.'
    });
  }

  const providedKey = getStringParam(req.headers && req.headers['x-admin-key']) || getStringParam(req.query && req.query.key);
  if (providedKey) {
    if (safeCompare(providedKey, adminKey)) {
      req.adminAuthenticated = true;
      req.adminAuthMethod = 'key';
      return next();
    }
    rateLimiter.record(ip);
    return res.status(401).json({
      error: true,
      message: 'Chave administrativa inválida ou ausente.'
    });
  }

  const cookies = parseCookies(req.headers && req.headers.cookie);
  const sessionToken = cookies[SESSION_COOKIE_NAME] || '';
  if (sessionToken && verifySessionToken(sessionToken, adminKey)) {
    req.adminAuthenticated = true;
    req.adminAuthMethod = 'session';
    return next();
  }

  rateLimiter.record(ip);
  return res.status(401).json({
    error: true,
    message: 'Chave administrativa inválida ou ausente.'
  });
}

/**
 * Comparação timing-safe entre duas strings.
 * Previne timing attacks mesmo com comprimentos diferentes.
 */
function safeCompare(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  if (a.length === 0 || b.length === 0) return false;

  // Normalizar comprimento para prevenir length-based timing leak
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');

  if (bufA.length !== bufB.length) {
    // Comparar com hash para manter timing constante
    const hashA = crypto.createHash('sha256').update(bufA).digest();
    const hashB = crypto.createHash('sha256').update(bufB).digest();
    crypto.timingSafeEqual(hashA, hashB);
    return false;
  }

  return crypto.timingSafeEqual(bufA, bufB);
}

module.exports = {
  requireAdminPage,
  requireAdminAPI,
  createSessionToken,
  verifySessionToken,
  parseCookies,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SEC
};
