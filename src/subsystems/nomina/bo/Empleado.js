'use strict';
const db = require('../../db/DBComponent');
const auditLogger = require('../../../core/AuditLogger');
const { NotFoundError, ValidationError } = require('../../../core/Errors');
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
  requireIsoDate,
  optionalIsoDate,
  assertDateRange,
  requireCedula,
  optionalRif,
  optionalBankAccount,
  optionalEmail,
  validateLotttSchedule,
} = require('../../../core/Validator');

const EMPLOYEE_STATUSES = ['ACTIVE', 'SUSPENDED', 'ON_LEAVE', 'TERMINATED'];
const SALARY_TYPES = ['FIXED', 'HOURLY'];
const PAY_FREQUENCIES = ['WEEKLY', 'BIWEEKLY', 'MONTHLY'];
const SHIFTS = ['DAY', 'NIGHT', 'MIXED'];
const CURRENCIES = ['USD', 'VES', 'EUR'];

// Gestiona empleados, condiciones laborales y retención ISLR (AR-I)
class Empleado {
  // Lista empleados con filtros opcionales y su término vigente
  async listar(rawDto = {}, rawContext = {}) {
    const { dto } = unwrapDto(rawDto, rawContext);
    const data = requireObject(dto);

    const companyId = optionalPositiveInt(data.companyId, 'companyId');
    const status = optionalEnum(data.status, EMPLOYEE_STATUSES, 'status');
    const departmentId = optionalPositiveInt(data.departmentId, 'departmentId');
    const payFrequency = optionalEnum(data.payFrequency, PAY_FREQUENCIES, 'payFrequency');
    const salaryType = optionalEnum(data.salaryType, SALARY_TYPES, 'salaryType');
    const search = optionalText(data.search, 'search', { min: 1, max: 100 });

    return db.exe('listarEmpleados', [
      companyId,
      status,
      departmentId,
      payFrequency,
      salaryType,
      search,
    ]);
  }

  // Obtiene la ficha completa de un empleado junto a sus términos e ISLR
  async obtener(rawDto = {}, rawContext = {}) {
    const { dto } = unwrapDto(rawDto, rawContext);
    const data = requireObject(dto);

    const id = requirePositiveInt(data.id, 'id');
    const emp = await this._requireEmpleado(id);

    const [terms, bankRows, islrHistory] = await Promise.all([
      db.exe('listarTerminosEmpleado', [id]),
      db.exe('getCuentaBancariaPrimaria', [id]),
      db.exe('listarISLRPorEmpleado', [id]),
    ]);

    return {
      ...emp,
      bankAccount: bankRows[0] || null,
      terms,
      islrHistory,
    };
  }

  // Crea un empleado con cuenta bancaria opcional y registra auditoría
  async crear(rawDto = {}, rawContext = {}) {
    const { dto, context } = unwrapDto(rawDto, rawContext);
    const data = requireObject(dto);

    const companyId = requirePositiveInt(data.companyId, 'companyId');
    const companyRows = await db.exe('getEmpresaById', [companyId]);
    if (!companyRows[0]) {
      throw new NotFoundError(`Empresa ${companyId} no encontrada`);
    }

    const employeeCode = requireText(data.employeeCode, 'Código de empleado', { min: 1, max: 40 });
    const nationalId = requireCedula(data.nationalId, 'Cédula');
    const rif = optionalRif(data.rif, 'RIF');
    const ivssNo = optionalText(data.ivssNo, 'N° IVSS', { min: 2, max: 50 });
    const firstName = requireText(data.firstName, 'Nombre', { min: 2, max: 100 });
    const lastName = requireText(data.lastName, 'Apellido', { min: 2, max: 100 });
    const birthDate = optionalIsoDate(data.birthDate, 'Fecha de nacimiento');
    const email = optionalEmail(data.email, 'Correo');
    const phone = optionalText(data.phone, 'Teléfono', { min: 7, max: 30 });
    const hireDate = requireIsoDate(data.hireDate, 'Fecha de ingreso');
    const terminationDate = optionalIsoDate(data.terminationDate, 'Fecha de egreso');
    assertDateRange(hireDate, terminationDate, 'Fecha de ingreso', 'Fecha de egreso');
    const status = optionalEnum(data.status, EMPLOYEE_STATUSES, 'status') || 'ACTIVE';
    const bankInput = this._parseBankAccountInput(data);

    return db.withTransaction(async (txDb) => {
      const rows = await txDb.exe('crearEmpleado', [
        companyId, employeeCode, nationalId, rif, ivssNo,
        firstName, lastName, birthDate, email, phone,
        hireDate, terminationDate, status,
      ]);
      const created = rows[0];

      let bankAccount = null;
      if (bankInput) {
        const bankRows = await txDb.exe('crearCuentaBancaria', [
          created.id, bankInput.bankName, bankInput.accountNo, bankInput.accountType, bankInput.currency,
        ]);
        bankAccount = bankRows[0];
      }

      await auditLogger.log({
        tableName: 'employee',
        rowId: created.id,
        action: 'INSERT',
        newData: { ...created, bankAccount },
        actor: context.username || 'system',
      }, txDb);

      return { ...created, bankAccount };
    });
  }

  // Actualiza los datos básicos de un empleado existente
  async actualizar(rawDto = {}, rawContext = {}) {
    const { dto, context } = unwrapDto(rawDto, rawContext);
    const data = requireObject(dto);

    const id = requirePositiveInt(data.id, 'id');
    const prev = await this._requireEmpleado(id);

    const employeeCode = data.employeeCode !== undefined
      ? requireText(data.employeeCode, 'Código de empleado', { min: 1, max: 40 })
      : prev.employeeCode;
    const nationalId = data.nationalId !== undefined
      ? requireCedula(data.nationalId, 'Cédula')
      : prev.nationalId;
    const rif = data.rif !== undefined ? optionalRif(data.rif, 'RIF') : prev.rif;
    const ivssNo = data.ivssNo !== undefined ? optionalText(data.ivssNo, 'N° IVSS', { min: 2, max: 50 }) : prev.ivssNo;
    const firstName = data.firstName !== undefined
      ? requireText(data.firstName, 'Nombre', { min: 2, max: 100 })
      : prev.firstName;
    const lastName = data.lastName !== undefined
      ? requireText(data.lastName, 'Apellido', { min: 2, max: 100 })
      : prev.lastName;
    const birthDate = data.birthDate !== undefined ? optionalIsoDate(data.birthDate, 'Fecha de nacimiento') : prev.birthDate;
    const email = data.email !== undefined ? optionalEmail(data.email, 'Correo') : prev.email;
    const phone = data.phone !== undefined ? optionalText(data.phone, 'Teléfono', { min: 7, max: 30 }) : prev.phone;
    const hireDate = data.hireDate !== undefined ? requireIsoDate(data.hireDate, 'Fecha de ingreso') : prev.hireDate;
    const terminationDate = data.terminationDate !== undefined
      ? optionalIsoDate(data.terminationDate, 'Fecha de egreso')
      : prev.terminationDate;
    assertDateRange(hireDate, terminationDate, 'Fecha de ingreso', 'Fecha de egreso');
    const status = data.status !== undefined
      ? requireEnum(data.status, EMPLOYEE_STATUSES, 'status')
      : prev.status;
    const bankInput = this._parseBankAccountInput(data);

    return db.withTransaction(async (txDb) => {
      const rows = await txDb.exe('actualizarEmpleado', [
        id, employeeCode, nationalId, rif, ivssNo,
        firstName, lastName, birthDate, email, phone,
        hireDate, terminationDate, status,
      ]);
      const updated = rows[0];

      let bankAccount = null;
      if (bankInput) {
        await txDb.exe('desactivarCuentaPrimaria', [id]);
        const bankRows = await txDb.exe('crearCuentaBancaria', [
          id, bankInput.bankName, bankInput.accountNo, bankInput.accountType, bankInput.currency,
        ]);
        bankAccount = bankRows[0];
      }

      await auditLogger.log({
        tableName: 'employee',
        rowId: id,
        action: 'UPDATE',
        oldData: prev,
        newData: bankAccount ? { ...updated, bankAccount } : updated,
        actor: context.username || 'system',
      }, txDb);

      return bankAccount ? { ...updated, bankAccount } : updated;
    });
  }

  // Cambia el estado laboral de un empleado y gestiona la fecha de egreso
  async cambiarEstado(rawDto = {}, rawContext = {}) {
    const { dto, context } = unwrapDto(rawDto, rawContext);
    const data = requireObject(dto);

    const id = requirePositiveInt(data.id, 'id');
    const prev = await this._requireEmpleado(id);
    const status = requireEnum(data.status, EMPLOYEE_STATUSES, 'status');

    let terminationDate = data.terminationDate !== undefined
      ? optionalIsoDate(data.terminationDate, 'Fecha de egreso')
      : prev.terminationDate;

    if (status === 'TERMINATED' && !terminationDate) {
      terminationDate = todayIsoDate();
    } else if (status === 'ACTIVE' && data.terminationDate === undefined) {
      terminationDate = null;
    }
    assertDateRange(prev.hireDate, terminationDate, 'Fecha de ingreso', 'Fecha de egreso');

    const rows = await db.exe('cambiarEstadoEmpleado', [id, status, terminationDate]);
    const updated = rows[0];

    await auditLogger.log({
      tableName: 'employee',
      rowId: id,
      action: 'UPDATE',
      oldData: { status: prev.status, terminationDate: prev.terminationDate },
      newData: { status: updated.status, terminationDate: updated.terminationDate },
      actor: context.username || 'system',
    });

    return updated;
  }

  // Lista el historial de términos laborales de un empleado
  async listarTerminos(rawDto = {}, rawContext = {}) {
    const { dto } = unwrapDto(rawDto, rawContext);
    const data = requireObject(dto);

    const employeeId = requirePositiveInt(data.employeeId ?? data.id, 'employeeId');
    await this._requireEmpleado(employeeId);

    return db.exe('listarTerminosEmpleado', [employeeId]);
  }

  // Asigna nuevas condiciones salariales validando jornada LOTTT y sin solapamientos
  async asignarTerminos(rawDto = {}, rawContext = {}) {
    const { dto, context } = unwrapDto(rawDto, rawContext);
    const data = requireObject(dto);

    const employeeId = requirePositiveInt(data.employeeId, 'employeeId');
    const emp = await this._requireEmpleado(employeeId);

    const departmentId = optionalPositiveInt(data.departmentId, 'departmentId');
    const positionId = optionalPositiveInt(data.positionId, 'positionId');
    await this._assertOrgBelongsToCompany(emp.companyId, departmentId, positionId);

    const salaryType = requireEnum(data.salaryType, SALARY_TYPES, 'salaryType');
    const salaryAmount = requireNumber(data.salaryAmount, 'Monto salarial', { min: 0, allowZero: false });
    const currency = optionalEnum(data.currency, CURRENCIES, 'currency') || 'USD';
    const payFrequency = requireEnum(data.payFrequency, PAY_FREQUENCIES, 'payFrequency');
    const shift = optionalEnum(data.shift, SHIFTS, 'shift') || 'DAY';

    const defaultHours = { DAY: [40, 8], NIGHT: [35, 7], MIXED: [37.5, 7.5] }[shift];
    const weeklyHours = optionalNumber(data.weeklyHours, 'Horas semanales', { min: 1, max: 44 }) ?? defaultHours[0];
    const dailyHours = optionalNumber(data.dailyHours, 'Horas diarias', { min: 1, max: 12 }) ?? defaultHours[1];
    validateLotttSchedule(shift, weeklyHours, dailyHours);

    const effectiveFrom = requireIsoDate(data.effectiveFrom, 'Fecha de vigencia');
    const effectiveTo = optionalIsoDate(data.effectiveTo, 'Fecha fin de vigencia');
    assertDateRange(effectiveFrom, effectiveTo, 'Fecha de vigencia', 'Fecha fin de vigencia');
    const closePrevious = data.closePrevious !== false;

    return db.withTransaction(async (txDb) => {
      if (closePrevious) {
        await txDb.exe('cerrarTerminoAbierto', [employeeId, effectiveFrom]);
      }

      const rows = await txDb.exe('asignarTerminosEmpleado', [
        employeeId, departmentId, positionId,
        salaryType, salaryAmount, currency, payFrequency,
        shift, weeklyHours, dailyHours,
        effectiveFrom, effectiveTo,
      ]);
      const created = rows[0];

      await auditLogger.log({
        tableName: 'employment_terms',
        rowId: created.id,
        action: 'INSERT',
        newData: created,
        actor: context.username || 'system',
      }, txDb);

      return created;
    });
  }

  // Registra el porcentaje de retención ISLR (AR-I) declarado por el empleado
  async guardarISLR(rawDto = {}, rawContext = {}) {
    const { dto, context } = unwrapDto(rawDto, rawContext);
    const data = requireObject(dto);

    const employeeId = requirePositiveInt(data.employeeId, 'employeeId');
    await this._requireEmpleado(employeeId);

    const percentage = requireNumber(data.percentage, 'Porcentaje ISLR (0 a 1)', { min: 0, max: 1 });
    const effectiveFrom = requireIsoDate(data.effectiveFrom, 'Fecha de vigencia');
    const effectiveTo = optionalIsoDate(data.effectiveTo, 'Fecha fin de vigencia');
    assertDateRange(effectiveFrom, effectiveTo, 'Fecha de vigencia', 'Fecha fin de vigencia');
    const declaredOn = optionalIsoDate(data.declaredOn, 'Fecha de declaración') || todayIsoDate();

    return db.withTransaction(async (txDb) => {
      await txDb.exe('cerrarISLRAbierto', [employeeId, effectiveFrom]);

      const rows = await txDb.exe('guardarISLREmpleado', [
        employeeId, percentage, declaredOn, effectiveFrom, effectiveTo,
      ]);
      const created = rows[0];

      await auditLogger.log({
        tableName: 'employee_islr_withholding',
        rowId: created.id,
        action: 'INSERT',
        newData: created,
        actor: context.username || 'system',
      }, txDb);

      return created;
    });
  }

  // Verifica y retorna un empleado existente o lanza NotFoundError
  async _requireEmpleado(id) {
    const rows = await db.exe('getEmpleadoById', [id]);
    if (!rows[0]) {
      throw new NotFoundError(`Empleado ${id} no encontrado`);
    }
    return rows[0];
  }

  // Valida que departamento y cargo existan y pertenezcan a la empresa del empleado
  async _assertOrgBelongsToCompany(companyId, departmentId, positionId) {
    if (departmentId) {
      const deptRows = await db.exe('getDepartamentoById', [departmentId]);
      if (!deptRows[0]) throw new NotFoundError(`Departamento ${departmentId} no encontrado`);
      if (deptRows[0].companyId !== companyId) {
        throw new ValidationError('El departamento no pertenece a la empresa del empleado');
      }
    }
    if (positionId) {
      const posRows = await db.exe('getCargoById', [positionId]);
      if (!posRows[0]) throw new NotFoundError(`Cargo ${positionId} no encontrado`);
      if (posRows[0].companyId !== companyId) {
        throw new ValidationError('El cargo no pertenece a la empresa del empleado');
      }
    }
  }

  // Normaliza los datos opcionales de cuenta bancaria SUDEBAN de 20 dígitos
  _parseBankAccountInput(data) {
    const src = data.bankAccount && typeof data.bankAccount === 'object' ? data.bankAccount : data;
    const accountNo = optionalBankAccount(src.accountNo, 'Cuenta bancaria');
    const bankName = optionalText(src.bankName, 'Banco', { min: 2, max: 100 });

    if (!accountNo && !bankName) {
      return null;
    }
    if (!accountNo || !bankName) {
      throw new ValidationError('Para registrar cuenta bancaria debe indicar bankName y accountNo (20 dígitos)');
    }

    return {
      bankName,
      accountNo,
      accountType: optionalText(src.accountType, 'Tipo de cuenta', { min: 2, max: 30 }) || 'CORRIENTE',
      currency: optionalEnum(src.currency ?? src.bankCurrency, CURRENCIES, 'Moneda bancaria') || 'VES',
    };
  }
}

module.exports = Empleado;
