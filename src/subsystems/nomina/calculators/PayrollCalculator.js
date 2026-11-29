'use strict';
const { BusinessRuleError } = require('../../../core/Errors');
const { convertToUsd } = require('../../../core/BcvRateService');

// Redondea un número a 2 decimales
function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

// Cuenta la cantidad exacta de días lunes dentro del rango inclusive [startIso, endIso]
function countMondays(startIso, endIso) {
  const [sy, sm, sd] = startIso.split('-').map(Number);
  const [ey, em, ed] = endIso.split('-').map(Number);
  const cur = new Date(Date.UTC(sy, sm - 1, sd));
  const end = new Date(Date.UTC(ey, em - 1, ed));

  let mondays = 0;
  while (cur <= end) {
    if (cur.getUTCDay() === 1) mondays += 1;
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return mondays;
}

// Calcula asignaciones, deducciones, aportes patronales y recibo en USD para un empleado
function calculateEmployeePayroll({
  employee,
  terms,
  period,
  rates,
  minWageUsd,
  conceptsByCode,
  conceptsByCategory,
  legalRules,
  islrRate,
  employeeConcepts,
  timeEntries,
  overtimeEntries,
  novelties,
  loanInstallments,
}) {
  const lines = [];
  let salaryEarningsUsd = 0;
  let nonSalaryEarningsUsd = 0;
  let totalDeductionsUsd = 0;
  let employerCostUsd = 0;

  const baseConcept = findRequiredConcept(conceptsByCode, conceptsByCategory, 'BASE_SALARY', 'BASE_SALARY');
  const { periodBaseUsd, monthlyNormalUsd, hourlyRateUsd } = computeBaseSalary({
    terms,
    timeEntries,
    rates,
    baseConcept,
    lines,
  });
  salaryEarningsUsd = round2(salaryEarningsUsd + periodBaseUsd);

  // Horas extra aprobadas pendientes de liquidar
  for (const ot of overtimeEntries) {
    const amount = round2(hourlyRateUsd * (1 + ot.surchargeRate) * ot.hours);
    if (amount <= 0) continue;
    salaryEarningsUsd = round2(salaryEarningsUsd + amount);
    lines.push({
      conceptId: ot.conceptId,
      description: `${ot.overtimeTypeName} (${ot.workDate})`,
      quantity: ot.hours,
      baseAmount: round2(hourlyRateUsd),
      rate: round2(1 + ot.surchargeRate),
      amount,
      overtimeEntryId: ot.id,
      kind: 'EARNING',
    });
  }

  // Conceptos recurrentes asignados al empleado (bonos y descuentos opcionales)
  for (const ec of employeeConcepts) {
    if (Array.isArray(ec.appliesTo) && ec.appliesTo.length > 0 && !ec.appliesTo.includes(period.frequency)) {
      continue;
    }

    const rawAmount = ec.mode === 'FIXED_AMOUNT'
      ? convertToUsd(ec.amount, ec.currency, rates)
      : periodBaseUsd * ec.percentage;
    const amount = round2(rawAmount);
    if (amount <= 0) continue;

    if (ec.kind === 'EARNING') {
      if (ec.isSalary) {
        salaryEarningsUsd = round2(salaryEarningsUsd + amount);
      } else {
        nonSalaryEarningsUsd = round2(nonSalaryEarningsUsd + amount);
      }
    } else if (ec.kind === 'DEDUCTION') {
      totalDeductionsUsd = round2(totalDeductionsUsd + amount);
    } else if (ec.kind === 'EMPLOYER_CONTRIBUTION') {
      employerCostUsd = round2(employerCostUsd + amount);
    }

    lines.push({
      conceptId: ec.conceptId,
      description: ec.notes ? `${ec.conceptName} — ${ec.notes}` : ec.conceptName,
      quantity: 1,
      baseAmount: ec.mode === 'PERCENT_OF_BASE' ? round2(periodBaseUsd) : amount,
      rate: ec.mode === 'PERCENT_OF_BASE' ? ec.percentage : 1,
      amount,
      employeeConceptId: ec.id,
      kind: ec.kind,
    });
  }

  // Novedades puntuales del período
  for (const nov of novelties) {
    const amount = round2(convertToUsd(nov.amount, nov.currency, rates));
    if (amount <= 0) continue;

    if (nov.kind === 'EARNING') {
      if (nov.isSalary) {
        salaryEarningsUsd = round2(salaryEarningsUsd + amount);
      } else {
        nonSalaryEarningsUsd = round2(nonSalaryEarningsUsd + amount);
      }
    } else if (nov.kind === 'DEDUCTION') {
      totalDeductionsUsd = round2(totalDeductionsUsd + amount);
    } else if (nov.kind === 'EMPLOYER_CONTRIBUTION') {
      employerCostUsd = round2(employerCostUsd + amount);
    }

    lines.push({
      conceptId: nov.conceptId,
      description: nov.reason ? `${nov.conceptName} — ${nov.reason}` : nov.conceptName,
      quantity: 1,
      baseAmount: amount,
      rate: 1,
      amount,
      kind: nov.kind,
    });
  }

  // Retenciones legales (IVSS, RPE, FAOV, INCES) usando reglas activas en BD
  for (const rule of legalRules) {
    if (salaryEarningsUsd <= 0) break;

    const rawBase = rule.baseKind === 'INTEGRAL_SALARY' ? salaryEarningsUsd : monthlyNormalUsd;
    const cappedBase = rule.capInMinWages && minWageUsd > 0
      ? Math.min(rawBase, rule.capInMinWages * minWageUsd)
      : rawBase;

    const factor = rule.weeklyProration ? (12 / 52) * period.mondaysCount : 1;
    const empDeduction = round2(cappedBase * factor * rule.employeeRate);
    const empContribution = round2(cappedBase * factor * rule.employerRate);

    if (empDeduction > 0) {
      const dedConcept = findByLegalRule(conceptsByCode, rule.code, 'DEDUCTION') || conceptsByCode.get(rule.code);
      if (!dedConcept) {
        throw new BusinessRuleError(`Falta un concepto de deducción asociado a la regla legal ${rule.code}`);
      }
      totalDeductionsUsd = round2(totalDeductionsUsd + empDeduction);
      lines.push({
        conceptId: dedConcept.id,
        description: `${rule.name} (Trabajador)`,
        quantity: rule.weeklyProration ? period.mondaysCount : 1,
        baseAmount: round2(cappedBase),
        rate: rule.employeeRate,
        amount: empDeduction,
        kind: 'DEDUCTION',
      });
    }

    if (empContribution > 0) {
      employerCostUsd = round2(employerCostUsd + empContribution);
      const patConcept = findByLegalRule(conceptsByCode, rule.code, 'EMPLOYER_CONTRIBUTION');
      if (patConcept) {
        lines.push({
          conceptId: patConcept.id,
          description: `${rule.name} (Patrono)`,
          quantity: rule.weeklyProration ? period.mondaysCount : 1,
          baseAmount: round2(cappedBase),
          rate: rule.employerRate,
          amount: empContribution,
          kind: 'EMPLOYER_CONTRIBUTION',
        });
      }
    }
  }

  // Retención ISLR (AR-I)
  if (islrRate > 0) {
    const islrAmount = round2(salaryEarningsUsd * islrRate);
    if (islrAmount > 0) {
      const islrConcept = findRequiredConcept(conceptsByCode, conceptsByCategory, 'ISLR', 'TAX_WITHHOLDING');
      totalDeductionsUsd = round2(totalDeductionsUsd + islrAmount);
      lines.push({
        conceptId: islrConcept.id,
        description: `Retención ISLR (AR-I ${(islrRate * 100).toFixed(2)}%)`,
        quantity: 1,
        baseAmount: round2(salaryEarningsUsd),
        rate: islrRate,
        amount: islrAmount,
        kind: 'DEDUCTION',
      });
    }
  }

  // Cuotas de préstamos vencidas hasta el cierre del período
  for (const inst of loanInstallments) {
    const amount = round2(convertToUsd(inst.amount, inst.currency, rates));
    if (amount <= 0) continue;
    const loanConcept = findRequiredConcept(conceptsByCode, conceptsByCategory, 'LOAN_DEDUCTION', 'LOAN');
    totalDeductionsUsd = round2(totalDeductionsUsd + amount);
    lines.push({
      conceptId: loanConcept.id,
      description: `Cuota #${inst.seq} préstamo #${inst.loanId}`,
      quantity: 1,
      baseAmount: amount,
      rate: 1,
      amount,
      loanInstallmentId: inst.id,
      kind: 'DEDUCTION',
    });
  }

  const totalEarningsUsd = round2(salaryEarningsUsd + nonSalaryEarningsUsd);
  const netPayUsd = round2(totalEarningsUsd - totalDeductionsUsd);

  if (netPayUsd < 0) {
    throw new BusinessRuleError(
      `El neto a pagar resulta negativo (${netPayUsd} USD) para ${employee.firstName} ${employee.lastName}`
    );
  }

  return {
    employeeId: employee.id,
    termsId: terms.id,
    bankAccountId: employee.bankAccountId || null,
    currency: 'USD',
    totalEarnings: totalEarningsUsd,
    totalDeductions: totalDeductionsUsd,
    netPay: netPayUsd,
    employerCost: employerCostUsd,
    lines,
  };
}

// Calcula el sueldo base del período (FIXED o HOURLY con recargos nocturnos y feriados LOTTT)
function computeBaseSalary({ terms, timeEntries, rates, baseConcept, lines }) {
  const baseUsd = convertToUsd(terms.salaryAmount, terms.currency, rates);

  if (terms.salaryType === 'FIXED') {
    const factor = terms.payFrequency === 'MONTHLY'
      ? 1
      : (terms.payFrequency === 'BIWEEKLY' ? 0.5 : 12 / 52);
    const periodBaseUsd = round2(baseUsd * factor);
    const dailyHours = Number(terms.dailyHours) || 8;
    const hourlyRateUsd = baseUsd / (30 * dailyHours);

    lines.push({
      conceptId: baseConcept.id,
      description: `Salario base (${terms.payFrequency})`,
      quantity: 1,
      baseAmount: round2(baseUsd),
      rate: round2(factor),
      amount: periodBaseUsd,
      kind: 'EARNING',
    });

    return { periodBaseUsd, monthlyNormalUsd: baseUsd, hourlyRateUsd };
  }

  // Modalidad por hora trabajada (HOURLY)
  const hourlyRateUsd = baseUsd;
  let regularSum = 0;
  let nightSum = 0;
  let holidaySurchargeSum = 0;
  let regularHoursTotal = 0;
  let nightHoursTotal = 0;

  for (const te of timeEntries) {
    const regPay = te.regularHours * hourlyRateUsd;
    const nightPay = te.nightHours * hourlyRateUsd * 1.30;
    regularSum += regPay;
    nightSum += nightPay;
    regularHoursTotal += te.regularHours;
    nightHoursTotal += te.nightHours;

    if (te.isRestDay || te.isHoliday) {
      holidaySurchargeSum += (regPay + nightPay) * 0.50;
    }
  }

  const regAmount = round2(regularSum);
  const nightAmount = round2(nightSum);
  const holidayAmount = round2(holidaySurchargeSum);
  const periodBaseUsd = round2(regAmount + nightAmount + holidayAmount);

  if (regAmount > 0) {
    lines.push({
      conceptId: baseConcept.id,
      description: 'Horas regulares trabajadas',
      quantity: round2(regularHoursTotal),
      baseAmount: round2(hourlyRateUsd),
      rate: 1,
      amount: regAmount,
      kind: 'EARNING',
    });
  }
  if (nightAmount > 0) {
    lines.push({
      conceptId: baseConcept.id,
      description: 'Horas nocturnas (+30% LOTTT)',
      quantity: round2(nightHoursTotal),
      baseAmount: round2(hourlyRateUsd),
      rate: 1.3,
      amount: nightAmount,
      kind: 'EARNING',
    });
  }
  if (holidayAmount > 0) {
    lines.push({
      conceptId: baseConcept.id,
      description: 'Recargo descanso/feriado (+50% LOTTT)',
      quantity: 1,
      baseAmount: round2(regAmount + nightAmount),
      rate: 0.5,
      amount: holidayAmount,
      kind: 'EARNING',
    });
  }

  const weeklyHours = Number(terms.weeklyHours) || 40;
  const freqScale = terms.payFrequency === 'MONTHLY'
    ? 1
    : (terms.payFrequency === 'BIWEEKLY' ? 2 : 52 / 12);
  const fullMonthEst = (hourlyRateUsd * weeklyHours * 52) / 12;
  const monthlyNormalUsd = periodBaseUsd > 0 ? Math.min(fullMonthEst, periodBaseUsd * freqScale) : 0;
  return { periodBaseUsd, monthlyNormalUsd, hourlyRateUsd };
}

// Busca un concepto por código legal y tipo de incidencia
function findByLegalRule(conceptsByCode, legalRuleCode, kind) {
  for (const c of conceptsByCode.values()) {
    if (c.legalRuleCode === legalRuleCode && c.kind === kind && c.active) {
      return c;
    }
  }
  return null;
}

// Busca un concepto obligatorio por código o categoría
function findRequiredConcept(conceptsByCode, conceptsByCategory, code, category) {
  const byCode = conceptsByCode.get(code);
  if (byCode && byCode.active) return byCode;

  const byCat = conceptsByCategory.get(category);
  if (byCat && byCat.active) return byCat;

  throw new BusinessRuleError(`Falta configurar un concepto activo para ${code} (${category})`);
}

module.exports = {
  round2,
  countMondays,
  calculateEmployeePayroll,
};
