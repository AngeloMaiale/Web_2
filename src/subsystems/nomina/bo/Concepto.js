'use strict';
const db = require('../../db/DBComponent');
const auditLogger = require('../../../core/AuditLogger');
const { assertFound, ConflictError, ValidationError, BusinessRuleError } = require('../../../core/Errors');
const {
  todayIsoDate,
  assertCompanyScope,
  requireObject,
  requireText,
  optionalText,
  requirePositiveInt,
  optionalPositiveInt,
  requireNumber,
  optionalNumber,
  requireEnum,
  optionalEnum,
  requireBoolean,
  optionalBoolean,
  optionalEnumArray,
  requireIsoDate,
  optionalIsoDate,
  assertDateRange,
} = require('../../../core/Validator');

const CONCEPT_KINDS = ['EARNING', 'DEDUCTION', 'EMPLOYER_CONTRIBUTION'];
const CONCEPT_CATEGORIES = [
  'BASE_SALARY',
  'OVERTIME',
  'BONUS',
  'LEGAL_DEDUCTION',
  'OPTIONAL_DEDUCTION',
  'LOAN',
  'TAX_WITHHOLDING',
  'OTHER',
];
const CATEGORIES_BY_KIND = {
  EARNING: ['BASE_SALARY', 'OVERTIME', 'BONUS', 'OTHER'],
  DEDUCTION: ['LEGAL_DEDUCTION', 'OPTIONAL_DEDUCTION', 'LOAN', 'TAX_WITHHOLDING', 'OTHER'],
  EMPLOYER_CONTRIBUTION: ['LEGAL_DEDUCTION', 'OTHER'],
};
const ASSIGNABLE_CATEGORIES = ['BONUS', 'OPTIONAL_DEDUCTION', 'OTHER'];
const LEGAL_BASE_KINDS = ['INTEGRAL_SALARY', 'NORMAL_SALARY'];
const AMOUNT_MODES = ['FIXED_AMOUNT', 'PERCENT_OF_BASE'];
const PAY_FREQUENCIES = ['WEEKLY', 'BIWEEKLY', 'MONTHLY'];
const CURRENCIES = ['USD', 'VES', 'EUR'];

// Gestiona catálogo de conceptos, reglas de ley, parámetros legales y asignaciones (tx 20-29)
class Concepto {
  // Lista el catálogo de conceptos con filtros opcionales
  async listar(dto = {}, _context = {}) {
    const data = requireObject(dto);

    const kind = optionalEnum(data.kind, CONCEPT_KINDS, 'kind');
    const category = optionalEnum(data.category, CONCEPT_CATEGORIES, 'category');
    const active = optionalBoolean(data.active, 'active');
    const isSalary = optionalBoolean(data.isSalary, 'isSalary');

    return db.exe('listarConceptos', [kind, category, active, isSalary]);
  }

  // Crea un nuevo concepto validando coherencia entre kind, category e isSalary
  async crear(dto = {}, context = {}) {
    const data = requireObject(dto);

    const code = requireText(data.code, 'Código del concepto', { min: 2, max: 50 }).toUpperCase();
    const name = requireText(data.name, 'Nombre del concepto', { min: 2, max: 120 });
    const kind = requireEnum(data.kind, CONCEPT_KINDS, 'kind');
    const category = requireEnum(data.category, CONCEPT_CATEGORIES, 'category');
    const isSalary = optionalBoolean(data.isSalary, 'isSalary') ?? (kind === 'EARNING');
    assertConceptCoherence(kind, category, isSalary);

    const legalRuleCode = optionalText(data.legalRuleCode, 'Código de regla legal', { min: 2, max: 50 });
    const active = optionalBoolean(data.active, 'active') ?? true;

    const rows = await db.exe('crearConcepto', [
      code, name, kind, category, isSalary,
      legalRuleCode ? legalRuleCode.toUpperCase() : null,
      active,
    ]);
    const created = rows[0];

    await auditLogger.log({
      tableName: 'concept',
      rowId: created.id,
      action: 'INSERT',
      newData: created,
      actor: context.username || 'system',
    });

    return created;
  }

  // Actualiza un concepto existente manteniendo coherencia de tipo y categoría
  async actualizar(dto = {}, context = {}) {
    const data = requireObject(dto);

    const id = requirePositiveInt(data.id, 'id');
    const prev = assertFound(await db.exe('getConceptoById', [id]), `Concepto ${id} no encontrado`);

    const code = data.code !== undefined
      ? requireText(data.code, 'Código del concepto', { min: 2, max: 50 }).toUpperCase()
      : prev.code;
    const name = data.name !== undefined
      ? requireText(data.name, 'Nombre del concepto', { min: 2, max: 120 })
      : prev.name;
    const kind = data.kind !== undefined ? requireEnum(data.kind, CONCEPT_KINDS, 'kind') : prev.kind;
    const category = data.category !== undefined ? requireEnum(data.category, CONCEPT_CATEGORIES, 'category') : prev.category;
    const isSalary = data.isSalary !== undefined ? requireBoolean(data.isSalary, 'isSalary') : prev.isSalary;
    assertConceptCoherence(kind, category, isSalary);

    const legalRuleCode = data.legalRuleCode !== undefined
      ? optionalText(data.legalRuleCode, 'Código de regla legal', { min: 2, max: 50 })
      : prev.legalRuleCode;
    const active = data.active !== undefined ? requireBoolean(data.active, 'active') : prev.active;

    const rows = await db.exe('actualizarConcepto', [
      id, code, name, kind, category, isSalary,
      legalRuleCode ? legalRuleCode.toUpperCase() : null,
      active,
    ]);
    const updated = rows[0];

    await auditLogger.log({
      tableName: 'concept',
      rowId: id,
      action: 'UPDATE',
      oldData: prev,
      newData: updated,
      actor: context.username || 'system',
    });

    return updated;
  }

  // Lista las reglas de deducciones de ley (IVSS, RPE, FAOV, INCES)
  async listarReglasLey(dto = {}, _context = {}) {
    const data = requireObject(dto);
    const onlyActive = optionalBoolean(data.onlyActive, 'onlyActive');
    return db.exe('listarReglasLey', [onlyActive]);
  }

  // Crea o actualiza una regla de deducción legal vigente
  async guardarReglaLey(dto = {}, context = {}) {
    const data = requireObject(dto);
    const id = optionalPositiveInt(data.id, 'id');
    const prev = id ? assertFound(await db.exe('getReglaLeyById', [id]), `Regla de ley ${id} no encontrada`) : null;

    const code = pickField(data.code, prev?.code, (v) => requireText(v, 'Código de regla', { min: 2, max: 50 }).toUpperCase());
    const name = pickField(data.name, prev?.name, (v) => requireText(v, 'Nombre de regla', { min: 2, max: 120 }));
    const employeeRate = pickOptionalField(data.employeeRate, prev?.employeeRate ?? 0, (v) =>
      requireNumber(v, 'Tasa trabajador (0 a 1)', { min: 0, max: 1 }));
    const employerRate = pickOptionalField(data.employerRate, prev?.employerRate ?? 0, (v) =>
      requireNumber(v, 'Tasa patronal (0 a 1)', { min: 0, max: 1 }));
    const baseKind = pickOptionalField(data.baseKind, prev?.baseKind ?? 'NORMAL_SALARY', (v) =>
      requireEnum(v, LEGAL_BASE_KINDS, 'baseKind'));
    const capInMinWages = data.capInMinWages !== undefined
      ? optionalNumber(data.capInMinWages, 'Tope en salarios mínimos', { min: 0, allowZero: false })
      : (prev ? prev.capInMinWages : null);
    const weeklyProration = pickOptionalField(data.weeklyProration, prev?.weeklyProration ?? false, (v) =>
      requireBoolean(v, 'weeklyProration'));
    const effectiveFrom = pickField(data.effectiveFrom, prev?.effectiveFrom, (v) =>
      requireIsoDate(v, 'Fecha de vigencia'));
    const effectiveTo = data.effectiveTo !== undefined
      ? optionalIsoDate(data.effectiveTo, 'Fecha fin de vigencia')
      : (prev ? prev.effectiveTo : null);
    assertDateRange(effectiveFrom, effectiveTo, 'Fecha de vigencia', 'Fecha fin de vigencia');

    return this._saveVersionedRecord({
      id,
      prev,
      tableName: 'legal_deduction_rule',
      updateQuery: 'actualizarReglaLey',
      closeQuery: 'cerrarReglaLeyAbierta',
      upsertQuery: 'upsertReglaLey',
      closeParams: [code, effectiveFrom],
      payloadParams: [
        code, name, employeeRate, employerRate, baseKind,
        capInMinWages, weeklyProration, effectiveFrom, effectiveTo,
      ],
      actor: context.username || 'system',
    });
  }

  // Lista los bonos y descuentos opcionales asignados a un empleado
  async listarPorEmpleado(dto = {}, context = {}) {
    const data = requireObject(dto);

    const employeeId = requirePositiveInt(data.employeeId, 'employeeId');
    const emp = assertFound(await db.exe('getEmpleadoById', [employeeId]), `Empleado ${employeeId} no encontrado`);
    assertCompanyScope(context, emp.companyId);
    const onlyActive = optionalBoolean(data.onlyActive, 'onlyActive');

    return db.exe('listarConceptosPorEmpleado', [employeeId, onlyActive]);
  }

  // Asigna un concepto recurrente (bono o descuento opcional) validando solapamientos
  async asignarAEmpleado(dto = {}, context = {}) {
    const data = requireObject(dto);

    const employeeId = requirePositiveInt(data.employeeId, 'employeeId');
    const conceptId = requirePositiveInt(data.conceptId, 'conceptId');
    const emp = assertFound(await db.exe('getEmpleadoById', [employeeId]), `Empleado ${employeeId} no encontrado`);
    assertCompanyScope(context, emp.companyId);

    const concept = assertFound(await db.exe('getConceptoById', [conceptId]), `Concepto ${conceptId} no encontrado`);
    if (!concept.active) {
      throw new BusinessRuleError(`El concepto ${concept.code} está inactivo`);
    }
    if (concept.kind === 'EMPLOYER_CONTRIBUTION' || !ASSIGNABLE_CATEGORIES.includes(concept.category)) {
      throw new BusinessRuleError(
        `El concepto ${concept.code} (${concept.category}) es calculado automáticamente y no se asigna manualmente`
      );
    }

    const mode = requireEnum(data.mode, AMOUNT_MODES, 'mode');
    let amount = null;
    let percentage = null;
    if (mode === 'FIXED_AMOUNT') {
      amount = requireNumber(data.amount, 'Monto fijo', { min: 0, allowZero: false });
      if (data.percentage !== undefined && data.percentage !== null) {
        throw new ValidationError('En modo FIXED_AMOUNT no debe enviar percentage');
      }
    } else {
      percentage = requireNumber(data.percentage, 'Porcentaje (0 a 1)', { min: 0, max: 1, allowZero: false });
      if (data.amount !== undefined && data.amount !== null) {
        throw new ValidationError('En modo PERCENT_OF_BASE no debe enviar amount');
      }
    }

    const currency = optionalEnum(data.currency, CURRENCIES, 'currency') || 'USD';
    const appliesTo = optionalEnumArray(data.appliesTo, PAY_FREQUENCIES, 'appliesTo');
    const effectiveFrom = requireIsoDate(data.effectiveFrom, 'Fecha de vigencia');
    const effectiveTo = optionalIsoDate(data.effectiveTo, 'Fecha fin de vigencia');
    assertDateRange(effectiveFrom, effectiveTo, 'Fecha de vigencia', 'Fecha fin de vigencia');
    const notes = optionalText(data.notes, 'Notas', { min: 1, max: 300 });

    const overlapRows = await db.exe('existeAsignacionConceptoSolapada', [
      employeeId, conceptId, effectiveFrom, effectiveTo,
    ]);
    if (overlapRows.length > 0) {
      throw new ConflictError(`El empleado ya tiene asignado ${concept.code} en ese rango de fechas`);
    }

    const rows = await db.exe('asignarConceptoAEmpleado', [
      employeeId, conceptId, mode, amount, percentage,
      currency, appliesTo, effectiveFrom, effectiveTo, notes,
    ]);
    const created = rows[0];

    await auditLogger.log({
      tableName: 'employee_concept',
      rowId: created.id,
      action: 'INSERT',
      newData: created,
      actor: context.username || 'system',
    });

    return created;
  }

  // Cierra la vigencia de una asignación de concepto de un empleado
  async desactivarAsignacion(dto = {}, context = {}) {
    const data = requireObject(dto);

    const id = requirePositiveInt(data.id, 'id');
    const prev = assertFound(await db.exe('getAsignacionConceptoById', [id]), `Asignación ${id} no encontrada`);
    assertCompanyScope(context, prev.companyId);

    let effectiveTo = optionalIsoDate(data.effectiveTo, 'Fecha de cierre');
    if (!effectiveTo) {
      const today = todayIsoDate();
      effectiveTo = today < prev.effectiveFrom ? prev.effectiveFrom : today;
    }
    assertDateRange(prev.effectiveFrom, effectiveTo, 'Fecha de vigencia', 'Fecha de cierre');

    const rows = await db.exe('desactivarAsignacionConcepto', [id, effectiveTo]);
    const updated = rows[0];

    await auditLogger.log({
      tableName: 'employee_concept',
      rowId: id,
      action: 'UPDATE',
      oldData: prev,
      newData: updated,
      actor: context.username || 'system',
    });

    return updated;
  }

  // Lista los parámetros legales vigentes o históricos
  async listarParametrosLegales(dto = {}, _context = {}) {
    const data = requireObject(dto);
    const onlyActive = optionalBoolean(data.onlyActive, 'onlyActive');
    return db.exe('listarParametrosLegales', [onlyActive]);
  }

  // Crea o actualiza un parámetro legal en statutory_parameter
  async guardarParametroLegal(dto = {}, context = {}) {
    const data = requireObject(dto);
    const id = optionalPositiveInt(data.id, 'id');
    const prev = id ? assertFound(await db.exe('getParametroLegalById', [id]), `Parámetro legal ${id} no encontrado`) : null;

    const code = pickField(data.code, prev?.code, (v) => requireText(v, 'Código del parámetro', { min: 2, max: 60 }).toUpperCase());
    const description = data.description !== undefined
      ? optionalText(data.description, 'Descripción', { min: 2, max: 200 })
      : (prev ? prev.description : null);
    const value = pickField(data.value, prev?.value, (v) => requireNumber(v, 'Valor', { min: 0, allowZero: true }));
    const currency = data.currency !== undefined
      ? optionalEnum(data.currency, CURRENCIES, 'currency')
      : (prev ? prev.currency : 'USD');
    const effectiveFrom = pickField(data.effectiveFrom, prev?.effectiveFrom, (v) =>
      requireIsoDate(v, 'Fecha de vigencia'));
    const effectiveTo = data.effectiveTo !== undefined
      ? optionalIsoDate(data.effectiveTo, 'Fecha fin de vigencia')
      : (prev ? prev.effectiveTo : null);
    assertDateRange(effectiveFrom, effectiveTo, 'Fecha de vigencia', 'Fecha fin de vigencia');

    return this._saveVersionedRecord({
      id,
      prev,
      tableName: 'statutory_parameter',
      updateQuery: 'actualizarParametroLegal',
      closeQuery: 'cerrarParametroLegalAbierto',
      upsertQuery: 'upsertParametroLegal',
      closeParams: [code, effectiveFrom],
      payloadParams: [code, description, value, currency, effectiveFrom, effectiveTo],
      actor: context.username || 'system',
    });
  }

  // Ejecuta actualización por id o cierre de versión abierta + upsert con auditoría
  async _saveVersionedRecord({ id, prev, tableName, updateQuery, closeQuery, upsertQuery, closeParams, payloadParams, actor }) {
    return db.withTransaction(async (txDb) => {
      let saved;
      if (id) {
        const rows = await txDb.exe(updateQuery, [id, ...payloadParams]);
        saved = rows[0];
      } else {
        await txDb.exe(closeQuery, closeParams);
        const rows = await txDb.exe(upsertQuery, payloadParams);
        saved = rows[0];
      }

      await auditLogger.log({
        tableName,
        rowId: saved.id,
        action: prev ? 'UPDATE' : 'INSERT',
        oldData: prev,
        newData: saved,
        actor,
      }, txDb);

      return saved;
    });
  }
}

// Valida que kind, category e isSalary sean consistentes entre sí
function assertConceptCoherence(kind, category, isSalary) {
  const allowedCategories = CATEGORIES_BY_KIND[kind] || [];
  if (!allowedCategories.includes(category)) {
    throw new ValidationError(`La categoría ${category} no es válida para un concepto de tipo ${kind}`);
  }
  if (kind !== 'EARNING' && isSalary) {
    throw new ValidationError(`Un concepto de tipo ${kind} no puede tener isSalary = true`);
  }
}

// Toma el valor enviado o conserva el previo cuando existe actualización parcial
function pickField(incoming, fallback, validator) {
  if (incoming !== undefined) return validator(incoming);
  if (fallback !== undefined) return fallback;
  return validator(undefined);
}

// Toma un campo con valor por defecto en creación o valor previo en actualización
function pickOptionalField(incoming, fallback, validator) {
  return incoming !== undefined ? validator(incoming) : fallback;
}

module.exports = Concepto;
