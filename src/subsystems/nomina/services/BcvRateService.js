'use strict';
const db = require('../../db/DBComponent');
const { AppError } = require('../../../core/Errors');

const DEFAULT_BCV_URL = 'https://ve.dolarapi.com/v1/cotizaciones';

// Consulta la tasa oficial del BCV en DolarApi y la registra en exchange_rate
async function fetchAndStoreOfficialRate(txDb = null) {
  const url = process.env.BCV_API_URL || DEFAULT_BCV_URL;
  const response = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(8000),
  });

  if (!response.ok) {
    throw new AppError(`Error consultando API BCV (HTTP ${response.status})`, {
      status: 502,
      code: 'BCV_API_ERROR',
    });
  }

  const payload = await response.json();
  const list = Array.isArray(payload) ? payload : [payload];
  const usdEntry = list.find((item) => item && item.moneda === 'USD') || list[0];
  const eurEntry = list.find((item) => item && item.moneda === 'EUR') || null;

  const usdToVes = Number(usdEntry?.promedio);
  if (!Number.isFinite(usdToVes) || usdToVes <= 0) {
    throw new AppError('La API BCV no devolvió una tasa USD válida', {
      status: 502,
      code: 'BCV_API_ERROR',
    });
  }

  const eurToVes = eurEntry && Number.isFinite(Number(eurEntry.promedio)) && Number(eurEntry.promedio) > 0
    ? Number(eurEntry.promedio)
    : null;
  const rateDate = parseApiRateDate(usdEntry?.fechaActualizacion);
  const runner = txDb && typeof txDb.exe === 'function' ? txDb : db;

  const savedUsd = (await runner.exe('upsertTasaBCV', [rateDate, 'USD', 'VES', usdToVes, 'BCV_API']))[0];
  let savedEur = null;
  if (eurToVes) {
    const eurDate = parseApiRateDate(eurEntry?.fechaActualizacion) || rateDate;
    savedEur = (await runner.exe('upsertTasaBCV', [eurDate, 'EUR', 'VES', eurToVes, 'BCV_API']))[0];
  }

  return {
    rateDate,
    usdToVes,
    eurToVes,
    usdRecord: savedUsd,
    eurRecord: savedEur,
  };
}

// Convierte un monto desde VES, USD o EUR hacia USD usando tasas oficiales
function convertToUsd(amount, currency, rates) {
  const num = Number(amount) || 0;
  if (!currency || currency === 'USD') {
    return num;
  }
  if (currency === 'VES') {
    return num / rates.usdToVes;
  }
  if (currency === 'EUR') {
    if (!rates.eurToVes) {
      throw new AppError('No hay tasa EUR oficial disponible para convertir a USD', {
        status: 502,
        code: 'BCV_API_ERROR',
      });
    }
    return (num * rates.eurToVes) / rates.usdToVes;
  }
  return num;
}

// Convierte un monto en USD hacia VES usando la tasa oficial
function convertUsdToVes(amountUsd, usdToVes) {
  const num = Number(amountUsd) || 0;
  const rate = Number(usdToVes) || 0;
  return Math.round((num * rate + Number.EPSILON) * 100) / 100;
}

// Extrae la fecha YYYY-MM-DD desde fechaActualizacion de la API
function parseApiRateDate(rawDate) {
  if (typeof rawDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(rawDate)) {
    return rawDate.slice(0, 10);
  }
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

module.exports = {
  fetchAndStoreOfficialRate,
  convertToUsd,
  convertUsdToVes,
};
