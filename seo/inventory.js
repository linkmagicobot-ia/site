/**
 * seo/inventory.js — Fonte única e dinâmica de inventário de páginas SEO
 *
 * Calcula exclusivamente a partir do filesystem público e do sitemap.xml:
 * - totalHtmlFiles: páginas HTML públicas em public/ (exclui admin/ e arquivos não-.html)
 * - growthAnalyzedPages: páginas elegíveis à análise Growth (exclui admin/ e 404.html)
 * - sitemapUrls: URLs únicas listadas em sitemap.xml
 * - excludedFromGrowth / excludedFromSitemap: exclusões explícitas e motivos
 * - pages: inventário estruturado sem expor caminhos absolutos do servidor
 */

'use strict';

const fs = require('fs');
const path = require('path');
const audit = require('./audit');

const DEFAULT_PUBLIC_DIR = path.join(__dirname, '..', 'public');
const UTILITY_PAGE_CLASSIFICATIONS = Object.freeze({
  '/BEMVINDO': {
    classification: 'Utilitária / pós-compra',
    reason: 'Página utilitária de onboarding/pós-compra excluída intencionalmente do sitemap; ausência de link interno não configura erro de SEO.'
  },
  '/404': {
    classification: 'Utilitária / erro',
    reason: 'Página de erro 404 excluída intencionalmente do sitemap e da análise Growth.'
  }
});
const CLUSTER_SUBTYPE_REGEX = /^\/(templates|fluxos|checklists|prompts|exemplos)\/([^/]+)$/;

function isUtilityPageRoute(urlPath) {
  const key = normalizeRouteKey(urlPath);
  return UTILITY_PAGE_CLASSIFICATIONS[key] || null;
}

const CLUSTER_LABELS = Object.freeze({
  clinicas: { name: 'Clínicas', color: '#06b6d4' },
  imobiliarias: { name: 'Imobiliárias', color: '#f59e0b' },
  ecommerce: { name: 'E-commerce', color: '#8b5cf6' },
  restaurantes: { name: 'Restaurantes', color: '#ef4444' },
  infoprodutores: { name: 'Infoprodutores', color: '#10b981' }
});

function summarizeClusters(pages) {
  const map = new Map();
  for (const p of (pages || [])) {
    const key = normalizeRouteKey(p.url);
    const subMatch = key.match(CLUSTER_SUBTYPE_REGEX);
    if (subMatch) {
      const seg = subMatch[2];
      if (!map.has(seg)) {
        const meta = CLUSTER_LABELS[seg] || { name: seg, color: '#8b5cf6' };
        map.set(seg, { segment: seg, label: meta.name, color: meta.color, landingExists: false, assetsCount: 0, totalPages: 0, inSitemapCount: 0 });
      }
      const entry = map.get(seg);
      entry.assetsCount++;
      entry.totalPages++;
      if (p.inSitemap) entry.inSitemapCount++;
    } else if (p.category === 'Landing') {
      const seg = key.replace(/^\//, '');
      if (!map.has(seg)) {
        const meta = CLUSTER_LABELS[seg] || { name: seg, color: '#8b5cf6' };
        map.set(seg, { segment: seg, label: meta.name, color: meta.color, landingExists: false, assetsCount: 0, totalPages: 0, inSitemapCount: 0 });
      }
      const entry = map.get(seg);
      entry.landingExists = true;
      entry.totalPages++;
      if (p.inSitemap) entry.inSitemapCount++;
    }
  }

  const items = Array.from(map.values());
  const totalAssets = items.reduce((sum, c) => sum + c.assetsCount, 0);
  const totalPages = items.reduce((sum, c) => sum + c.totalPages, 0);
  return {
    totalClusters: items.length,
    totalAssets,
    totalPages,
    items
  };
}

function normalizeRouteKey(urlPath) {
  if (!urlPath || urlPath === '/') return '/';
  const cleaned = urlPath.replace(/\/+$/, '');
  return cleaned || '/';
}

function fileRelToUrl(relPosixPath) {
  if (relPosixPath === 'index.html') return '/';
  if (relPosixPath.endsWith('/index.html')) {
    return '/' + relPosixPath.slice(0, -'index.html'.length);
  }
  return '/' + relPosixPath.replace(/\.html$/, '');
}

function isGrowthEligibleRelPath(relPosixPath) {
  return !/(^|\/)admin(\/|$)/.test(relPosixPath) && !/(^|\/)404(\.html)?$/.test(relPosixPath);
}

function inferCategory(urlPath) {
  const key = normalizeRouteKey(urlPath);
  if (key === '/404' || key === '/BEMVINDO') return 'Utilitária';
  if (key === '/glossario' || key.startsWith('/glossario/')) return 'Glossário';
  if (key === '/blog' || key.startsWith('/blog/')) return 'Blog';
  if (key.startsWith('/ferramentas/')) return 'Ferramenta';
  if (/^\/(templates|fluxos|checklists|prompts|exemplos)\//.test(key)) return 'Cluster';
  if (/^\/(clinicas|imobiliarias|ecommerce|restaurantes|infoprodutores)$/.test(key)) return 'Landing';
  if (/^\/(politica-de-privacidade|termos-de-uso|lgpd|cookies|treinamento)$/.test(key)) return 'Legal';
  if (/^\/(changelog|roadmap)$/.test(key)) return 'Roadmap';
  if (key === '/docs') return 'Documentação';
  if (/^\/(integracoes|seguranca|status)$/.test(key)) return 'Produto';
  if (key === '/ebook') return 'E-book';
  return 'Institucional';
}

function readSitemapPaths(sitemapPath) {
  if (!fs.existsSync(sitemapPath)) {
    return [];
  }
  const xml = fs.readFileSync(sitemapPath, 'utf8');
  const locRegex = /<loc>([^<]+)<\/loc>/gi;
  const seen = new Set();
  const urls = [];
  let m;

  while ((m = locRegex.exec(xml)) !== null) {
    const raw = m[1].trim();
    if (!raw) continue;
    let pathname = raw;
    try {
      pathname = new URL(raw).pathname || '/';
    } catch {
      pathname = raw.startsWith('/') ? raw : '/' + raw;
    }
    const key = normalizeRouteKey(pathname);
    if (!seen.has(key)) {
      seen.add(key);
      urls.push(pathname);
    }
  }
  return urls;
}

function getExclusionFromSitemapReason(routeKey) {
  if (routeKey === '/404') return 'Página de erro 404 (intencionalmente fora do sitemap)';
  if (routeKey === '/BEMVINDO') return 'Página utilitária de onboarding (intencionalmente fora do sitemap)';
  return 'Página HTML pública não listada no sitemap.xml';
}

/**
 * Calcula inventário completo em tempo real sem valores hardcoded nem caminhos absolutos.
 * @param {object} [options]
 * @param {string} [options.publicDir]
 * @param {string} [options.sitemapPath]
 */
function getInventory(options = {}) {
  const publicDir = path.resolve(options.publicDir || DEFAULT_PUBLIC_DIR);
  const sitemapPath = path.resolve(options.sitemapPath || path.join(publicDir, 'sitemap.xml'));

  if (!fs.existsSync(publicDir)) {
    return {
      totalHtmlFiles: 0,
      growthAnalyzedPages: 0,
      sitemapUrls: 0,
      excludedFromGrowth: [],
      excludedFromSitemap: [],
      sitemapOnlyUrls: [],
      pages: [],
      error: true,
      message: 'Diretório público não encontrado'
    };
  }

  const htmlFiles = audit.getHtmlFiles(publicDir);
  const sitemapPaths = readSitemapPaths(sitemapPath);
  const sitemapKeySet = new Set(sitemapPaths.map(normalizeRouteKey));

  const seenRoutes = new Set();
  const pages = [];
  const excludedFromGrowth = [];
  const excludedFromSitemap = [];
  let growthAnalyzedPages = 0;

  for (const fullPath of htmlFiles) {
    const relPosix = path.relative(publicDir, fullPath).replace(/\\/g, '/');
    const url = fileRelToUrl(relPosix);
    const routeKey = normalizeRouteKey(url);
    if (seenRoutes.has(routeKey)) continue;
    seenRoutes.add(routeKey);

    const growthEligible = isGrowthEligibleRelPath(relPosix);
    const inSitemap = sitemapKeySet.has(routeKey);

    if (growthEligible) {
      growthAnalyzedPages++;
    } else {
      excludedFromGrowth.push({
        url,
        reason: 'Página 404 excluída da análise de conteúdo/linkagem Growth'
      });
    }

    if (!inSitemap) {
      excludedFromSitemap.push({
        url,
        reason: getExclusionFromSitemapReason(routeKey)
      });
    }

    pages.push({
      url,
      category: inferCategory(url),
      inSitemap,
      growthEligible
    });
  }

  pages.sort((a, b) => a.url.localeCompare(b.url));

  const diskKeySet = new Set(pages.map(p => normalizeRouteKey(p.url)));
  const sitemapOnlyUrls = sitemapPaths.filter(sp => !diskKeySet.has(normalizeRouteKey(sp)));

  return {
    totalHtmlFiles: pages.length,
    growthAnalyzedPages,
    sitemapUrls: sitemapPaths.length,
    excludedFromGrowth,
    excludedFromSitemap,
    sitemapOnlyUrls,
    clusters: summarizeClusters(pages),
    pages,
    generatedAt: new Date().toISOString()
  };
}

module.exports = {
  getInventory,
  normalizeRouteKey,
  fileRelToUrl,
  inferCategory,
  readSitemapPaths,
  isUtilityPageRoute,
  summarizeClusters
};
