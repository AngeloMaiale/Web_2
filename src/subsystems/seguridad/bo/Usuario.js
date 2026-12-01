'use strict';
const db = require('../../db/DBComponent');
const { hash } = require('../../auth/PasswordHasher');
const auditLogger = require('../../../core/AuditLogger');
const { assertFound, ValidationError, BusinessRuleError, ConflictError } = require('../../../core/Errors');
const {
  requireObject,
  requireText,
  requirePositiveInt,
  optionalPositiveInt,
  requireBoolean,
  optionalBoolean,
  optionalEmail,
} = require('../../../core/Validator');

// Gestiona usuarios del sistema, sus perfiles y credenciales (tx 70-74)
class Usuario {
  // Lista usuarios junto con sus perfiles asignados
  async listar(_dto = {}, _context = {}) {
    return db.exe('listUsers', []);
  }

  // Crea un nuevo usuario hasheando la contraseña con bcryptjs
  async crear(dto = {}, context = {}) {
    const data = requireObject(dto);
    const username = requireText(data.username, 'El usuario', { min: 3, max: 100 });
    const password = typeof data.password === 'string' ? data.password : '';
    if (password.length < 6 || password.length > 200) {
      throw new ValidationError('La contraseña debe tener entre 6 y 200 caracteres');
    }
    const email = optionalEmail(data.email, 'Correo');
    const active = optionalBoolean(data.active, 'active') ?? true;

    const passwordHash = await hash(password);
    const rows = await db.exe('createUser', [username, passwordHash, email, active]);
    const created = rows[0];

    await auditLogger.log({
      tableName: 'app_user',
      rowId: created.id,
      action: 'INSERT',
      newData: created,
      actor: context.username || 'system',
    });

    return created;
  }

  // Actualiza correo y/o estado activo de un usuario existente
  async actualizar(dto = {}, context = {}) {
    const data = requireObject(dto);
    const userId = requirePositiveInt(data.id ?? data.userId, 'ID de usuario');
    const prev = assertFound(await db.exe('getUserById', [userId]), `Usuario ${userId} no encontrado`);

    const email = data.email !== undefined ? optionalEmail(data.email, 'Correo') : prev.email;
    const active = data.active !== undefined ? requireBoolean(data.active, 'active') : prev.active;

    if (active === false && Number(context.userId) === userId) {
      throw new BusinessRuleError('No puedes desactivar tu propio usuario activo');
    }

    const rows = await db.exe('updateUser', [userId, email, active]);
    const updated = rows[0];

    await auditLogger.log({
      tableName: 'app_user',
      rowId: userId,
      action: 'UPDATE',
      oldData: prev,
      newData: updated,
      actor: context.username || 'system',
    });

    return updated;
  }

  // Asigna un perfil (rol y vínculo opcional a empresa/empleado) a un usuario
  async asignarPerfil(dto = {}, context = {}) {
    const data = requireObject(dto);
    const userId = requirePositiveInt(data.userId, 'userId');
    const roleId = requirePositiveInt(data.roleId, 'roleId');
    const displayName = requireText(data.displayName, 'displayName', { min: 2, max: 120 });
    const employeeId = optionalPositiveInt(data.employeeId, 'employeeId');
    const companyId = optionalPositiveInt(data.companyId, 'companyId') ?? 1;

    assertFound(await db.exe('getUserById', [userId]), `Usuario ${userId} no encontrado`);
    const role = assertFound(await db.exe('getRoleById', [roleId]), `Rol ${roleId} no encontrado`);
    assertFound(await db.exe('getEmpresaById', [companyId]), `Empresa ${companyId} no encontrada`);
    if (role.code === 'EMPLOYEE' && !employeeId) {
      throw new ValidationError('Para asignar el rol EMPLOYEE debe vincular un empleado (employeeId)');
    }
    if (employeeId) {
      assertFound(await db.exe('getEmpleadoById', [employeeId]), `Empleado ${employeeId} no encontrado`);
    }

    const existing = await db.exe('findActiveUserProfile', [userId, roleId, companyId]);
    if (existing.length > 0) {
      throw new ConflictError(`El usuario ya tiene asignado el rol ${role.code} en esta empresa`);
    }

    const rows = await db.exe('assignUserProfile', [userId, roleId, displayName, companyId, employeeId]);
    const assigned = rows[0];

    await auditLogger.log({
      tableName: 'user_profile',
      rowId: assigned.id,
      action: 'INSERT',
      newData: assigned,
      actor: context.username || 'system',
    });

    return assigned;
  }

  // Cambia la contraseña de un usuario existente
  async cambiarPassword(dto = {}, context = {}) {
    const data = requireObject(dto);
    const userId = requirePositiveInt(data.userId ?? data.id, 'ID de usuario');
    const newPassword = typeof (data.newPassword ?? data.password) === 'string'
      ? (data.newPassword ?? data.password)
      : '';
    if (newPassword.length < 6 || newPassword.length > 200) {
      throw new ValidationError('La nueva contraseña debe tener entre 6 y 200 caracteres');
    }

    assertFound(await db.exe('getUserById', [userId]), `Usuario ${userId} no encontrado`);

    const passwordHash = await hash(newPassword);
    const rows = await db.exe('updateUserPassword', [userId, passwordHash]);

    await auditLogger.log({
      tableName: 'app_user',
      rowId: userId,
      action: 'UPDATE',
      oldData: { passwordChanged: false },
      newData: { passwordChanged: true },
      actor: context.username || 'system',
    });

    return rows[0];
  }
}

module.exports = Usuario;
