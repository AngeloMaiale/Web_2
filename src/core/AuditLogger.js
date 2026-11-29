'use strict';
const db = require('../subsystems/db/DBComponent');
const logger = require('./Logger');

// Registra eventos de auditoría funcional en payroll.audit_log
async function log({ tableName, rowId = null, action, oldData = null, newData = null, actor = 'system' }, txDb = null) {
  const hasTx = Boolean(txDb && typeof txDb.exe === 'function');
  const runner = hasTx ? txDb : db;
  try {
    await runner.exe('insertAuditLog', [
      tableName,
      rowId !== undefined && rowId !== null ? Number(rowId) : null,
      action,
      oldData ? JSON.stringify(oldData) : null,
      newData ? JSON.stringify(newData) : null,
      actor || 'system',
    ]);
  } catch (err) {
    logger.error('Error registrando en audit_log', {
      tableName,
      rowId,
      action,
      error: err.message,
    });
    // Si participa en una transacción activa debe propagar el error para hacer ROLLBACK limpio
    if (hasTx) {
      throw err;
    }
  }
}

module.exports = { log };
