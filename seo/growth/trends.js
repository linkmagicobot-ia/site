/**
 * seo/growth/trends.js — Evolução temporal e tendências (V2.1)
 * 
 * Compara métricas entre períodos para gerar indicadores ▲▼▬.
 * 
 * REGRAS:
 * - Logs iniciam com [SEO-GROWTH]
 * - Retorna exclusivamente JSON
 */

'use strict';

const google = require('../search-console/index');
const cache = require('../cache');

const CACHE_TTL = 60 * 60 * 1000; // 1h

/**
 * Calcula direção da tendência
 */
function getTrend(current, previous) {
  if (previous === 0 && current === 0) return { direction: '▬', change: '0%', status: 'stable' };
  if (previous === 0 && current > 0) return { direction: '▲', change: '+∞', status: 'improving' };
  if (current === 0 && previous > 0) return { direction: '▼', change: '-100%', status: 'declining' };

  const diff = current - previous;
  const pct = ((diff / previous) * 100).toFixed(1);
  const sign = diff >= 0 ? '+' : '';

  if (Math.abs(diff / previous) < 0.05) {
    return { direction: '▬', change: `${sign}${pct}%`, status: 'stable' };
  }

  return {
    direction: diff > 0 ? '▲' : '▼',
    change: `${sign}${pct}%`,
    status: diff > 0 ? 'improving' : 'declining'
  };
}

/**
 * Para posição, menor é melhor (inverte a lógica)
 */
function getPositionTrend(current, previous) {
  if (previous === 0 && current === 0) return { direction: '▬', change: '0', status: 'stable' };
  if (previous === 0) return { direction: '▬', change: 'N/A', status: 'new' };

  const diff = current - previous;

  if (Math.abs(diff) < 0.5) {
    return { direction: '▬', change: `${diff >= 0 ? '+' : ''}${diff.toFixed(1)}`, status: 'stable' };
  }

  // Para posição: negativo = melhorando (subindo no ranking)
  return {
    direction: diff < 0 ? '▲' : '▼',
    change: `${diff >= 0 ? '+' : ''}${diff.toFixed(1)}`,
    status: diff < 0 ? 'improving' : 'declining'
  };
}

function isFiniteMetric(val) {
  return typeof val === 'number' && Number.isFinite(val);
}

function parsePeriodSummary(summary) {
  if (!summary || summary.error) {
    const msg = (summary && summary.message) ? summary.message : 'Dados do Google Search Console indisponíveis';
    const isNotConfigured = /não configurad/i.test(msg);
    return {
      available: false,
      status: isNotConfigured ? 'not_configured' : 'integration_failure',
      message: msg,
      impressions: null,
      clicks: null,
      ctr: null,
      position: null
    };
  }
  const hasValidMetrics =
    isFiniteMetric(summary.impressions) &&
    isFiniteMetric(summary.clicks) &&
    isFiniteMetric(summary.ctr) &&
    isFiniteMetric(summary.position);

  if (!hasValidMetrics) {
    return {
      available: false,
      status: 'integration_failure',
      message: 'Métricas incompletas ou inválidas retornadas pelo Search Console',
      impressions: null,
      clicks: null,
      ctr: null,
      position: null
    };
  }

  return {
    available: true,
    status: 'ok',
    impressions: summary.impressions,
    clicks: summary.clicks,
    ctr: summary.ctr,
    position: summary.position
  };
}

function unavailableTrend(message = 'Dados indisponíveis') {
  return { direction: '—', change: 'Indisponível', status: 'unavailable', message };
}

function buildUnavailableTrends(message = 'Dados indisponíveis') {
  return {
    impressions: unavailableTrend(message),
    clicks: unavailableTrend(message),
    ctr: unavailableTrend(message),
    position: unavailableTrend(message)
  };
}

/**
 * Gera análise de tendências comparando 7d vs 30d vs 90d
 */
async function analyze() {
  const cacheKey = 'growth_trends';

  const cached = cache.get(cacheKey);
  if (cached !== null) return cached;

  try {
    console.log('[SEO-GROWTH] Trends → comparando períodos...');

    const [s7, s30, s90] = await Promise.all([
      google.getSummary('7d'),
      google.getSummary('30d'),
      google.getSummary('90d')
    ]);

    const periods = {
      '7d': parsePeriodSummary(s7),
      '30d': parsePeriodSummary(s30),
      '90d': parsePeriodSummary(s90)
    };

    const list = [periods['7d'], periods['30d'], periods['90d']];
    const okCount = list.filter(p => p.available).length;
    const allNotConfigured = list.every(p => p.status === 'not_configured');

    if (okCount === 0) {
      const dataStatus = allNotConfigured ? 'not_configured' : 'integration_failure';
      const errMsg = allNotConfigured
        ? 'Google Search Console não configurado — tendências indisponíveis'
        : (periods['7d'].message || periods['30d'].message || periods['90d'].message || 'Falha ao consultar Google Search Console');
      const result = {
        periods,
        trends: buildUnavailableTrends(errMsg),
        insights: [{ type: 'warning', message: errMsg }],
        dataStatus,
        partial: false,
        error: true,
        message: errMsg,
        analyzedAt: new Date().toISOString()
      };
      if (dataStatus === 'not_configured') {
        cache.set(cacheKey, result, CACHE_TTL);
      }
      return result;
    }

    if (okCount < 3) {
      const canCompare = periods['7d'].available && periods['30d'].available;
      let trends;
      if (canCompare) {
        const avg7dFrom30d = {
          impressions: periods['30d'].impressions > 0 ? parseFloat((periods['30d'].impressions / 4.3).toFixed(1)) : 0,
          clicks: periods['30d'].clicks > 0 ? parseFloat((periods['30d'].clicks / 4.3).toFixed(1)) : 0,
          ctr: periods['30d'].ctr,
          position: periods['30d'].position
        };
        trends = {
          impressions: getTrend(periods['7d'].impressions, avg7dFrom30d.impressions),
          clicks: getTrend(periods['7d'].clicks, avg7dFrom30d.clicks),
          ctr: getTrend(periods['7d'].ctr, avg7dFrom30d.ctr),
          position: getPositionTrend(periods['7d'].position, avg7dFrom30d.position)
        };
      } else {
        trends = buildUnavailableTrends('Período insuficiente para calcular variação');
      }

      const insights = [
        { type: 'warning', message: 'Dados parciais do Google Search Console: nem todos os períodos puderam ser carregados.' },
        ...(canCompare ? generateInsights(periods, trends) : [])
      ];

      console.log(`[SEO-GROWTH] Trends → dados parciais (${okCount}/3 períodos disponíveis)`);
      return {
        periods,
        trends,
        insights,
        dataStatus: 'partial',
        partial: true,
        error: false,
        analyzedAt: new Date().toISOString()
      };
    }

    // Todos os 3 períodos válidos (incluindo métricas legitimamente zeradas)
    const avg7dFrom30d = {
      impressions: periods['30d'].impressions > 0 ? parseFloat((periods['30d'].impressions / 4.3).toFixed(1)) : 0,
      clicks: periods['30d'].clicks > 0 ? parseFloat((periods['30d'].clicks / 4.3).toFixed(1)) : 0,
      ctr: periods['30d'].ctr,
      position: periods['30d'].position
    };

    const trends = {
      impressions: getTrend(periods['7d'].impressions, avg7dFrom30d.impressions),
      clicks: getTrend(periods['7d'].clicks, avg7dFrom30d.clicks),
      ctr: getTrend(periods['7d'].ctr, avg7dFrom30d.ctr),
      position: getPositionTrend(periods['7d'].position, avg7dFrom30d.position)
    };

    const insights = generateInsights(periods, trends);
    console.log(`[SEO-GROWTH] Trends → impressions ${trends.impressions.direction} clicks ${trends.clicks.direction} ctr ${trends.ctr.direction} position ${trends.position.direction}`);

    const result = {
      periods,
      trends,
      insights,
      dataStatus: 'ok',
      partial: false,
      error: false,
      analyzedAt: new Date().toISOString()
    };
    cache.set(cacheKey, result, CACHE_TTL);
    return result;
  } catch (e) {
    console.error(`[SEO-GROWTH] Trends Error → ${e.message}`);
    return {
      periods: {},
      trends: buildUnavailableTrends(e.message),
      insights: [{ type: 'warning', message: e.message }],
      dataStatus: 'integration_failure',
      partial: false,
      error: true,
      message: e.message
    };
  }
}

/**
 * Gera insights em português (somente a partir de períodos disponíveis)
 */
function generateInsights(periods, trends) {
  const insights = [];
  const p7 = periods['7d'];
  const p30 = periods['30d'];
  const p90 = periods['90d'];

  if (trends.impressions && trends.impressions.status === 'improving') {
    insights.push({ type: 'positive', message: `Impressões crescendo (${trends.impressions.change}) — o Google está indexando mais páginas` });
  }

  if (trends.position && trends.position.status === 'improving') {
    insights.push({ type: 'positive', message: `Posição média melhorando (${trends.position.change}) — conteúdo ganhando relevância` });
  }

  if (trends.ctr && trends.ctr.status === 'declining') {
    insights.push({ type: 'warning', message: `CTR em queda (${trends.ctr.change}) — revisar titles e meta descriptions` });
  }

  if (p7 && p7.available && p30 && p30.available && p7.impressions === 0 && p30.impressions > 0) {
    insights.push({ type: 'warning', message: 'Nenhuma impressão nos últimos 7 dias — verificar indexação' });
  }

  if (p30 && p30.available && p30.impressions > 0 && p30.clicks === 0) {
    insights.push({ type: 'info', message: 'Impressões sem cliques — melhorar titles e descriptions pode aumentar CTR' });
  }

  if (p90 && p90.available && p90.impressions < 50) {
    insights.push({ type: 'info', message: 'Volume de impressões ainda baixo — normal para sites com menos de 3 meses de SEO ativo' });
  }

  return insights;
}

module.exports = { analyze };
