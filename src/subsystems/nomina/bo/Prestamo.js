'use strict';
const db = require('../../db/DBComponent');
const auditLogger = require('../../../core/AuditLogger');
const { NotFoundError, ForbiddenError, ValidationError, BusinessRuleError } = require('../../../core/Errors');
const {
  unwrapDto,
  todayIsoDate,
  requireObject,
  optionalText,
  requirePositiveInt,
  optionalPositiveInt,
  requireNumber,
  optionalNumber,
  optionalEnum,
  requireIsoDate,
  optionalIsoDate,
  assertDateRange,
} = require('../../../core/Validator');

const LOAN_STATUSES = ['ACTIVE', 'PAID_OFF', 'CANCELLED'];
const CURRENCIES = ['USD', 'VES', 'EUR'];
const PAY_FREQUENCIES = ['WEEKLY', 'BIWEEKLY', 'MONTHLY'];

// Gestiona préstamos a empleados y su cronograma transaccional de cuotas
class Prestamo {
  // Lista préstamos (si el perfil activo es EMPLOYEE restringe a sus propios préstamos)
  async listar(rawDto = {}, rawContext = {}) {
    const { dto, context } = unwrapDto(rawDto, rawContext);
    const data = requireObject(dto);

    const companyId = optionalPositiveInt(data.companyId, 'companyId');
    let employeeId = optionalPositiveInt(data.employeeId, 'employeeId');
    const status = optionalEnum(data.status, LOAN_STATUSES, 'status');

    if (this._isEmployeeRole(context)) {
      employeeId = this._requireOwnEmployeeId(context);
    }

    return db.exe('listarPrestamos', [companyId, employeeId, status]);
  }

  // Obtiene las cuotas de un préstamo validando propiedad si es EMPLOYEE
  async obtenerCuotas(rawDto = {}, rawContext = {}) {
    const { dto, context } = unwrapDto(rawDto, rawContext);
    const data = requireObject(dto);

    const loanId = requirePositiveInt(data.loanId ?? data.id, 'loanId');
    const loanRows = await db.exe('getPrestamoById', [loanId]);
    const loan = loanRows[0];
    if (!loan) {
      throw new NotFoundError(`Préstamo ${loanId} no encontrado`);
    }

    if (this._isEmployeeRole(context)) {
      const ownId = this._requireOwnEmployeeId(context);
      if (loan.employeeId !== ownId) {
        throw new ForbiddenError('No tiene permiso para consultar cuotas de otro empleado');
      }
    }

    const installments = await db.exe('listarCuotasPrestamo', [loanId]);
    return { loan, installments };
  }

  // Crea un préstamo y genera sus cuotas automáticamente dentro de una transacción
  async crear(rawDto = {}, rawContext = {}) {
    const { dto, context } = unwrapDto(rawDto, rawContext);
    const data = requireObject(dto);

    const employeeId = requirePositiveInt(data.employeeId, 'employeeId');
    const empRows = await db.exe('getEmpleadoById', [employeeId]);
    const emp = empRows[0];
    if (!emp) {
      throw new NotFoundError(`Empleado ${employeeId} no encontrado`);
    }
    if (emp.status === 'TERMINATED') {
      throw new BusinessRuleError('No se puede otorgar un préstamo a un empleado egresado');
    }

    const principal = requireNumber(data.principal, 'Monto del préstamo', { min: 0.01, allowZero: false });
    const currency = optionalEnum(data.currency, CURRENCIES, 'currency') || 'USD';
    const interestRate = optionalNumber(data.interestRate, 'Tasa de interés (0 a 1)', { min: 0, max: 1 }) ?? 0;
    const installmentsN = requirePositiveInt(data.installmentsN, 'Número de cuotas');
    if (installmentsN > 120) {
      throw new ValidationError('El número de cuotas no puede superar 120');
    }

    const grantedOn = optionalIsoDate(data.grantedOn, 'Fecha de otorgamiento') || todayIsoDate();
    const firstDeduction = requireIsoDate(data.firstDeduction, 'Fecha de primera cuota');
    assertDateRange(grantedOn, firstDeduction, 'Fecha de otorgamiento', 'Fecha de primera cuota');
    const notes = optionalText(data.notes, 'Notas', { min: 1, max: 300 });

    let frequency = optionalEnum(data.frequency, PAY_FREQUENCIES, 'frequency');
    if (!frequency) {
      const termRows = await db.exe('getFrecuenciaActivaEmpleado', [employeeId]);
      frequency = termRows[0]?.payFrequency || 'BIWEEKLY';
    }

    const schedule = buildInstallmentSchedule({
      principal,
      interestRate,
      installmentsN,
      firstDeduction,
      frequency,
    });

    return db.withTransaction(async (txDb) => {
      const loanRows = await txDb.exe('crearPrestamo', [
        employeeId, principal, currency, interestRate,
        installmentsN, grantedOn, firstDeduction, notes,
      ]);
      const loan = loanRows[0];

      const installments = [];
      for (const item of schedule) {
        const instRows = await txDb.exe('crearCuotaPrestamo', [
          loan.id, item.seq, item.dueDate, item.amount,
        ]);
        installments.push(instRows[0]);
      }

      await auditLogger.log({
        tableName: 'loan',
        rowId: loan.id,
        action: 'INSERT',
        newData: { ...loan, installmentsCount: installments.length },
        actor: context.username || 'system',
      }, txDb);

      return { ...loan, installments };
    });
  }

  // Cancela un préstamo activo y todas sus cuotas aún pendientes
  async cancelar(rawDto = {}, rawContext = {}) {
    const { dto, context } = unwrapDto(rawDto, rawContext);
    const data = requireObject(dto);

    const id = requirePositiveInt(data.id ?? data.loanId, 'id');
    const prevRows = await db.exe('getPrestamoById', [id]);
    const prev = prevRows[0];
    if (!prev) {
      throw new NotFoundError(`Préstamo ${id} no encontrado`);
    }
    if (prev.status !== 'ACTIVE') {
      throw new BusinessRuleError(`Solo se pueden cancelar préstamos activos (estado actual: ${prev.status})`);
    }
    const notes = optionalText(data.notes, 'Motivo de cancelación', { min: 1, max: 300 });

    return db.withTransaction(async (txDb) => {
      const rows = await txDb.exe('cancelarPrestamo', [id, notes]);
      const updated = rows[0];
      await txDb.exe('cancelarCuotasPendientes', [id]);

      await auditLogger.log({
        tableName: 'loan',
        rowId: id,
        action: 'UPDATE',
        oldData: prev,
        newData: updated,
        actor: context.username || 'system',
      }, txDb);

      return updated;
    });
  }

  // Marca una cuota pendiente como SKIPPED para omitirla en el próximo cobro
  async saltarCuota(rawDto = {}, rawContext = {}) {
    const { dto, context } = unwrapDto(rawDto, rawContext);
    const data = requireObject(dto);

    const id = requirePositiveInt(data.installmentId ?? data.id, 'installmentId');
    const prevRows = await db.exe('getCuotaPrestamoById', [id]);
    const prev = prevRows[0];
    if (!prev) {
      throw new NotFoundError(`Cuota ${id} no encontrada`);
    }
    if (prev.loanStatus !== 'ACTIVE') {
      throw new BusinessRuleError(`El préstamo ${prev.loanId} no está activo (estado: ${prev.loanStatus})`);
    }
    if (prev.status !== 'PENDING') {
      throw new BusinessRuleError(`Solo se pueden saltar cuotas pendientes (estado actual: ${prev.status})`);
    }

    const rows = await db.exe('saltarCuotaPrestamo', [id]);
    const updated = rows[0];

    await auditLogger.log({
      tableName: 'loan_installment',
      rowId: id,
      action: 'UPDATE',
      oldData: { status: prev.status },
      newData: { status: updated.status },
      actor: context.username || 'system',
    });

    return updated;
  }

  // Determina si el contexto corresponde exclusivamente al perfil de autoservicio EMPLOYEE
  _isEmployeeRole(context) {
    if (context?.activeProfile?.role) {
      return context.activeProfile.role === 'EMPLOYEE';
    }
    const profiles = Array.isArray(context?.profiles) ? context.profiles : [];
    return profiles.length > 0 && profiles.every((p) => p.role === 'EMPLOYEE');
  }

  // Exige que el usuario EMPLOYEE tenga vinculado su employeeId
  _requireOwnEmployeeId(context) {
    const empId = Number(context?.employeeId ?? context?.activeProfile?.employeeId);
    if (!Number.isInteger(empId) || empId <= 0) {
      throw new ForbiddenError('Su perfil de empleado no está vinculado a un trabajador');
    }
    return empId;
  }
}

// Genera el plan de cuotas con ajuste de centavos en la última cuota
function buildInstallmentSchedule({ principal, interestRate, installmentsN, firstDeduction, frequency }) {
  const totalPayable = round2(principal * (1 + interestRate));
  const baseAmount = Math.floor((totalPayable / installmentsN) * 100) / 100;
  if (baseAmount <= 0) {
    throw new ValidationError('El monto por cuota debe ser mayor a 0.00');
  }

  const schedule = [];
  let accumulated = 0;
  for (let i = 1; i <= installmentsN; i++) {
    const amount = i === installmentsN ? round2(totalPayable - accumulated) : baseAmount;
    accumulated = round2(accumulated + amount);
    schedule.push({
      seq: i,
      dueDate: addScheduleStep(firstDeduction, i - 1, frequency),
      amount,
    });
  }
  return schedule;
}

// Calcula la fecha de vencimiento sumando pasos según frecuencia de pago
function addScheduleStep(startIso, stepIndex, frequency) {
  if (stepIndex === 0) return startIso;
  const [y, m, d] = startIso.split('-').map(Number);

  if (frequency === 'MONTHLY') {
    const targetMonthIndex = (m - 1) + stepIndex;
    const targetYear = y + Math.floor(targetMonthIndex / 12);
    const targetMonth = (targetMonthIndex % 12) + 1;
    const lastDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
    const dt = new Date(Date.UTC(targetYear, targetMonth - 1, Math.min(d, lastDay)));
    return dt.toISOString().slice(0, 10);
  }

  const daysPerStep = frequency === 'WEEKLY' ? 7 : 15;
  const dt = new Date(Date.UTC(y, m - 1, d + stepIndex * daysPerStep));
  return dt.toISOString().slice(0, 10);
}

// Redondea un número a 2 decimales
function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

module.exports = Prestamo;
