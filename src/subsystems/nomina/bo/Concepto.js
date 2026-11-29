'use strict';
const db = require('../../db/DBComponent');
const auditLogger = require('../../../core/AuditLogger');
const { NotFoundError, ValidationError, BusinessRuleError } = require('../../../core/Errors');
const {
  unwrapDto,
  todayIsoDate,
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
const LEGAL_BASE_KINDS = ['INTEGRAL_SALARY', 'NORMAL_SALARY', 'PROFIT_SHARING'];
const AMOUNT_MODES = ['FIXED_AMOUNT', 'PERCENT_OF_BASE'];
const PAY_FREQUENCIES = ['WEEKLY', 'BIWEEKLY', 'MONTHLY'];
const CURRENCIES = ['USD', 'VES', 'EUR'];

// Gestiona catálogo de conceptos, reglas de ley, parámetros legales y asignaciones por empleado
class Concepto {
  // Lista el catálogo de conceptos con filtros opcionales
  async listar(rawDto = {}, rawContext = {}) {
    const { dto } = unwrapDto(rawDto, rawContext);
    const data = requireObject(dto);

    const kind = optionalEnum(data.kind, CONCEPT_KINDS, 'kind');
    const category = optionalEnum(data.category, CONCEPT_CATEGORIES, 'category');
    const active = optionalBoolean(data.active, 'active');
    const isSalary = optionalBoolean(data.isSalary, 'isSalary');

    return db.exe('listarConceptos', [kind, category, active, isSalary]);
  }

  // Crea un nuevo concepto salarial, no salarial o de deducción
  async crear(rawDto = {}, rawContext = {}) {
    const { dto, context } = unwrapDto(rawDto, rawContext);
    const data = requireObject(dto);

    const code = requireText(data.code, 'Código del concepto', { min: 2, max: 50 }).toUpperCase();
    const name = requireText(data.name, 'Nombre del concepto', { min: 2, max: 120 });
    const kind = requireEnum(data.kind, CONCEPT_KINDS, 'kind');
    const category = requireEnum(data.category, CONCEPT_CATEGORIES, 'category');
    const isSalary = optionalBoolean(data.isSalary, 'isSalary') ?? true;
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

  // Actualiza un concepto existente
  async actualizar(rawDto = {}, rawContext = {}) {
    const { dto, context } = unwrapDto(rawDto, rawContext);
    const data = requireObject(dto);

    const id = requirePositiveInt(data.id, 'id');
    const prevRows = await db.exe('getConceptoById', [id]);
    const prev = prevRows[0];
    if (!prev) {
      throw new NotFoundError(`Concepto ${id} no encontrado`);
    }

    const code = data.code !== undefined
      ? requireText(data.code, 'Código del concepto', { min: 2, max: 50 }).toUpperCase()
      : prev.code;
    const name = data.name !== undefined
      ? requireText(data.name, 'Nombre del concepto', { min: 2, max: 120 })
      : prev.name;
    const kind = data.kind !== undefined ? requireEnum(data.kind, CONCEPT_KINDS, 'kind') : prev.kind;
    const category = data.category !== undefined ? requireEnum(data.category, CONCEPT_CATEGORIES, 'category') : prev.category;
    const isSalary = data.isSalary !== undefined ? requireBoolean(data.isSalary, 'isSalary') : prev.isSalary;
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
  async listarReglasLey(rawDto = {}, rawContext = {}) {
    const { dto } = unwrapDto(rawDto, rawContext);
    const data = requireObject(dto);
    const onlyActive = optionalBoolean(data.onlyActive, 'onlyActive');
    return db.exe('listarReglasLey', [onlyActive]);
  }

  // Crea o actualiza una regla de deducción legal vigente
  async guardarReglaLey(rawDto = {}, rawContext = {}) {
    const { dto, context } = unwrapDto(rawDto, rawContext);
    const data = requireObject(dto);

    const id = optionalPositiveInt(data.id, 'id');
    let prev = null;
    if (id) {
      const prevRows = await db.exe('getReglaLeyById', [id]);
      prev = prevRows[0];
      if (!prev) throw new NotFoundError(`Regla de ley ${id} no encontrada`);
    }

    const code = data.code !== undefined
      ? requireText(data.code, 'Código de regla', { min: 2, max: 50 }).toUpperCase()
      : (prev ? prev.code : requireText(data.code, 'Código de regla', { min: 2, max: 50 }));
    const name = data.name !== undefined
      ? requireText(data.name, 'Nombre de regla', { min: 2, max: 120 })
      : (prev ? prev.name : requireText(data.name, 'Nombre de regla', { min: 2, max: 120 }));
    const employeeRate = data.employeeRate !== undefined
      ? requireNumber(data.employeeRate, 'Tasa trabajador (0 a 1)', { min: 0, max: 1 })
      : (prev ? prev.employeeRate : 0);
    const employerRate = data.employerRate !== undefined
      ? requireNumber(data.employerRate, 'Tasa patronal (0 a 1)', { min: 0, max: 1 })
      : (prev ? prev.employerRate : 0);
    const baseKind = data.baseKind !== undefined
      ? requireEnum(data.baseKind, LEGAL_BASE_KINDS, 'baseKind')
      : (prev ? prev.baseKind : 'NORMAL_SALARY');
    const capInMinWages = data.capInMinWages !== undefined
      ? optionalNumber(data.capInMinWages, 'Tope en salarios mínimos', { min: 0, allowZero: false })
      : (prev ? prev.capInMinWages : null);
    const weeklyProration = data.weeklyProration !== undefined
      ? requireBoolean(data.weeklyProration, 'weeklyProration')
      : (prev ? prev.weeklyProration : false);
    const effectiveFrom = data.effectiveFrom !== undefined
      ? requireIsoDate(data.effectiveFrom, 'Fecha de vigencia')
      : (prev ? prev.effectiveFrom : requireIsoDate(data.effectiveFrom, 'Fecha de vigencia'));
    const effectiveTo = data.effectiveTo !== undefined
      ? optionalIsoDate(data.effectiveTo, 'Fecha fin de vigencia')
      : (prev ? prev.effectiveTo : null);
    assertDateRange(effectiveFrom, effectiveTo, 'Fecha de vigencia', 'Fecha fin de vigencia');

    return db.withTransaction(async (txDb) => {
      let saved;
      if (id) {
        const rows = await txDb.exe('actualizarReglaLey', [
          id, code, name, employeeRate, employerRate, baseKind,
          capInMinWages, weeklyProration, effectiveFrom, effectiveTo,
        ]);
        saved = rows[0];
      } else {
        await txDb.exe('cerrarReglaLeyAbierta', [code, effectiveFrom]);
        const rows = await txDb.exe('upsertReglaLey', [
          code, name, employeeRate, employerRate, baseKind,
          capInMinWages, weeklyProration, effectiveFrom, effectiveTo,
        ]);
        saved = rows[0];
      }

      await auditLogger.log({
        tableName: 'legal_deduction_rule',
        rowId: saved.id,
        action: prev ? 'UPDATE' : 'INSERT',
        oldData: prev,
        newData: saved,
        actor: context.username || 'system',
      }, txDb);

      return saved;
    });
  }

  // Lista los bonos y descuentos opcionales asignados a un empleado
  async listarPorEmpleado(rawDto = {}, rawContext = {}) {
    const { dto } = unwrapDto(rawDto, rawContext);
    const data = requireObject(dto);

    const employeeId = requirePositiveInt(data.employeeId, 'employeeId');
    await this._requireEmpleado(employeeId);
    const onlyActive = optionalBoolean(data.onlyActive, 'onlyActive');

    return db.exe('listarConceptosPorEmpleado', [employeeId, onlyActive]);
  }

  // Asigna un concepto recurrente (bono o descuento opcional) a un empleado
  async asignarAEmpleado(rawDto = {}, rawContext = {}) {
    const { dto, context } = unwrapDto(rawDto, rawContext);
    const data = requireObject(dto);

    const employeeId = requirePositiveInt(data.employeeId, 'employeeId');
    const conceptId = requirePositiveInt(data.conceptId, 'conceptId');
    await this._requireEmpleado(employeeId);

    const conceptRows = await db.exe('getConceptoById', [conceptId]);
    const concept = conceptRows[0];
    if (!concept) {
      throw new NotFoundError(`Concepto ${conceptId} no encontrado`);
    }
    if (!concept.active) {
      throw new BusinessRuleError(`El concepto ${concept.code} está inactivo`);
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
  async desactivarAsignacion(rawDto = {}, rawContext = {}) {
    const { dto, context } = unwrapDto(rawDto, rawContext);
    const data = requireObject(dto);

    const id = requirePositiveInt(data.id, 'id');
    const prevRows = await db.exe('getAsignacionConceptoById', [id]);
    const prev = prevRows[0];
    if (!prev) {
      throw new NotFoundError(`Asignación ${id} no encontrada`);
    }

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

  // Lista los parámetros legales vigentes o históricos (salario mínimo, Cestaticket, UT)
  async listarParametrosLegales(rawDto = {}, rawContext = {}) {
    const { dto } = unwrapDto(rawDto, rawContext);
    const data = requireObject(dto);
    const onlyActive = optionalBoolean(data.onlyActive, 'onlyActive');
    return db.exe('listarParametrosLegales', [onlyActive]);
  }

  // Crea o actualiza un parámetro legal en statutory_parameter
  async guardarParametroLegal(rawDto = {}, rawContext = {}) {
    const { dto, context } = unwrapDto(rawDto, rawContext);
    const data = requireObject(dto);

    const id = optionalPositiveInt(data.id, 'id');
    let prev = null;
    if (id) {
      const prevRows = await db.exe('getParametroLegalById', [id]);
      prev = prevRows[0];
      if (!prev) throw new NotFoundError(`Parámetro legal ${id} no encontrado`);
    }

    const code = data.code !== undefined
      ? requireText(data.code, 'Código del parámetro', { min: 2, max: 60 }).toUpperCase()
      : (prev ? prev.code : requireText(data.code, 'Código del parámetro', { min: 2, max: 60 }));
    const description = data.description !== undefined
      ? optionalText(data.description, 'Descripción', { min: 2, max: 200 })
      : (prev ? prev.description : null);
    const value = data.value !== undefined
      ? requireNumber(data.value, 'Valor', { min: 0, allowZero: true })
      : (prev ? prev.value : requireNumber(data.value, 'Valor', { min: 0, allowZero: true }));
    const currency = data.currency !== undefined
      ? optionalEnum(data.currency, CURRENCIES, 'currency')
      : (prev ? prev.currency : 'USD');
    const effectiveFrom = data.effectiveFrom !== undefined
      ? requireIsoDate(data.effectiveFrom, 'Fecha de vigencia')
      : (prev ? prev.effectiveFrom : requireIsoDate(data.effectiveFrom, 'Fecha de vigencia'));
    const effectiveTo = data.effectiveTo !== undefined
      ? optionalIsoDate(data.effectiveTo, 'Fecha fin de vigencia')
      : (prev ? prev.effectiveTo : null);
    assertDateRange(effectiveFrom, effectiveTo, 'Fecha de vigencia', 'Fecha fin de vigencia');

    return db.withTransaction(async (txDb) => {
      let saved;
      if (id) {
        const rows = await txDb.exe('actualizarParametroLegal', [
          id, code, description, value, currency, effectiveFrom, effectiveTo,
        ]);
        saved = rows[0];
      } else {
        await txDb.exe('cerrarParametroLegalAbierto', [code, effectiveFrom]);
        const rows = await txDb.exe('upsertParametroLegal', [
          code, description, value, currency, effectiveFrom, effectiveTo,
        ]);
        saved = rows[0];
      }

      await auditLogger.log({
        tableName: 'statutory_parameter',
        rowId: saved.id,
        action: prev ? 'UPDATE' : 'INSERT',
        oldData: prev,
        newData: saved,
        actor: context.username || 'system',
      }, txDb);

      return saved;
    });
  }

  // Verifica que el empleado exista
  async _requireEmpleado(employeeId) {
    const rows = await db.exe('getEmpleadoById', [employeeId]);
    if (!rows[0]) {
      throw new NotFoundError(`Empleado ${employeeId} no encontrado`);
    }
    return rows[0];
  }
}

module.exports = Concepto;
