'use strict';
const db = require('../../db/DBComponent');
const auditLogger = require('../../../core/AuditLogger');
const { NotFoundError, ForbiddenError, ValidationError, BusinessRuleError } = require('../../../core/Errors');
const { fetchAndStoreOfficialRate, convertToUsd, convertUsdToVes } = require('../../../core/BcvRateService');
const { round2, countMondays, calculateEmployeePayroll } = require('../calculators/PayrollCalculator');
const {
  unwrapDto,
  isEmployeeRole,
  requireOwnEmployeeId,
  requireObject,
  optionalText,
  requirePositiveInt,
  optionalPositiveInt,
  requireNumber,
  requireEnum,
  optionalEnum,
  optionalBoolean,
  requireIsoDate,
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

// Gestiona períodos, novedades, cálculo en USD, pago en VES con tasa BCV y recibos
class Nomina {
  // Lista períodos de nómina con totales de la última corrida en USD y VES
  async listarPeriodos(rawDto = {}, rawContext = {}) {
    const { dto } = unwrapDto(rawDto, rawContext);
    const data = requireObject(dto);

    const companyId = optionalPositiveInt(data.companyId, 'companyId');
    const frequency = optionalEnum(data.frequency, PAY_FREQUENCIES, 'frequency');
    const status = optionalEnum(data.status, PERIOD_STATUSES, 'status');

    const rows = await db.exe('listarPeriodos', [companyId, frequency, status]);
    return rows.map((row) => ({
      ...row,
      totalNetVes: row.exchangeRate ? convertUsdToVes(row.totalNetUsd, row.exchangeRate) : null,
    }));
  }

  // Crea un período de nómina calculando automáticamente la cantidad de lunes
  async crearPeriodo(rawDto = {}, rawContext = {}) {
    const { dto, context } = unwrapDto(rawDto, rawContext);
    const data = requireObject(dto);

    const companyId = requirePositiveInt(data.companyId, 'companyId');
    const companyRows = await db.exe('getEmpresaById', [companyId]);
    if (!companyRows[0]) {
      throw new NotFoundError(`Empresa ${companyId} no encontrada`);
    }

    const frequency = requireEnum(data.frequency, PAY_FREQUENCIES, 'frequency');
    const periodStart = requireIsoDate(data.periodStart, 'Fecha inicio');
    const periodEnd = requireIsoDate(data.periodEnd, 'Fecha fin');
    assertDateRange(periodStart, periodEnd, 'Fecha inicio', 'Fecha fin');

    const payDate = data.payDate !== undefined
      ? requireIsoDate(data.payDate, 'Fecha de pago')
      : periodEnd;
    assertDateRange(periodStart, payDate, 'Fecha inicio', 'Fecha de pago');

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
  async listarNovedades(rawDto = {}, rawContext = {}) {
    const { dto } = unwrapDto(rawDto, rawContext);
    const data = requireObject(dto);

    const periodId = optionalPositiveInt(data.periodId, 'periodId');
    const employeeId = optionalPositiveInt(data.employeeId, 'employeeId');

    return db.exe('listarNovedades', [periodId, employeeId]);
  }

  // Registra una novedad puntual (bono o descuento) sobre un período abierto
  async registrarNovedad(rawDto = {}, rawContext = {}) {
    const { dto, context } = unwrapDto(rawDto, rawContext);
    const data = requireObject(dto);

    const periodId = requirePositiveInt(data.periodId, 'periodId');
    const employeeId = requirePositiveInt(data.employeeId, 'employeeId');
    const conceptId = requirePositiveInt(data.conceptId, 'conceptId');

    const period = await this._requirePeriodo(periodId);
    if (!['OPEN', 'CALCULATED'].includes(period.status)) {
      throw new BusinessRuleError(`No se pueden agregar novedades a un período en estado ${period.status}`);
    }

    const empRows = await db.exe('getEmpleadoById', [employeeId]);
    const emp = empRows[0];
    if (!emp) throw new NotFoundError(`Empleado ${employeeId} no encontrado`);
    if (emp.companyId !== period.companyId) {
      throw new ValidationError('El empleado no pertenece a la empresa del período');
    }

    const conceptRows = await db.exe('getConceptoById', [conceptId]);
    const concept = conceptRows[0];
    if (!concept) throw new NotFoundError(`Concepto ${conceptId} no encontrado`);
    if (!concept.active) throw new BusinessRuleError(`El concepto ${concept.code} está inactivo`);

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
  async calcular(rawDto = {}, rawContext = {}) {
    const { dto, context } = unwrapDto(rawDto, rawContext);
    const data = requireObject(dto);

    const periodId = requirePositiveInt(data.periodId, 'periodId');
    const period = await this._requirePeriodo(periodId);
    if (!['OPEN', 'CALCULATED'].includes(period.status)) {
      throw new BusinessRuleError(
        `El período ${periodId} ya está ${period.status} y no admite nuevas corridas`
      );
    }

    // Consulta la tasa oficial vigente directo desde la API BCV
    const rates = await fetchAndStoreOfficialRate();

    return db.withTransaction(async (txDb) => {
      const employees = await txDb.exe('listarEmpleadosElegiblesNomina', [
        period.companyId, period.frequency, period.periodStart, period.periodEnd,
      ]);

      if (employees.length === 0) {
        throw new BusinessRuleError(
          `No hay empleados activos con frecuencia ${period.frequency} vigentes para este período`
        );
      }

      const params = await txDb.exe('listarParametrosVigentesFecha', [period.periodEnd]);
      const legalRules = await txDb.exe('listarReglasLeyVigentesFecha', [period.periodEnd]);
      const concepts = await txDb.exe('listarConceptos', [null, null, true, null]);
      const timeEntries = await txDb.exe('listarHorasPeriodoEmpresa', [period.companyId, period.periodStart, period.periodEnd]);
      const overtimeEntries = await txDb.exe('listarHorasExtraPendientesPeriodo', [period.companyId, period.periodStart, period.periodEnd]);
      const employeeConcepts = await txDb.exe('listarConceptosEmpleadosVigentesPeriodo', [period.companyId, period.periodStart, period.periodEnd]);
      const novelties = await txDb.exe('listarNovedades', [periodId, null]);
      const loanInstallments = await txDb.exe('listarCuotasPendientesHastaFecha', [period.companyId, period.periodEnd]);
      const nextRunRows = await txDb.exe('getSiguienteNumeroCorrida', [periodId]);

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
        newData: { periodId, runNumber: run.runNumber, receiptsCount: receipts.length, totalNetUsd },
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
        receipts,
      };
    });
  }

  // Avanza el ciclo del período (APPROVED -> PAID -> CLOSED) y consolida el pago en VES
  async cambiarEstadoPeriodo(rawDto = {}, rawContext = {}) {
    const { dto, context } = unwrapDto(rawDto, rawContext);
    const data = requireObject(dto);

    const periodId = requirePositiveInt(data.periodId ?? data.id, 'periodId');
    const targetStatus = requireEnum(data.status, PERIOD_STATUSES, 'status');
    const period = await this._requirePeriodo(periodId);

    const allowedNext = ALLOWED_TRANSITIONS[period.status] || [];
    if (!allowedNext.includes(targetStatus)) {
      throw new BusinessRuleError(
        `Transición inválida de ${period.status} a ${targetStatus}`
      );
    }

    const latestRunRows = await db.exe('getUltimaCorridaPeriodo', [periodId]);
    const latestRun = latestRunRows[0];
    if (!latestRun) {
      throw new BusinessRuleError('El período no tiene ninguna corrida calculada');
    }

    // Al procesar el pago (APPROVED -> PAID) obtiene la tasa BCV en vivo para liquidar en VES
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
  async listarRecibos(rawDto = {}, rawContext = {}) {
    const { dto, context } = unwrapDto(rawDto, rawContext);
    const data = requireObject(dto);

    const companyId = optionalPositiveInt(data.companyId, 'companyId');
    const periodId = optionalPositiveInt(data.periodId, 'periodId');
    const runId = optionalPositiveInt(data.runId, 'runId');
    let employeeId = optionalPositiveInt(data.employeeId, 'employeeId');

    if (isEmployeeRole(context)) {
      employeeId = requireOwnEmployeeId(context);
    }

    const rows = await db.exe('listarRecibos', [companyId, periodId, runId, employeeId]);
    return rows.map((row) => ({
      ...row,
      totalEarningsVes: convertUsdToVes(row.totalEarnings, row.exchangeRate),
      totalDeductionsVes: convertUsdToVes(row.totalDeductions, row.exchangeRate),
      netPayVes: convertUsdToVes(row.netPay, row.exchangeRate),
      employerCostVes: convertUsdToVes(row.employerCost, row.exchangeRate),
    }));
  }

  // Obtiene el detalle de un recibo en USD y VES validando propiedad para EMPLOYEE
  async obtenerRecibo(rawDto = {}, rawContext = {}) {
    const { dto, context } = unwrapDto(rawDto, rawContext);
    const data = requireObject(dto);

    const receiptId = requirePositiveInt(data.receiptId ?? data.id, 'receiptId');
    const rows = await db.exe('getReciboById', [receiptId]);
    const receipt = rows[0];
    if (!receipt) {
      throw new NotFoundError(`Recibo ${receiptId} no encontrado`);
    }

    if (isEmployeeRole(context)) {
      const ownId = requireOwnEmployeeId(context);
      if (receipt.employeeId !== ownId) {
        throw new ForbiddenError('No tiene permiso para consultar recibos de otro empleado');
      }
    }

    const lines = await db.exe('listarLineasRecibo', [receiptId]);
    const mappedLines = lines.map((line) => ({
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

  // Retorna métricas del dashboard adaptadas al perfil activo (ADMIN/PM o EMPLOYEE)
  async resumenDashboard(_rawDto = {}, rawContext = {}) {
    const { context } = unwrapDto(_rawDto, rawContext);

    if (isEmployeeRole(context)) {
      const ownId = requireOwnEmployeeId(context);
      const [statsRows, lastReceipts] = await Promise.all([
        db.exe('resumenDashboardEmpleado', [ownId]),
        db.exe('listarRecibos', [null, null, null, ownId]),
      ]);
      const stats = statsRows[0];
      const latest = lastReceipts[0] || null;
      return {
        scope: 'EMPLOYEE',
        ...stats,
        pendingLoanVes: stats.latestBcvRate ? convertUsdToVes(stats.pendingLoanUsd, stats.latestBcvRate) : null,
        latestReceipt: latest
          ? { ...latest, netPayVes: convertUsdToVes(latest.netPay, latest.exchangeRate) }
          : null,
      };
    }

    const [adminRows, latestRunRows] = await Promise.all([
      db.exe('resumenDashboardAdmin', []),
      db.exe('resumenUltimaCorridaAdmin', []),
    ]);
    const stats = adminRows[0];
    const latestRun = latestRunRows[0] || null;

    return {
      scope: 'MANAGEMENT',
      ...stats,
      latestRun: latestRun
        ? { ...latestRun, totalNetVes: convertUsdToVes(latestRun.totalNetUsd, latestRun.exchangeRate) }
        : null,
    };
  }

  // Lista el historial de tasas BCV guardadas en exchange_rate
  async listarTasasBCV(rawDto = {}, rawContext = {}) {
    const { dto } = unwrapDto(rawDto, rawContext);
    const data = requireObject(dto);

    const fromCcy = optionalEnum(data.fromCcy, ['USD', 'EUR'], 'fromCcy');
    const limit = data.limit !== undefined ? requirePositiveInt(data.limit, 'limit') : 50;
    const sync = optionalBoolean(data.sync, 'sync');

    if (sync) {
      await fetchAndStoreOfficialRate();
    }
    return db.exe('listarTasasBCV', [fromCcy, limit]);
  }

  // Sincroniza y registra en BD la tasa oficial actual desde la API del BCV
  async registrarTasaBCV(_rawDto = {}, rawContext = {}) {
    const { context } = unwrapDto(_rawDto, rawContext);
    const result = await fetchAndStoreOfficialRate();

    await auditLogger.log({
      tableName: 'exchange_rate',
      rowId: result.usdRecord.id,
      action: 'INSERT',
      newData: result.usdRecord,
      actor: context.username || 'system',
    });

    return result;
  }

  // Verifica que el período exista
  async _requirePeriodo(periodId) {
    const rows = await db.exe('getPeriodoById', [periodId]);
    if (!rows[0]) {
      throw new NotFoundError(`Período ${periodId} no encontrado`);
    }
    return rows[0];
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

// Agrupa un arreglo de registros por una llave entera (ej. employeeId)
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
