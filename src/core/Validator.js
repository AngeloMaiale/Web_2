'use strict';
const { ValidationError, BusinessRuleError, ForbiddenError } = require('./Errors');

const RIF_REGEX = /^[JVEGP]-\d{8}-\d$/;
const CEDULA_REGEX = /^[VE]-\d{6,9}$/;
const BANK_ACCOUNT_REGEX = /^\d{20}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ISO_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

const LOTTT_LIMITS = {
  DAY: { maxWeekly: 40, maxDaily: 8 },
  NIGHT: { maxWeekly: 35, maxDaily: 7 },
  MIXED: { maxWeekly: 37.5, maxDaily: 7.5 },
};

// Determina si un valor opcional debe tratarse como vacío (null, undefined o solo espacios)
function isBlankOptional(value) {
  return value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
}

// Redondea un número a 2 decimales
function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

// Verifica que la entrada principal sea un objeto plano
function requireObject(value, label = 'params') {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ValidationError(`${label} debe ser un objeto JSON válido`);
  }
  return value;
}

// Valida una cadena obligatoria con longitud mínima y máxima
function requireText(value, label, { min = 1, max = 255 } = {}) {
  if (typeof value !== 'string') {
    throw new ValidationError(`${label} es obligatorio`);
  }
  const clean = value.trim();
  if (clean.length < min || clean.length > max) {
    throw new ValidationError(`${label} debe tener entre ${min} y ${max} caracteres`);
  }
  return clean;
}

// Valida una cadena opcional retornando null si está vacía o en blanco
function optionalText(value, label, { min = 1, max = 255 } = {}) {
  if (isBlankOptional(value)) {
    return null;
  }
  return requireText(value, label, { min, max });
}

// Valida un entero positivo obligatorio
function requirePositiveInt(value, label) {
  const num = Number(value);
  if (!Number.isInteger(num) || num <= 0) {
    throw new ValidationError(`${label} debe ser un entero positivo`);
  }
  return num;
}

// Valida un entero positivo opcional
function optionalPositiveInt(value, label) {
  if (isBlankOptional(value)) {
    return null;
  }
  return requirePositiveInt(value, label);
}

// Valida un número finito obligatorio dentro de un rango
function requireNumber(value, label, { min = 0, max = Number.MAX_SAFE_INTEGER, allowZero = true } = {}) {
  if (isBlankOptional(value)) {
    throw new ValidationError(`${label} es obligatorio`);
  }
  const num = Number(value);
  if (!Number.isFinite(num)) {
    throw new ValidationError(`${label} debe ser un número válido`);
  }
  if (!allowZero && num <= 0) {
    throw new ValidationError(`${label} debe ser mayor a 0`);
  }
  if (num < min || num > max) {
    throw new ValidationError(`${label} debe estar entre ${min} y ${max}`);
  }
  return num;
}

// Valida un número finito opcional
function optionalNumber(value, label, options = {}) {
  if (isBlankOptional(value)) {
    return null;
  }
  return requireNumber(value, label, options);
}

// Valida que un valor pertenezca a una lista permitida
function requireEnum(value, allowedValues, label) {
  if (typeof value !== 'string' || !allowedValues.includes(value)) {
    throw new ValidationError(`${label} debe ser uno de: ${allowedValues.join(', ')}`);
  }
  return value;
}

// Valida un enum opcional
function optionalEnum(value, allowedValues, label) {
  if (isBlankOptional(value)) {
    return null;
  }
  return requireEnum(value, allowedValues, label);
}

// Valida un booleano obligatorio
function requireBoolean(value, label) {
  if (typeof value !== 'boolean') {
    throw new ValidationError(`${label} debe ser booleano (true o false)`);
  }
  return value;
}

// Valida un booleano opcional retornando null si se omite
function optionalBoolean(value, label) {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  return requireBoolean(value, label);
}

// Valida un arreglo opcional de valores enum sin duplicados
function optionalEnumArray(value, allowedValues, label) {
  if (value === undefined || value === null) {
    return null;
  }
  if (!Array.isArray(value) || value.length === 0) {
    throw new ValidationError(`${label} debe ser un arreglo no vacío`);
  }
  const clean = value.map((item) => requireEnum(item, allowedValues, label));
  return [...new Set(clean)];
}

// Valida una fecha calendario real en formato YYYY-MM-DD
function requireIsoDate(value, label) {
  if (typeof value !== 'string') {
    throw new ValidationError(`${label} debe tener formato YYYY-MM-DD`);
  }
  const clean = value.trim();
  const match = clean.match(ISO_DATE_REGEX);
  if (!match) {
    throw new ValidationError(`${label} debe tener formato YYYY-MM-DD`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) {
    throw new ValidationError(`${label} no es una fecha válida`);
  }
  return clean;
}

// Valida una fecha opcional en formato YYYY-MM-DD
function optionalIsoDate(value, label) {
  if (isBlankOptional(value)) {
    return null;
  }
  return requireIsoDate(value, label);
}

// Verifica que la fecha final no sea anterior a la inicial
function assertDateRange(startDate, endDate, startLabel = 'Fecha inicio', endLabel = 'Fecha fin') {
  if (startDate && endDate && endDate < startDate) {
    throw new ValidationError(`${endLabel} no puede ser anterior a ${startLabel}`);
  }
}

// Valida formato de RIF venezolano (J-12345678-9)
function requireRif(value, label = 'RIF') {
  const clean = requireText(value, label, { min: 11, max: 12 }).toUpperCase();
  if (!RIF_REGEX.test(clean)) {
    throw new ValidationError(`${label} debe tener formato válido (ej. J-12345678-9)`);
  }
  return clean;
}

// Valida un RIF opcional
function optionalRif(value, label = 'RIF') {
  if (isBlankOptional(value)) {
    return null;
  }
  return requireRif(value, label);
}

// Valida formato de cédula venezolana (V-12345678 o E-12345678)
function requireCedula(value, label = 'Cédula') {
  const clean = requireText(value, label, { min: 8, max: 12 }).toUpperCase();
  if (!CEDULA_REGEX.test(clean)) {
    throw new ValidationError(`${label} debe tener formato válido (ej. V-12345678)`);
  }
  return clean;
}

// Valida formato de cuenta bancaria SUDEBAN opcional de 20 dígitos
function optionalBankAccount(value, label = 'Cuenta bancaria') {
  if (isBlankOptional(value)) {
    return null;
  }
  const clean = requireText(value, label, { min: 20, max: 20 });
  if (!BANK_ACCOUNT_REGEX.test(clean)) {
    throw new ValidationError(`${label} debe tener exactamente 20 dígitos numéricos`);
  }
  return clean;
}

// Valida formato de correo electrónico opcional
function optionalEmail(value, label = 'Correo') {
  if (isBlankOptional(value)) {
    return null;
  }
  const clean = requireText(value, label, { min: 5, max: 150 });
  if (!EMAIL_REGEX.test(clean)) {
    throw new ValidationError(`${label} no tiene un formato válido`);
  }
  return clean.toLowerCase();
}

// Verifica los topes de jornada laboral LOTTT según el turno
function validateLotttSchedule(shift, weeklyHours, dailyHours) {
  const limits = LOTTT_LIMITS[shift];
  if (!limits) {
    throw new ValidationError('Turno inválido (use DAY, NIGHT o MIXED)');
  }
  if (weeklyHours > limits.maxWeekly) {
    throw new BusinessRuleError(`La jornada ${shift} no puede superar ${limits.maxWeekly} horas semanales (LOTTT)`);
  }
  if (dailyHours > limits.maxDaily) {
    throw new BusinessRuleError(`La jornada ${shift} no puede superar ${limits.maxDaily} horas diarias (LOTTT)`);
  }
}

// Retorna la fecha local actual en formato YYYY-MM-DD
function todayIsoDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// Determina si el contexto corresponde al perfil de autoservicio EMPLOYEE
function isEmployeeRole(context) {
  if (context?.activeProfile?.role) {
    return context.activeProfile.role === 'EMPLOYEE';
  }
  const profiles = Array.isArray(context?.profiles) ? context.profiles : [];
  return profiles.length > 0 && profiles.every((p) => p.role === 'EMPLOYEE');
}

// Exige que el usuario EMPLOYEE tenga vinculado su employeeId
function requireOwnEmployeeId(context) {
  const empId = Number(context?.employeeId ?? context?.activeProfile?.employeeId);
  if (!Number.isInteger(empId) || empId <= 0) {
    throw new ForbiddenError('Su perfil de empleado no está vinculado a un trabajador');
  }
  return empId;
}

// Retorna el companyId restringido del perfil activo (null para ADMIN o perfiles globales)
function getScopedCompanyId(context) {
  const role = context?.activeProfile?.role;
  if (!role || role === 'ADMIN') {
    return null;
  }
  const companyId = Number(context?.activeProfile?.companyId);
  return Number.isInteger(companyId) && companyId > 0 ? companyId : null;
}

// Resuelve el companyId efectivo para filtros/creaciones respetando el alcance de empresa
function resolveScopedCompanyId(context, requestedCompanyId = null) {
  const scoped = getScopedCompanyId(context);
  if (scoped === null) {
    return requestedCompanyId ?? null;
  }
  if (requestedCompanyId !== null && requestedCompanyId !== undefined && Number(requestedCompanyId) !== scoped) {
    throw new ForbiddenError('No tiene permiso para acceder a información de otra empresa');
  }
  return scoped;
}

// Valida que un registro pertenezca a la empresa asignada al perfil activo
function assertCompanyScope(context, targetCompanyId) {
  const scoped = getScopedCompanyId(context);
  if (scoped !== null && Number(targetCompanyId) !== scoped) {
    throw new ForbiddenError('No tiene permiso para operar sobre registros de otra empresa');
  }
}

module.exports = {
  round2,
  todayIsoDate,
  isEmployeeRole,
  requireOwnEmployeeId,
  getScopedCompanyId,
  resolveScopedCompanyId,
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
  requireRif,
  optionalRif,
  requireCedula,
  optionalBankAccount,
  optionalEmail,
  validateLotttSchedule,
};
