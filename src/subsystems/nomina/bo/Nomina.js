'use strict';
const db = require('../../db/DBComponent');
const logger = require('../../../core/Logger');
const auditLogger = require('../../../core/AuditLogger');
const { assertFound, ConflictError, ForbiddenError, ValidationError, BusinessRuleError } = require('../../../core/Errors');
const { fetchAndStoreOfficialRate, registerManualRate, convertToUsd, convertUsdToVes } = require('../../../core/BcvRateService');
const { countMondays, calculateEmployeePayroll } = require('../calculators/PayrollCalculator');
const {
  round2,
  todayIsoDate,
  isEmployeeRole,
  requireOwnEmployeeId,
  getScopedCompanyId,
  resolveScopedCompanyId,
  assertCompanyScope,
  requireObject,
  optionalText,
  requirePositiveInt,
  optionalPositiveInt,
  requireNumber,
  requireEnum,
  optionalEnum,
  optionalBoolean,
  requireIsoDate,
  optionalIsoDate,
  assertDateRange,
} = require('../../../core/Validator');

const PAY_FREQUENCIES = ['WEEKLY', 'BIWEEKLY', 'MONTHLY'];
const PERIOD_STATUSES = ['OPEN', 'CALCULATED', 'APPROVED', 'PAID', 'CLOSED'];
const CURRENCIES = ['USD', 'VES', 'EUR'];

const ALLOWED_TRANSITIONS = {
  CALCULATED: ['APPROVED'],
  APPROVED: ['PAID'],
  PAID: ['CLOSED'],
};

// Gestiona períodos, novedades, cálculo en USD, pago en VES con tasa BCV y recibos (tx 50-60)
class Nomina {
  // Lista períodos de nómina con totales de la última corrida en USD y VES
  async listarPeriodos(dto = {}, context = {}) {
    const data = requireObject(dto);

    const companyId = resolveScopedCompanyId(context, optionalPositiveInt(data.companyId, 'companyId'));
    const frequency = optionalEnum(data.frequency, PAY_FREQUENCIES, 'frequency');
    const status = optionalEnum(data.status, PERIOD_STATUSES, 'status');

    const rows = await db.exe('listarPeriodos', [companyId, frequency, status]);
    return rows.map((row) => ({
      ...row,
      totalNetVes: convertUsdToVes(row.totalNetUsd, row.exchangeRate),
    }));
  }

  // Crea un período de nómina validando no solapamiento y calculando los lunes del rango
  async crearPeriodo(dto = {}, context = {}) {
    const data = requireObject(dto);

    const companyId = resolveScopedCompanyId(context, requirePositiveInt(data.companyId, 'companyId'));
    assertFound(await db.exe('getEmpresaById', [companyId]), `Empresa ${companyId} no encontrada`);

    const frequency = requireEnum(data.frequency, PAY_FREQUENCIES, 'frequency');
    const periodStart = requireIsoDate(data.periodStart, 'Fecha inicio');
    const periodEnd = requireIsoDate(data.periodEnd, 'Fecha fin');
    assertDateRange(periodStart, periodEnd, 'Fecha inicio', 'Fecha fin');

    const payDate = data.payDate !== undefined
      ? requireIsoDate(data.payDate, 'Fecha de pago')
      : periodEnd;
    assertDateRange(periodStart, payDate, 'Fecha inicio', 'Fecha de pago');

    const overlap = await db.exe('verificarPeriodoSolapado', [companyId, frequency, periodStart, periodEnd]);
    if (overlap[0]) {
      throw new ConflictError(
        `Ya existe un período ${frequency} que se solapa (${overlap[0].periodStart} al ${overlap[0].periodEnd})`
      );
    }

    const mondaysCount = countMondays(periodStart, periodEnd);
    const rows = await db.exe('crearPeriodo', [
      companyId, frequency, periodStart, periodEnd, payDate, mondaysCount,
    ]);
    const created = rows[0];

    await auditLogger.log({
      tableName: 'payroll_period',
      rowId: created.id,
      action: 'INSERT',
      newData: created,
      actor: context.username || 'system',
    });

    return created;
  }

  // Lista novedades puntuales filtradas por período o empleado
  async listarNovedades(dto = {}, context = {}) {
    const data = requireObject(dto);

    const periodId = optionalPositiveInt(data.periodId, 'periodId');
    const employeeId = optionalPositiveInt(data.employeeId, 'employeeId');
    const scopedCompanyId = getScopedCompanyId(context);

    if (periodId && scopedCompanyId !== null) {
      const period = assertFound(await db.exe('getPeriodoById', [periodId]), `Período ${periodId} no encontrado`);
      assertCompanyScope(context, period.companyId);
    }

    return db.exe('listarNovedades', [periodId, employeeId, scopedCompanyId]);
  }

  // Registra una novedad puntual sobre un período abierto o calculado
  async registrarNovedad(dto = {}, context = {}) {
    const data = requireObject(dto);

    const periodId = requirePositiveInt(data.periodId, 'periodId');
    const employeeId = requirePositiveInt(data.employeeId, 'employeeId');
    const conceptId = requirePositiveInt(data.conceptId, 'conceptId');

    const period = assertFound(await db.exe('getPeriodoById', [periodId]), `Período ${periodId} no encontrado`);
    assertCompanyScope(context, period.companyId);
    if (!['OPEN', 'CALCULATED'].includes(period.status)) {
      throw new BusinessRuleError(`No se pueden agregar novedades a un período en estado ${period.status}`);
    }

    const emp = assertFound(await db.exe('getEmpleadoById', [employeeId]), `Empleado ${employeeId} no encontrado`);
    if (emp.companyId !== period.companyId) {
      throw new ValidationError('El empleado no pertenece a la empresa del período');
    }

    const concept = assertFound(await db.exe('getConceptoById', [conceptId]), `Concepto ${conceptId} no encontrado`);
    if (!concept.active) {
      throw new BusinessRuleError(`El concepto ${concept.code} está inactivo`);
    }
    if (concept.kind === 'EMPLOYER_CONTRIBUTION' || !['BONUS', 'OPTIONAL_DEDUCTION', 'OTHER'].includes(concept.category)) {
      throw new BusinessRuleError(
        `El concepto ${concept.code} (${concept.category}) es calculado automáticamente y no puede registrarse como novedad manual`
      );
    }

    const amount = requireNumber(data.amount, 'Monto', { min: 0.01, allowZero: false });
    const currency = optionalEnum(data.currency, CURRENCIES, 'currency') || 'USD';
    const reason = optionalText(data.reason, 'Motivo', { min: 1, max: 250 });

    const rows = await db.exe('registrarNovedad', [
      periodId, employeeId, conceptId, amount, currency, reason,
    ]);
    const created = rows[0];

    await auditLogger.log({
      tableName: 'payroll_novelty',
      rowId: created.id,
      action: 'INSERT',
      newData: created,
      actor: context.username || 'system',
    });

    return created;
  }

  // Ejecuta una corrida de pre-nómina en USD (n veces mientras el período está OPEN o CALCULATED)
  async calcular(dto = {}, context = {}) {
    const data = requireObject(dto);

    const periodId = requirePositiveInt(data.periodId, 'periodId');
    const period = assertFound(await db.exe('getPeriodoById', [periodId]), `Período ${periodId} no encontrado`);
    assertCompanyScope(context, period.companyId);
    if (!['OPEN', 'CALCULATED'].includes(period.status)) {
      throw new BusinessRuleError(
        `El período ${periodId} ya está ${period.status} y no admite nuevas corridas`
      );
    }

    const employees = await db.exe('listarEmpleadosElegiblesNomina', [
      period.companyId, period.frequency, period.periodStart, period.periodEnd,
    ]);
    if (employees.length === 0) {
      throw new BusinessRuleError(
        `No hay empleados activos con frecuencia ${period.frequency} vigentes para este período`
      );
    }

    // Obtiene tasa BCV (API como máximo 1 vez al día si ya existe o no cambió en BD)
    const rates = await fetchAndStoreOfficialRate();

    return db.withTransaction(async (txDb) => {
      const [
        params,
        legalRules,
        concepts,
        timeEntries,
        overtimeEntries,
        employeeConcepts,
        novelties,
        loanInstallments,
        nextRunRows,
      ] = await Promise.all([
        txDb.exe('listarParametrosVigentesFecha', [period.periodEnd]),
        txDb.exe('listarReglasLeyVigentesFecha', [period.periodEnd]),
        txDb.exe('listarConceptos', [null, null, true, null]),
        txDb.exe('listarHorasPeriodoEmpresa', [period.companyId, period.periodStart, period.periodEnd]),
        txDb.exe('listarHorasExtraPendientesPeriodo', [period.companyId, period.periodStart, period.periodEnd]),
        txDb.exe('listarConceptosEmpleadosVigentesPeriodo', [period.companyId, period.periodStart, period.periodEnd]),
        txDb.exe('listarNovedades', [periodId, null, period.companyId]),
        txDb.exe('listarCuotasPendientesHastaFecha', [period.companyId, period.periodEnd]),
        txDb.exe('getSiguienteNumeroCorrida', [periodId]),
      ]);

      const nextRunNumber = nextRunRows[0].nextRunNumber;
      const runRows = await txDb.exe('crearCorridaNomina', [
        periodId, nextRunNumber, rates.usdToVes, context.username || 'system',
      ]);
      const run = runRows[0];

      const { conceptsByCode, conceptsByCategory } = indexConcepts(concepts);
      const minWageParam = params.find((p) => p.code === 'MIN_WAGE');
      const minWageUsd = minWageParam
        ? convertToUsd(minWageParam.value, minWageParam.currency || 'USD', rates)
        : 0;

      const timeByEmp = groupBy(timeEntries, 'employeeId');
      const otByEmp = groupBy(overtimeEntries, 'employeeId');
      const ecByEmp = groupBy(employeeConcepts, 'employeeId');
      const novByEmp = groupBy(novelties, 'employeeId');
      const loanByEmp = groupBy(loanInstallments, 'employeeId');

      const receipts = [];
      const warnings = [];
      let totalNetUsd = 0;
      let totalEarningsUsd = 0;
      let totalDeductionsUsd = 0;

      for (const emp of employees) {
        const terms = {
          id: emp.termsId,
          salaryType: emp.salaryType,
          salaryAmount: emp.salaryAmount,
          currency: emp.termsCurrency,
          payFrequency: emp.payFrequency,
          shift: emp.shift,
          weeklyHours: emp.weeklyHours,
          dailyHours: emp.dailyHours,
        };

        const calc = calculateEmployeePayroll({
          employee: emp,
          terms,
          period,
          rates,
          minWageUsd,
          conceptsByCode,
          conceptsByCategory,
          legalRules,
          islrRate: emp.islrRate,
          employeeConcepts: ecByEmp.get(emp.id) || [],
          timeEntries: timeByEmp.get(emp.id) || [],
          overtimeEntries: otByEmp.get(emp.id) || [],
          novelties: novByEmp.get(emp.id) || [],
          loanInstallments: loanByEmp.get(emp.id) || [],
        });

        if (calc.warnings.length > 0) {
          warnings.push(...calc.warnings);
          for (const w of calc.warnings) {
            logger.warn('Advertencia en corrida de pre-nómina', { periodId, runId: run.id, ...w });
          }
        }

        const recRows = await txDb.exe('crearReciboNomina', [
          run.id,
          calc.employeeId,
          calc.termsId,
          calc.currency,
          calc.totalEarnings,
          calc.totalDeductions,
          calc.netPay,
          calc.employerCost,
          calc.bankAccountId,
        ]);
        const receipt = recRows[0];

        for (const line of calc.lines) {
          await txDb.exe('crearLineaReciboNomina', [
            receipt.id,
            line.conceptId,
            line.description,
            line.quantity,
            line.baseAmount,
            line.rate,
            line.amount,
            line.loanInstallmentId || null,
            line.employeeConceptId || null,
            line.overtimeEntryId || null,
          ]);
        }

        totalEarningsUsd = round2(totalEarningsUsd + receipt.totalEarnings);
        totalDeductionsUsd = round2(totalDeductionsUsd + receipt.totalDeductions);
        totalNetUsd = round2(totalNetUsd + receipt.netPay);
        receipts.push({
          ...receipt,
          netPayVes: convertUsdToVes(receipt.netPay, rates.usdToVes),
        });
      }

      let updatedPeriod = period;
      if (period.status === 'OPEN') {
        updatedPeriod = (await txDb.exe('actualizarEstadoPeriodo', [periodId, 'CALCULATED']))[0];
      }

      await auditLogger.log({
        tableName: 'payroll_run',
        rowId: run.id,
        action: 'INSERT',
        newData: { periodId, runNumber: run.runNumber, receiptsCount: receipts.length, totalNetUsd, warningsCount: warnings.length },
        actor: context.username || 'system',
      }, txDb);

      return {
        mode: 'PRE_NOMINA',
        period: updatedPeriod,
        run,
        exchangeRateUsdToVes: rates.usdToVes,
        receiptsCount: receipts.length,
        totalsUsd: {
          totalEarnings: totalEarningsUsd,
          totalDeductions: totalDeductionsUsd,
          netPay: totalNetUsd,
        },
        totalsVes: {
          totalEarnings: convertUsdToVes(totalEarningsUsd, rates.usdToVes),
          totalDeductions: convertUsdToVes(totalDeductionsUsd, rates.usdToVes),
          netPay: convertUsdToVes(totalNetUsd, rates.usdToVes),
        },
        warnings,
        receipts,
      };
    });
  }

  // Avanza el ciclo del período (APPROVED -> PAID -> CLOSED) y consolida el pago en VES
  async cambiarEstadoPeriodo(dto = {}, context = {}) {
    const data = requireObject(dto);

    const periodId = requirePositiveInt(data.periodId ?? data.id, 'periodId');
    const targetStatus = requireEnum(data.status, PERIOD_STATUSES, 'status');
    const period = assertFound(await db.exe('getPeriodoById', [periodId]), `Período ${periodId} no encontrado`);
    assertCompanyScope(context, period.companyId);

    const allowedNext = ALLOWED_TRANSITIONS[period.status] || [];
    if (!allowedNext.includes(targetStatus)) {
      throw new BusinessRuleError(`Transición inválida de ${period.status} a ${targetStatus}`);
    }

    const latestRunRows = await db.exe('getUltimaCorridaPeriodo', [periodId]);
    const latestRun = latestRunRows[0];
    if (!latestRun) {
      throw new BusinessRuleError('El período no tiene ninguna corrida calculada');
    }

    if (targetStatus === 'APPROVED') {
      const negativeReceipts = await db.exe('getRecibosNegativosCorrida', [latestRun.id]);
      if (negativeReceipts.length > 0) {
        const names = negativeReceipts.map((r) => `${r.firstName} ${r.lastName} (${r.netPay} USD)`).join(', ');
        throw new BusinessRuleError(`No se puede aprobar el período con recibos negativos: ${names}`);
      }
    }

    let paymentRates = null;
    if (targetStatus === 'PAID') {
      paymentRates = await fetchAndStoreOfficialRate();
    }

    return db.withTransaction(async (txDb) => {
      let runResult = latestRun;

      if (targetStatus === 'APPROVED') {
        runResult = (await txDb.exe('aprobarCorridaNomina', [latestRun.id]))[0];
        await txDb.exe('vincularHorasExtraACorrida', [latestRun.id]);
      } else if (targetStatus === 'PAID') {
        runResult = (await txDb.exe('actualizarTasaCorrida', [latestRun.id, paymentRates.usdToVes]))[0];
        await txDb.exe('marcarRecibosPagadosCorrida', [latestRun.id]);
        await txDb.exe('marcarCuotasDeducidasCorrida', [latestRun.id]);
        await txDb.exe('cerrarPrestamosSaldados', []);
      }

      const updatedPeriod = (await txDb.exe('actualizarEstadoPeriodo', [periodId, targetStatus]))[0];

      await auditLogger.log({
        tableName: 'payroll_period',
        rowId: periodId,
        action: 'UPDATE',
        oldData: { status: period.status },
        newData: { status: updatedPeriod.status, runId: runResult.id, exchangeRate: runResult.exchangeRate },
        actor: context.username || 'system',
      }, txDb);

      return {
        period: updatedPeriod,
        run: runResult,
      };
    });
  }

  // Lista recibos en USD junto a su equivalente en VES (restringido al empleado si es EMPLOYEE)
  async listarRecibos(dto = {}, context = {}) {
    const data = requireObject(dto);

    let companyId = optionalPositiveInt(data.companyId, 'companyId');
    const periodId = optionalPositiveInt(data.periodId, 'periodId');
    const runId = optionalPositiveInt(data.runId, 'runId');
    let employeeId = optionalPositiveInt(data.employeeId, 'employeeId');
    let onlyApproved = false;

    if (isEmployeeRole(context)) {
      employeeId = requireOwnEmployeeId(context);
      companyId = null;
      onlyApproved = true;
    } else {
      companyId = resolveScopedCompanyId(context, companyId);
    }

    const rows = await db.exe('listarRecibos', [companyId, periodId, runId, employeeId, onlyApproved]);
    return rows.map((row) => ({
      ...row,
      totalEarningsVes: convertUsdToVes(row.totalEarnings, row.exchangeRate),
      totalDeductionsVes: convertUsdToVes(row.totalDeductions, row.exchangeRate),
      netPayVes: convertUsdToVes(row.netPay, row.exchangeRate),
      employerCostVes: convertUsdToVes(row.employerCost, row.exchangeRate),
    }));
  }

  // Obtiene el detalle de un recibo en USD y VES validando propiedad para EMPLOYEE
  async obtenerRecibo(dto = {}, context = {}) {
    const data = requireObject(dto);

    const receiptId = requirePositiveInt(data.receiptId ?? data.id, 'receiptId');
    const receipt = assertFound(await db.exe('getReciboById', [receiptId]), `Recibo ${receiptId} no encontrado`);

    const employeeMode = isEmployeeRole(context);
    if (employeeMode) {
      const ownId = requireOwnEmployeeId(context);
      if (receipt.employeeId !== ownId) {
        throw new ForbiddenError('No tiene permiso para consultar recibos de otro empleado');
      }
      if (!['APPROVED', 'PAID', 'CLOSED'].includes(receipt.periodStatus)) {
        throw new ForbiddenError('Este recibo corresponde a una pre-nómina aún no aprobada');
      }
    } else {
      assertCompanyScope(context, receipt.companyId);
    }

    const lines = await db.exe('listarLineasRecibo', [receiptId]);
    const visibleLines = employeeMode
      ? lines.filter((line) => line.kind !== 'EMPLOYER_CONTRIBUTION')
      : lines;
    const mappedLines = visibleLines.map((line) => ({
      ...line,
      amountVes: convertUsdToVes(line.amount, receipt.exchangeRate),
    }));

    return {
      ...receipt,
      totalEarningsVes: convertUsdToVes(receipt.totalEarnings, receipt.exchangeRate),
      totalDeductionsVes: convertUsdToVes(receipt.totalDeductions, receipt.exchangeRate),
      netPayVes: convertUsdToVes(receipt.netPay, receipt.exchangeRate),
      employerCostVes: convertUsdToVes(receipt.employerCost, receipt.exchangeRate),
      lines: mappedLines,
    };
  }

  // Retorna métricas del dashboard adaptadas al perfil activo y empresa opcional
  async resumenDashboard(dto = {}, context = {}) {
    const data = requireObject(dto);

    if (isEmployeeRole(context)) {
      const ownId = requireOwnEmployeeId(context);
      const [statsRows, lastReceipts] = await Promise.all([
        db.exe('resumenDashboardEmpleado', [ownId]),
        db.exe('listarRecibos', [null, null, null, ownId, true]),
      ]);
      const stats = statsRows[0];
      const latest = lastReceipts[0] || null;
      return {
        scope: 'EMPLOYEE',
        ...stats,
        pendingLoanVes: convertUsdToVes(stats.pendingLoanUsd, stats.latestBcvRate),
        latestReceipt: latest
          ? { ...latest, netPayVes: convertUsdToVes(latest.netPay, latest.exchangeRate) }
          : null,
      };
    }

    const companyId = resolveScopedCompanyId(context, optionalPositiveInt(data.companyId, 'companyId'));
    const [adminRows, latestRunRows] = await Promise.all([
      db.exe('resumenDashboardAdmin', [companyId]),
      db.exe('resumenUltimaCorridaAdmin', [companyId]),
    ]);
    const stats = adminRows[0];
    const latestRun = latestRunRows[0] || null;

    return {
      scope: 'MANAGEMENT',
      companyId,
      ...stats,
      latestRun: latestRun
        ? { ...latestRun, totalNetVes: convertUsdToVes(latestRun.totalNetUsd, latestRun.exchangeRate) }
        : null,
    };
  }

  // Lista el historial de tasas BCV guardadas en exchange_rate
  async listarTasasBCV(dto = {}, context = {}) {
    const data = requireObject(dto);

    const fromCcy = optionalEnum(data.fromCcy, ['USD', 'EUR'], 'fromCcy');
    const limit = data.limit !== undefined ? requirePositiveInt(data.limit, 'limit') : 50;
    const sync = optionalBoolean(data.sync, 'sync');

    if (sync) {
      const syncResult = await fetchAndStoreOfficialRate();
      await this._auditRateSync(syncResult, context.username || 'system');
    }
    return db.exe('listarTasasBCV', [fromCcy, limit]);
  }

  // Registra una tasa BCV manualmente (si se envía rate) o sincroniza desde la API oficial del BCV
  async registrarTasaBCV(dto = {}, context = {}) {
    const data = requireObject(dto);

    if (data.rate !== undefined && data.rate !== null && data.rate !== '') {
      const rate = requireNumber(data.rate, 'Tasa BCV', { min: 0.000001, allowZero: false });
      const rateDate = optionalIsoDate(data.rateDate, 'Fecha de tasa') || todayIsoDate();
      const fromCcy = optionalEnum(data.fromCcy, ['USD', 'EUR'], 'fromCcy') || 'USD';
      const toCcy = optionalEnum(data.toCcy, ['VES'], 'toCcy') || 'VES';
      const source = (optionalText(data.source, 'Fuente', { min: 2, max: 40 }) || 'BCV').toUpperCase();

      const saved = await registerManualRate({ rateDate, fromCcy, toCcy, rate, source });
      await auditLogger.log({
        tableName: 'exchange_rate',
        rowId: saved.record.id,
        action: saved.action,
        newData: saved.record,
        actor: context.username || 'system',
      });
      return saved;
    }

    const force = optionalBoolean(data.force, 'force') ?? true;
    const result = await fetchAndStoreOfficialRate(null, { force });
    await this._auditRateSync(result, context.username || 'system');
    return result;
  }

  // Registra auditoría cuando una sincronización BCV inserta o actualiza tasas en BD
  async _auditRateSync(result, actor) {
    if (!result?.changed) return;
    if (result.usdAction && result.usdRecord) {
      await auditLogger.log({
        tableName: 'exchange_rate',
        rowId: result.usdRecord.id,
        action: result.usdAction,
        newData: result.usdRecord,
        actor,
      });
    }
    if (result.eurAction && result.eurRecord) {
      await auditLogger.log({
        tableName: 'exchange_rate',
        rowId: result.eurRecord.id,
        action: result.eurAction,
        newData: result.eurRecord,
        actor,
      });
    }
  }
}

// Indexa conceptos activos por código y por categoría para búsqueda rápida
function indexConcepts(concepts) {
  const conceptsByCode = new Map();
  const conceptsByCategory = new Map();
  for (const c of concepts) {
    conceptsByCode.set(c.code, c);
    if (!conceptsByCategory.has(c.category)) {
      conceptsByCategory.set(c.category, c);
    }
  }
  return { conceptsByCode, conceptsByCategory };
}

// Agrupa un arreglo de registros por una llave entera
function groupBy(items, key) {
  const map = new Map();
  for (const item of items) {
    const id = item[key];
    if (!map.has(id)) map.set(id, []);
    map.get(id).push(item);
  }
  return map;
}

module.exports = Nomina;
