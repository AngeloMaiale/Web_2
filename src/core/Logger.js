'use strict';
const fs = require('fs');
const path = require('path');

const LOG_DIR = path.join(__dirname, '../../logs');
const SENSITIVE_KEYS = new Set([
  'password',
  'password_hash',
  'passwordhash',
  'newpassword',
  'token',
  'jwt',
  'authorization',
  'secret',
]);

let logDirReady = false;

// Crea la carpeta de logs una única vez cuando se necesita
function ensureLogDir() {
  if (logDirReady) return;
  if (!fs.existsSync(LOG_DIR)) {
    fs.mkdirSync(LOG_DIR, { recursive: true });
  }
  logDirReady = true;
}

// Redacta recursivamente llaves sensibles en objetos y arreglos
function sanitize(value) {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map(sanitize);
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = SENSITIVE_KEYS.has(k.toLowerCase()) ? '[REDACTED]' : sanitize(v);
    }
    return out;
  }
  return value;
}

// Agrega una línea a un archivo de log de forma asíncrona sin bloquear el event loop
function appendAsync(filename, line) {
  fs.promises.appendFile(path.join(LOG_DIR, filename), line, 'utf8').catch((err) => {
    console.error('[Logger] No se pudo escribir en archivo de log:', err.message);
  });
}

// Formatea y persiste un evento en consola y archivos logs/*.log
function writeLog(level, message, meta = null) {
  ensureLogDir();
  const entry = {
    ts: new Date().toISOString(),
    level,
    message,
  };
  if (meta !== null && meta !== undefined) {
    entry.meta = sanitize(meta);
  }

  const line = JSON.stringify(entry) + '\n';
  if (level === 'ERROR') {
    console.error(`[${entry.ts}] [${level}] ${message}`, entry.meta || '');
  } else {
    console.log(`[${entry.ts}] [${level}] ${message}`, entry.meta || '');
  }

  appendAsync('app.log', line);
  if (level === 'SECURITY') {
    appendAsync('security.log', line);
  } else if (level === 'ERROR') {
    appendAsync('error.log', line);
  }
}

const logger = {
  info: (msg, meta) => writeLog('INFO', msg, meta),
  warn: (msg, meta) => writeLog('WARN', msg, meta),
  error: (msg, meta) => writeLog('ERROR', msg, meta),
  security: (msg, meta) => writeLog('SECURITY', msg, meta),
  // Registra métricas de peticiones HTTP hacia /api/*
  httpLogger(req, res, next) {
    if (!req.originalUrl.startsWith('/api')) {
      return next();
    }
    const start = process.hrtime.bigint();
    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
      writeLog('INFO', 'HTTP Request', {
        method: req.method,
        url: req.originalUrl,
        status: res.statusCode,
        ms: Number(durationMs.toFixed(2)),
        ip: req.ip || req.socket?.remoteAddress || null,
        user: req.sessionUser?.username || null,
      });
    });
    next();
  },
};

module.exports = logger;
