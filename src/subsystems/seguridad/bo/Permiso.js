'use strict';
const db = require('../../db/DBComponent');
const security = require('../Security');
const auditLogger = require('../../../core/AuditLogger');
const {
  requireObject,
  requirePositiveInt,
  optionalPositiveInt,
  optionalBoolean,
  optionalText,
  optionalEnum,
} = require('../../../core/Validator');

const AUDIT_ACTIONS = ['INSERT', 'UPDATE', 'DELETE'];

// Administra la matriz de permisos de métodos/opciones y consulta la auditoría (tx 80-83)
class Permiso {
  // Lista roles, métodos, opciones y permisos actuales para la matriz de seguridad
  async listarMatriz(_dto = {}, _context = {}) {
    const [roles, methods, options, methodPermissions, optionPermissions] = await Promise.all([
      db.exe('listRoles', []),
      db.exe('listAllMethodsForMatrix', []),
      db.exe('listAllOptionsForMatrix', []),
      db.exe('listMethodPermissions', []),
      db.exe('listOptionPermissions', []),
    ]);

    return { roles, methods, options, methodPermissions, optionPermissions };
  }

  // Concede o revoca permiso sobre un método en BD y caché
  async actualizarPermisoMetodo(dto = {}, context = {}) {
    const data = requireObject(dto);
    const roleId = requirePositiveInt(data.roleId, 'roleId');
    const methodId = requirePositiveInt(data.methodId, 'methodId');
    const allowed = optionalBoolean(data.allowed, 'allowed') ?? true;

    const res = await security.setPermissionMethod({ roleId, methodId, allowed });

    await auditLogger.log({
      tableName: 'permission_method',
      rowId: methodId,
      action: allowed ? 'INSERT' : 'DELETE',
      newData: res,
      actor: context.username || 'system',
    });

    return res;
  }

  // Concede o revoca permiso sobre una opción de menú en BD y caché
  async actualizarPermisoOpcion(dto = {}, context = {}) {
    const data = requireObject(dto);
    const roleId = requirePositiveInt(data.roleId, 'roleId');
    const optionId = requirePositiveInt(data.optionId, 'optionId');
    const allowed = optionalBoolean(data.allowed, 'allowed') ?? true;

    const res = await security.setPermissionOption({ roleId, optionId, allowed });

    await auditLogger.log({
      tableName: 'permission_option',
      rowId: optionId,
      action: allowed ? 'INSERT' : 'DELETE',
      newData: res,
      actor: context.username || 'system',
    });

    return res;
  }

  // Lista registros de auditoría con filtros opcionales
  async listarAuditoria(dto = {}, _context = {}) {
    const data = requireObject(dto);
    const tableName = optionalText(data.tableName, 'tableName', { min: 1, max: 100 });
    const rawAction = optionalText(data.action, 'action', { min: 1, max: 20 });
    const action = rawAction ? optionalEnum(rawAction.toUpperCase(), AUDIT_ACTIONS, 'action') : null;
    const actor = optionalText(data.actor, 'actor', { min: 1, max: 100 });
    const rawLimit = optionalPositiveInt(data.limit, 'limit');
    const limit = rawLimit ? Math.min(rawLimit, 500) : 100;

    return db.exe('listAuditLogs', [tableName, action, actor, limit]);
  }
}

module.exports = Permiso;
