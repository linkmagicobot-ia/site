/**
 * middleware/admin-auth.js — Autenticação administrativa para o site institucional
 *
 * Protege dashboards e APIs GOS/SEO contra acesso não autorizado.
 *
 * Mecanismo:
 * - Variável de ambiente SITE_ADMIN_KEY define a chave de acesso.
 * - O dashboard envia a chave via header 'x-admin-key' (APIs) ou
 *   query param 'key' (páginas HTML, para permitir acesso via browser).
 * - Se SITE_ADMIN_KEY não estiver definida, todas as rotas protegidas
 *   retornam 503 (serviço não configurado), impedindo acesso aberto.
 * - Comparação timing-safe para prevenir timing attacks.
 *
 * REGRAS:
 * - Nunca registra o valor da chave nos logs.
 * - Nunca expõe a chave nas respostas de erro.
 * - Não depende de nenhuma infraestrutura do SaaS.
 */

'use strict';

const crypto = require('crypto');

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
 * Aceita chave via query param 'key' ou header 'x-admin-key'.
 * Retorna 403 (HTML) se não autorizado.
 */
function requireAdminPage(req, res, next) {
  const adminKey = process.env.SITE_ADMIN_KEY;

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

  const providedKey = req.query.key || req.headers['x-admin-key'] || '';

  if (!providedKey || !safeCompare(providedKey, adminKey)) {
    rateLimiter.record(ip);
    console.warn(`[ADMIN-AUTH] Acesso negado a ${req.path} de ${ip}`);
    return res.status(403).send(`
      <!DOCTYPE html>
      <html lang="pt-BR"><head><meta charset="UTF-8"><title>Admin — Acesso Negado</title></head>
      <body style="font-family:sans-serif;padding:40px;text-align:center">
        <h1>🔒 Acesso negado</h1>
        <p>Chave administrativa inválida ou ausente.</p>
        <p><small>Acesse com <code>?key=SUA_CHAVE</code> na URL.</small></p>
      </body></html>
    `);
  }

  // Autenticado — armazenar flag para APIs subsequentes usarem
  req.adminAuthenticated = true;
  next();
}

/**
 * Middleware de autenticação para APIs admin (JSON).
 * Aceita chave via header 'x-admin-key' ou query param 'key'.
 * Retorna JSON se não autorizado.
 */
function requireAdminAPI(req, res, next) {
  const adminKey = process.env.SITE_ADMIN_KEY;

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

  const providedKey = req.headers['x-admin-key'] || req.query.key || '';

  if (!providedKey || !safeCompare(providedKey, adminKey)) {
    rateLimiter.record(ip);
    return res.status(401).json({
      error: true,
      message: 'Chave administrativa inválida ou ausente.'
    });
  }

  req.adminAuthenticated = true;
  next();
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

module.exports = { requireAdminPage, requireAdminAPI };
