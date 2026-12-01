'use strict';
const db = require('../../db/DBComponent');
const auditLogger = require('../../../core/AuditLogger');
const { assertFound, ForbiddenError, ValidationError, BusinessRuleError } = require('../../../core/Errors');
const {
  round2,
  todayIsoDate,
  isEmployeeRole,
  requireOwnEmployeeId,
  resolveScopedCompanyId,
  assertCompanyScope,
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

// Gestiona préstamos a empleados y su cronograma transaccional de cuotas (tx 40-44)
class Prestamo {
  // Lista préstamos (si el perfil activo es EMPLOYEE restringe a sus propios préstamos)
  async listar(dto = {}, context = {}) {
    const data = requireObject(dto);

    let companyId = optionalPositiveInt(data.companyId, 'companyId');
    let employeeId = optionalPositiveInt(data.employeeId, 'employeeId');
    const status = optionalEnum(data.status, LOAN_STATUSES, 'status');

    if (isEmployeeRole(context)) {
      employeeId = requireOwnEmployeeId(context);
      companyId = null;
    } else {
      companyId = resolveScopedCompanyId(context, companyId);
    }

    return db.exe('listarPrestamos', [companyId, employeeId, status]);
  }

  // Obtiene las cuotas de un préstamo validando propiedad si es EMPLOYEE
  async obtenerCuotas(dto = {}, context = {}) {
    const data = requireObject(dto);

    const loanId = requirePositiveInt(data.loanId ?? data.id, 'loanId');
    const loan = assertFound(await db.exe('getPrestamoById', [loanId]), `Préstamo ${loanId} no encontrado`);

    if (isEmployeeRole(context)) {
      const ownId = requireOwnEmployeeId(context);
      if (loan.employeeId !== ownId) {
        throw new ForbiddenError('No tiene permiso para consultar cuotas de otro empleado');
      }
    } else {
      assertCompanyScope(context, loan.companyId);
    }

    const installments = await db.exe('listarCuotasPrestamo', [loanId]);
    return { loan, installments };
  }

  // Crea un préstamo y genera sus cuotas en lote dentro de una transacción
  async crear(dto = {}, context = {}) {
    const data = requireObject(dto);

    const employeeId = requirePositiveInt(data.employeeId, 'employeeId');
    const emp = assertFound(await db.exe('getEmpleadoById', [employeeId]), `Empleado ${employeeId} no encontrado`);
    assertCompanyScope(context, emp.companyId);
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

      const seqs = schedule.map((item) => item.seq);
      const dueDates = schedule.map((item) => item.dueDate);
      const amounts = schedule.map((item) => item.amount);
      const installments = await txDb.exe('crearCuotasPrestamoLote', [loan.id, seqs, dueDates, amounts]);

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
  async cancelar(dto = {}, context = {}) {
    const data = requireObject(dto);

    const id = requirePositiveInt(data.id ?? data.loanId, 'id');
    const prev = assertFound(await db.exe('getPrestamoById', [id]), `Préstamo ${id} no encontrado`);
    assertCompanyScope(context, prev.companyId);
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

  // Marca una cuota pendiente como SKIPPED y la reprograma al final para asegurar el descuento completo
  async saltarCuota(dto = {}, context = {}) {
    const data = requireObject(dto);

    const id = requirePositiveInt(data.installmentId ?? data.id, 'installmentId');
    const prev = assertFound(await db.exe('getCuotaPrestamoById', [id]), `Cuota ${id} no encontrada`);
    assertCompanyScope(context, prev.companyId);
    if (prev.loanStatus !== 'ACTIVE') {
      throw new BusinessRuleError(`El préstamo ${prev.loanId} no está activo (estado: ${prev.loanStatus})`);
    }
    if (prev.status !== 'PENDING') {
      throw new BusinessRuleError(`Solo se pueden saltar cuotas pendientes (estado actual: ${prev.status})`);
    }

    const termRows = await db.exe('getFrecuenciaActivaEmpleado', [prev.employeeId]);
    const frequency = termRows[0]?.payFrequency || 'BIWEEKLY';

    return db.withTransaction(async (txDb) => {
      const skipped = (await txDb.exe('saltarCuotaPrestamo', [id]))[0];
      const last = (await txDb.exe('getUltimaCuotaPrestamo', [prev.loanId]))[0];
      const nextSeq = (last ? last.seq : prev.seq) + 1;
      const baseDue = last ? last.dueDate : prev.dueDate;
      const nextDueDate = nextScheduleDate(baseDue, frequency);

      const rescheduled = (await txDb.exe('crearCuotaPrestamo', [
        prev.loanId, nextSeq, nextDueDate, prev.amount,
      ]))[0];

      await auditLogger.log({
        tableName: 'loan_installment',
        rowId: id,
        action: 'UPDATE',
        oldData: { status: prev.status },
        newData: { status: skipped.status, rescheduledInstallment: rescheduled },
        actor: context.username || 'system',
      }, txDb);

      return { skipped, rescheduled };
    });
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
  let currentDue = firstDeduction;

  for (let i = 1; i <= installmentsN; i++) {
    if (i > 1) {
      currentDue = nextScheduleDate(currentDue, frequency);
    }
    const amount = i === installmentsN ? round2(totalPayable - accumulated) : baseAmount;
    accumulated = round2(accumulated + amount);
    schedule.push({
      seq: i,
      dueDate: currentDue,
      amount,
    });
  }
  return schedule;
}

// Avanza exactamente un período desde una fecha de vencimiento sin deriva quincenal
function nextScheduleDate(isoDate, frequency) {
  const [y, m, d] = isoDate.split('-').map(Number);

  if (frequency === 'MONTHLY') {
    const dt = new Date(Date.UTC(y, m, 1));
    const targetYear = dt.getUTCFullYear();
    const targetMonth = dt.getUTCMonth() + 1;
    const lastDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
    return new Date(Date.UTC(targetYear, targetMonth - 1, Math.min(d, lastDay))).toISOString().slice(0, 10);
  }

  if (frequency === 'WEEKLY') {
    return new Date(Date.UTC(y, m - 1, d + 7)).toISOString().slice(0, 10);
  }

  // Para quincenal (BIWEEKLY), conserva cortes 15 y fin de mes (30 o último día de febrero)
  const lastDayCurrent = new Date(Date.UTC(y, m, 0)).getUTCDate();
  if (d === 15) {
    const endDay = Math.min(30, lastDayCurrent);
    return new Date(Date.UTC(y, m - 1, endDay)).toISOString().slice(0, 10);
  }
  if (d >= 28 || d === lastDayCurrent) {
    return new Date(Date.UTC(y, m, 15)).toISOString().slice(0, 10);
  }
  return new Date(Date.UTC(y, m - 1, d + 15)).toISOString().slice(0, 10);
}

module.exports = Prestamo;
