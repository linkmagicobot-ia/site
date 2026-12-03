/**
 * seo/gos/simulator.js — Simulação de crescimento
 * Claramente identificado como SIMULAÇÃO, nunca previsão garantida.
 */
'use strict';

const scoring = require('./scoring');

function isValidScore(val) {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0 && val <= 100;
}

function simulate(params) {
  const { currentScore, currentSEOHealth, currentCTR, currentPosition, missionsToComplete } = params || {};

  if (!isValidScore(currentSEOHealth)) {
    return {
      type: 'simulation',
      error: true,
      message: 'Score On-Page Médio inválido ou indisponível (esperado número entre 0 e 100).'
    };
  }

  const baseScore = isValidScore(currentScore) ? currentScore : 0;
  const baseSEO = currentSEOHealth;
  const baseCTR = (typeof currentCTR === 'number' && Number.isFinite(currentCTR) && currentCTR >= 0) ? currentCTR : 2;
  const basePosition = (typeof currentPosition === 'number' && Number.isFinite(currentPosition) && currentPosition > 0) ? currentPosition : 40;
  const rawN = parseInt(missionsToComplete, 10);
  const n = (Number.isFinite(rawN) && rawN > 0) ? rawN : 3;

  // Simulação conservadora
  const projectedScore = Math.min(100, Math.round(baseScore + Math.round(n * 2.7)));
  const projectedSEO = Math.min(100, Math.round(baseSEO) + Math.round(n * 2));
  const projectedCTR = Math.round((baseCTR + (n * 0.4)) * 10) / 10;
  const projectedPosition = Math.max(1, Math.round(basePosition - (n * 3)));

  return {
    type: 'simulation',
    disclaimer: 'Simulação baseada em médias. Resultados reais podem variar.',
    missionsToComplete: n,
    before: {
      growthScore: baseScore,
      seoHealth: baseSEO,
      ctr: baseCTR + '%',
      positionAvg: basePosition
    },
    after: {
      growthScore: projectedScore,
      seoHealth: projectedSEO,
      ctr: projectedCTR + '%',
      positionAvg: projectedPosition
    },
    deltas: {
      growthScore: '+' + (projectedScore - baseScore),
      seoHealth: '+' + (projectedSEO - baseSEO),
      ctr: '+' + ((projectedCTR - baseCTR).toFixed(1)) + '%',
      positionAvg: (projectedPosition - basePosition)
    },
    generatedAt: new Date().toISOString()
  };
}

module.exports = { simulate, isValidScore };
