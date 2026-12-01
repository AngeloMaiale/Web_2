'use strict';
const db = require('../../db/DBComponent');
const auditLogger = require('../../../core/AuditLogger');
const { assertFound, ValidationError, BusinessRuleError } = require('../../../core/Errors');
const {
  resolveScopedCompanyId,
  assertCompanyScope,
  requireObject,
  optionalText,
  requirePositiveInt,
  optionalPositiveInt,
  requireNumber,
  optionalNumber,
  optionalBoolean,
  requireIsoDate,
  optionalIsoDate,
  assertDateRange,
} = require('../../../core/Validator');

const MAX_OVERTIME_WEEKLY = 10;
const MAX_OVERTIME_ANNUAL = 100;

// Gestiona jornadas trabajadas, tipos de hora extra y aprobación LOTTT (tx 30-35)
class Asistencia {
  // Lista registros de horas trabajadas con filtros opcionales
  async listarHoras(dto = {}, context = {}) {
    const data = requireObject(dto);

    const companyId = resolveScopedCompanyId(context, optionalPositiveInt(data.companyId, 'companyId'));
    const employeeId = optionalPositiveInt(data.employeeId, 'employeeId');
    const fromDate = optionalIsoDate(data.fromDate, 'Fecha desde');
    const toDate = optionalIsoDate(data.toDate, 'Fecha hasta');
    assertDateRange(fromDate, toDate, 'Fecha desde', 'Fecha hasta');

    return db.exe('listarHoras', [companyId, employeeId, fromDate, toDate]);
  }

  // Registra o actualiza horas trabajadas bloqueando fechas anteriores al ingreso o en períodos aprobados/cerrados
  async registrarHoras(dto = {}, context = {}) {
    const data = requireObject(dto);

    const employeeId = requirePositiveInt(data.employeeId, 'employeeId');
    const emp = await this._requireEmpleadoActivo(employeeId);
    assertCompanyScope(context, emp.companyId);
    const workDate = requireIsoDate(data.workDate, 'Fecha de trabajo');
    assertDateRange(emp.hireDate, workDate, 'Fecha de ingreso', 'Fecha de trabajo');

    const lockedRows = await db.exe('existePeriodoBloqueadoFecha', [emp.companyId, workDate]);
    if (lockedRows[0]) {
      throw new BusinessRuleError(
        `No se pueden modificar horas del ${workDate} porque el período #${lockedRows[0].id} está ${lockedRows[0].status}`
      );
    }

    const regularHours = optionalNumber(data.regularHours, 'Horas regulares', { min: 0, max: 24 }) ?? 0;
    const nightHours = optionalNumber(data.nightHours, 'Horas nocturnas', { min: 0, max: 24 }) ?? 0;
    if (regularHours + nightHours <= 0) {
      throw new ValidationError('Debe registrar al menos regularHours o nightHours mayores a 0');
    }
    if (regularHours + nightHours > 24) {
      throw new ValidationError('La suma de horas regulares y nocturnas no puede exceder 24 horas en un día');
    }

    const isRestDay = optionalBoolean(data.isRestDay, 'isRestDay') ?? false;
    let isHoliday = optionalBoolean(data.isHoliday, 'isHoliday');
    if (isHoliday === null) {
      const holidayRows = await db.exe('esFeriadoFecha', [workDate]);
      isHoliday = holidayRows.length > 0;
    }
    const source = (optionalText(data.source, 'Origen', { min: 2, max: 40 }) || 'MANUAL').toUpperCase();

    return db.withTransaction(async (txDb) => {
      const prevRows = await txDb.exe('getHoraTrabajadaUnica', [employeeId, workDate]);
      const prev = prevRows[0] || null;

      const rows = await txDb.exe('upsertHoraTrabajada', [
        emp.id, workDate, regularHours, nightHours, isRestDay, isHoliday, source,
      ]);
      const saved = rows[0];

      await auditLogger.log({
        tableName: 'time_entry',
        rowId: saved.id,
        action: prev ? 'UPDATE' : 'INSERT',
        oldData: prev,
        newData: saved,
        actor: context.username || 'system',
      }, txDb);

      return saved;
    });
  }

  // Lista el catálogo de tipos de hora extra con sus recargos
  async listarTiposExtra(_dto = {}, _context = {}) {
    return db.exe('listarTiposExtra', []);
  }

  // Lista solicitudes y aprobaciones de horas extra con filtros opcionales
  async listarHorasExtra(dto = {}, context = {}) {
    const data = requireObject(dto);

    const companyId = resolveScopedCompanyId(context, optionalPositiveInt(data.companyId, 'companyId'));
    const employeeId = optionalPositiveInt(data.employeeId, 'employeeId');
    const fromDate = optionalIsoDate(data.fromDate, 'Fecha desde');
    const toDate = optionalIsoDate(data.toDate, 'Fecha hasta');
    assertDateRange(fromDate, toDate, 'Fecha desde', 'Fecha hasta');
    const approved = optionalBoolean(data.approved, 'approved');

    return db.exe('listarHorasExtra', [companyId, employeeId, fromDate, toDate, approved]);
  }

  // Registra horas extra validando el tope LOTTT de 10h/semana y 100h/año
  async registrarHoraExtra(dto = {}, context = {}) {
    const data = requireObject(dto);

    const employeeId = requirePositiveInt(data.employeeId, 'employeeId');
    const emp = await this._requireEmpleadoActivo(employeeId);
    assertCompanyScope(context, emp.companyId);
    const workDate = requireIsoDate(data.workDate, 'Fecha de trabajo');
    assertDateRange(emp.hireDate, workDate, 'Fecha de ingreso', 'Fecha de trabajo');

    const lockedRows = await db.exe('existePeriodoBloqueadoFecha', [emp.companyId, workDate]);
    if (lockedRows[0]) {
      throw new BusinessRuleError(
        `No se pueden registrar horas extra del ${workDate} porque el período #${lockedRows[0].id} está ${lockedRows[0].status}`
      );
    }

    const overtimeTypeId = requirePositiveInt(data.overtimeTypeId, 'overtimeTypeId');
    const hours = requireNumber(data.hours, 'Horas extra', { min: 0.25, max: 12, allowZero: false });

    assertFound(await db.exe('getTipoExtraById', [overtimeTypeId]), `Tipo de hora extra ${overtimeTypeId} no encontrado`);

    return db.withTransaction(async (txDb) => {
      const prevRows = await txDb.exe('getHoraExtraUnica', [employeeId, workDate, overtimeTypeId]);
      const prev = prevRows[0] || null;
      if (prev && prev.payrollRunId) {
        throw new BusinessRuleError('No se puede modificar una hora extra que ya fue liquidada en nómina');
      }

      const totalsRows = await txDb.exe('sumarHorasExtraSemanaYAnio', [
        employeeId,
        workDate,
        prev ? prev.id : null,
      ]);
      const { weeklyHours, annualHours } = totalsRows[0];

      if (weeklyHours + hours > MAX_OVERTIME_WEEKLY) {
        throw new BusinessRuleError(
          `Se supera el tope LOTTT de ${MAX_OVERTIME_WEEKLY} horas extra por semana (acumulado: ${weeklyHours})`
        );
      }
      if (annualHours + hours > MAX_OVERTIME_ANNUAL) {
        throw new BusinessRuleError(
          `Se supera el tope LOTTT de ${MAX_OVERTIME_ANNUAL} horas extra por año (acumulado: ${annualHours})`
        );
      }

      const rows = await txDb.exe('upsertHoraExtra', [employeeId, workDate, overtimeTypeId, hours]);
      const saved = rows[0];

      await auditLogger.log({
        tableName: 'overtime_entry',
        rowId: saved.id,
        action: prev ? 'UPDATE' : 'INSERT',
        oldData: prev,
        newData: saved,
        actor: context.username || 'system',
      }, txDb);

      return saved;
    });
  }

  // Aprueba o revoca la aprobación de una hora extra pendiente de liquidar
  async aprobarHoraExtra(dto = {}, context = {}) {
    const data = requireObject(dto);

    const id = requirePositiveInt(data.id, 'id');
    const approve = optionalBoolean(data.approve, 'approve') ?? true;

    const prev = assertFound(await db.exe('getHoraExtraById', [id]), `Registro de hora extra ${id} no encontrado`);
    assertCompanyScope(context, prev.companyId);
    if (prev.payrollRunId) {
      throw new BusinessRuleError('No se puede cambiar la aprobación de una hora extra ya liquidada');
    }

    const approvedBy = approve ? (context.username || 'system') : null;
    const rows = await db.exe('actualizarAprobacionHoraExtra', [id, approvedBy]);
    const updated = rows[0];

    await auditLogger.log({
      tableName: 'overtime_entry',
      rowId: id,
      action: 'UPDATE',
      oldData: { approvedBy: prev.approvedBy, approvedAt: prev.approvedAt },
      newData: { approvedBy: updated.approvedBy, approvedAt: updated.approvedAt },
      actor: context.username || 'system',
    });

    return updated;
  }

  // Verifica que el empleado exista y no esté egresado
  async _requireEmpleadoActivo(employeeId) {
    const emp = assertFound(await db.exe('getEmpleadoById', [employeeId]), `Empleado ${employeeId} no encontrado`);
    if (emp.status === 'TERMINATED') {
      throw new BusinessRuleError('No se puede registrar asistencia a un empleado egresado');
    }
    return emp;
  }
}

module.exports = Asistencia;
