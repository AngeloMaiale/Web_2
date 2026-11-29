'use strict';
const db = require('../../db/DBComponent');
const auditLogger = require('../../../core/AuditLogger');
const { NotFoundError, ValidationError, BusinessRuleError } = require('../../../core/Errors');
const {
  unwrapDto,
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

// Gestiona jornadas trabajadas, tipos de hora extra y aprobación LOTTT
class Asistencia {
  // Lista registros de horas trabajadas con filtros opcionales
  async listarHoras(rawDto = {}, rawContext = {}) {
    const { dto } = unwrapDto(rawDto, rawContext);
    const data = requireObject(dto);

    const companyId = optionalPositiveInt(data.companyId, 'companyId');
    const employeeId = optionalPositiveInt(data.employeeId, 'employeeId');
    const fromDate = optionalIsoDate(data.fromDate, 'Fecha desde');
    const toDate = optionalIsoDate(data.toDate, 'Fecha hasta');
    assertDateRange(fromDate, toDate, 'Fecha desde', 'Fecha hasta');

    return db.exe('listarHoras', [companyId, employeeId, fromDate, toDate]);
  }

  // Registra o actualiza las horas trabajadas de un empleado en una fecha
  async registrarHoras(rawDto = {}, rawContext = {}) {
    const { dto, context } = unwrapDto(rawDto, rawContext);
    const data = requireObject(dto);

    const employeeId = requirePositiveInt(data.employeeId, 'employeeId');
    const emp = await this._requireEmpleadoActivo(employeeId);
    const workDate = requireIsoDate(data.workDate, 'Fecha de trabajo');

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
  async listarTiposExtra(_rawDto = {}, _rawContext = {}) {
    return db.exe('listarTiposExtra', []);
  }

  // Lista solicitudes y aprobaciones de horas extra con filtros opcionales
  async listarHorasExtra(rawDto = {}, rawContext = {}) {
    const { dto } = unwrapDto(rawDto, rawContext);
    const data = requireObject(dto);

    const companyId = optionalPositiveInt(data.companyId, 'companyId');
    const employeeId = optionalPositiveInt(data.employeeId, 'employeeId');
    const fromDate = optionalIsoDate(data.fromDate, 'Fecha desde');
    const toDate = optionalIsoDate(data.toDate, 'Fecha hasta');
    assertDateRange(fromDate, toDate, 'Fecha desde', 'Fecha hasta');
    const approved = optionalBoolean(data.approved, 'approved');

    return db.exe('listarHorasExtra', [companyId, employeeId, fromDate, toDate, approved]);
  }

  // Registra horas extra validando el tope LOTTT de 10h/semana y 100h/año
  async registrarHoraExtra(rawDto = {}, rawContext = {}) {
    const { dto, context } = unwrapDto(rawDto, rawContext);
    const data = requireObject(dto);

    const employeeId = requirePositiveInt(data.employeeId, 'employeeId');
    await this._requireEmpleadoActivo(employeeId);
    const workDate = requireIsoDate(data.workDate, 'Fecha de trabajo');
    const overtimeTypeId = requirePositiveInt(data.overtimeTypeId, 'overtimeTypeId');
    const hours = requireNumber(data.hours, 'Horas extra', { min: 0.25, max: 12, allowZero: false });

    const typeRows = await db.exe('getTipoExtraById', [overtimeTypeId]);
    if (!typeRows[0]) {
      throw new NotFoundError(`Tipo de hora extra ${overtimeTypeId} no encontrado`);
    }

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
  async aprobarHoraExtra(rawDto = {}, rawContext = {}) {
    const { dto, context } = unwrapDto(rawDto, rawContext);
    const data = requireObject(dto);

    const id = requirePositiveInt(data.id, 'id');
    const approve = optionalBoolean(data.approve, 'approve') ?? true;

    const prevRows = await db.exe('getHoraExtraById', [id]);
    const prev = prevRows[0];
    if (!prev) {
      throw new NotFoundError(`Registro de hora extra ${id} no encontrado`);
    }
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
    const rows = await db.exe('getEmpleadoById', [employeeId]);
    const emp = rows[0];
    if (!emp) {
      throw new NotFoundError(`Empleado ${employeeId} no encontrado`);
    }
    if (emp.status === 'TERMINATED') {
      throw new BusinessRuleError('No se puede registrar asistencia a un empleado egresado');
    }
    return emp;
  }
}

module.exports = Asistencia;
