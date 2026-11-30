'use strict';
const db = require('../subsystems/db/DBComponent');
const logger = require('./Logger');
const { AppError } = require('./Errors');
const { round2, todayIsoDate } = require('./Validator');

const DEFAULT_BCV_URL = 'https://ve.dolarapi.com/v1/cotizaciones';

let dailySyncState = {
  checkedDate: null,
  rateDate: null,
  usdToVes: null,
  eurToVes: null,
  usdRecord: null,
  eurRecord: null,
};

// Reinicia la caché diaria en memoria (útil para pruebas)
function resetDailyRateCache() {
  dailySyncState = {
    checkedDate: null,
    rateDate: null,
    usdToVes: null,
    eurToVes: null,
    usdRecord: null,
    eurRecord: null,
  };
}

// Recupera la última tasa oficial almacenada en BD como respaldo ante fallas de red/API
async function loadLatestStoredRates(runner) {
  const latestRows = await runner.exe('getUltimasTasasOficiales', []);
  const latestUsd = latestRows.find((r) => r.fromCcy === 'USD') || null;
  const latestEur = latestRows.find((r) => r.fromCcy === 'EUR') || null;
  return { latestUsd, latestEur };
}

// Obtiene la tasa BCV oficial consultando la API como máximo una vez por día (con respaldo en BD si no hay red)
async function fetchAndStoreOfficialRate(txDb = null, { force = false } = {}) {
  const runner = txDb && typeof txDb.exe === 'function' ? txDb : db;
  const today = todayIsoDate();

  if (!force && dailySyncState.checkedDate === today && dailySyncState.usdToVes > 0) {
    return { ...dailySyncState, changed: false, source: 'MEMORY' };
  }

  if (!force) {
    const todayRows = await runner.exe('getTasasPorFecha', [today]);
    const usdToday = todayRows.find((r) => r.fromCcy === 'USD');
    if (usdToday && usdToday.rate > 0) {
      const eurToday = todayRows.find((r) => r.fromCcy === 'EUR') || null;
      dailySyncState = {
        checkedDate: today,
        rateDate: today,
        usdToVes: usdToday.rate,
        eurToVes: eurToday ? eurToday.rate : null,
        usdRecord: usdToday,
        eurRecord: eurToday,
      };
      return { ...dailySyncState, changed: false, source: 'DB' };
    }
  }

  let payload;
  try {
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

    payload = await response.json();
  } catch (apiErr) {
    const { latestUsd, latestEur } = await loadLatestStoredRates(runner);
    if (!force && latestUsd && latestUsd.rate > 0) {
      logger.warn('API BCV no disponible; usando última tasa almacenada en BD', {
        rateDate: latestUsd.rateDate,
        usdToVes: latestUsd.rate,
        reason: apiErr.message,
      });
      return {
        checkedDate: today,
        rateDate: latestUsd.rateDate,
        usdToVes: latestUsd.rate,
        eurToVes: latestEur ? latestEur.rate : null,
        usdRecord: latestUsd,
        eurRecord: latestEur,
        changed: false,
        usdAction: null,
        eurAction: null,
        source: 'DB_FALLBACK',
      };
    }
    if (apiErr instanceof AppError) throw apiErr;
    throw new AppError(`No se pudo consultar la API BCV (${apiErr.message}). Puede registrar la tasa manualmente vía tx 60.`, {
      status: 502,
      code: 'BCV_API_ERROR',
    });
  }

  const list = Array.isArray(payload) ? payload : [payload];
  const usdEntry = list.find((item) => item && item.moneda === 'USD') || list[0];
  const eurEntry = list.find((item) => item && item.moneda === 'EUR') || null;

  const usdToVes = Number(usdEntry?.promedio);
  if (!Number.isFinite(usdToVes) || usdToVes <= 0) {
    const { latestUsd, latestEur } = await loadLatestStoredRates(runner);
    if (!force && latestUsd && latestUsd.rate > 0) {
      logger.warn('API BCV devolvió tasa inválida; usando última tasa almacenada en BD', {
        rateDate: latestUsd.rateDate,
        usdToVes: latestUsd.rate,
      });
      return {
        checkedDate: today,
        rateDate: latestUsd.rateDate,
        usdToVes: latestUsd.rate,
        eurToVes: latestEur ? latestEur.rate : null,
        usdRecord: latestUsd,
        eurRecord: latestEur,
        changed: false,
        usdAction: null,
        eurAction: null,
        source: 'DB_FALLBACK',
      };
    }
    throw new AppError('La API BCV no devolvió una tasa USD válida', {
      status: 502,
      code: 'BCV_API_ERROR',
    });
  }

  const eurToVes = eurEntry && Number.isFinite(Number(eurEntry.promedio)) && Number(eurEntry.promedio) > 0
    ? Number(eurEntry.promedio)
    : null;
  const rateDate = parseApiRateDate(usdEntry?.fechaActualizacion, today);
  const eurDate = parseApiRateDate(eurEntry?.fechaActualizacion, rateDate);

  const { latestUsd, latestEur } = await loadLatestStoredRates(runner);

  const usdUnchanged = Boolean(latestUsd && sameRate(latestUsd.rate, usdToVes));
  const eurUnchanged = !eurToVes || Boolean(latestEur && sameRate(latestEur.rate, eurToVes));

  if (usdUnchanged && eurUnchanged) {
    dailySyncState = {
      checkedDate: today,
      rateDate: latestUsd.rateDate,
      usdToVes: latestUsd.rate,
      eurToVes: latestEur ? latestEur.rate : eurToVes,
      usdRecord: latestUsd,
      eurRecord: latestEur,
    };
    return { ...dailySyncState, changed: false, usdAction: null, eurAction: null, source: 'API_UNCHANGED' };
  }

  let usdRecord = latestUsd;
  let usdAction = null;
  if (!usdUnchanged || !latestUsd) {
    usdAction = latestUsd && latestUsd.rateDate === rateDate ? 'UPDATE' : 'INSERT';
    usdRecord = (await runner.exe('upsertTasaBCV', [rateDate, 'USD', 'VES', usdToVes, 'BCV_API']))[0];
  }

  let eurRecord = latestEur;
  let eurAction = null;
  if (eurToVes && (!eurUnchanged || !latestEur)) {
    eurAction = latestEur && latestEur.rateDate === eurDate ? 'UPDATE' : 'INSERT';
    eurRecord = (await runner.exe('upsertTasaBCV', [eurDate, 'EUR', 'VES', eurToVes, 'BCV_API']))[0];
  }

  dailySyncState = {
    checkedDate: today,
    rateDate: usdRecord.rateDate,
    usdToVes: usdRecord.rate,
    eurToVes: eurRecord ? eurRecord.rate : eurToVes,
    usdRecord,
    eurRecord,
  };

  return {
    ...dailySyncState,
    changed: true,
    usdAction,
    eurAction,
    source: 'API',
  };
}

// Registra manualmente una tasa BCV en exchange_rate y actualiza la caché diaria si corresponde
async function registerManualRate({ rateDate, fromCcy = 'USD', toCcy = 'VES', rate, source = 'BCV' }, txDb = null) {
  const runner = txDb && typeof txDb.exe === 'function' ? txDb : db;
  const targetDate = rateDate || todayIsoDate();
  const existingRows = await runner.exe('getTasasPorFecha', [targetDate]);
  const prev = existingRows.find((r) => r.fromCcy === fromCcy && r.toCcy === toCcy) || null;

  const saved = (await runner.exe('upsertTasaBCV', [targetDate, fromCcy, toCcy, rate, source]))[0];
  const action = prev ? 'UPDATE' : 'INSERT';

  if (targetDate === todayIsoDate() && toCcy === 'VES') {
    const eurRecord = fromCcy === 'EUR' ? saved : (dailySyncState.checkedDate === targetDate ? dailySyncState.eurRecord : null);
    const usdRecord = fromCcy === 'USD' ? saved : (dailySyncState.checkedDate === targetDate ? dailySyncState.usdRecord : null);
    if (usdRecord) {
      dailySyncState = {
        checkedDate: targetDate,
        rateDate: usdRecord.rateDate,
        usdToVes: usdRecord.rate,
        eurToVes: eurRecord ? eurRecord.rate : null,
        usdRecord,
        eurRecord,
      };
    }
  } else {
    resetDailyRateCache();
  }

  return {
    record: saved,
    action,
    changed: true,
    source: 'MANUAL',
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

// Convierte un monto en USD hacia VES retornando null si no hay tasa válida
function convertUsdToVes(amountUsd, usdToVes) {
  if (amountUsd === null || amountUsd === undefined) return null;
  const rate = Number(usdToVes);
  if (!Number.isFinite(rate) || rate <= 0) return null;
  return round2(Number(amountUsd) * rate);
}

// Compara dos tasas con tolerancia decimal de 6 dígitos
function sameRate(a, b) {
  return Math.abs(Number(a) - Number(b)) < 1e-6;
}

// Extrae la fecha YYYY-MM-DD desde fechaActualizacion de la API o usa el respaldo
function parseApiRateDate(rawDate, fallbackDate) {
  if (typeof rawDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(rawDate)) {
    return rawDate.slice(0, 10);
  }
  return fallbackDate || todayIsoDate();
}

module.exports = {
  fetchAndStoreOfficialRate,
  registerManualRate,
  resetDailyRateCache,
  convertToUsd,
  convertUsdToVes,
};
