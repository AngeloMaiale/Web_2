'use strict';
const db = require('../../db/DBComponent');
const auditLogger = require('../../../core/AuditLogger');
const { assertFound } = require('../../../core/Errors');
const {
  getScopedCompanyId,
  resolveScopedCompanyId,
  assertCompanyScope,
  requireObject,
  requireText,
  optionalText,
  requirePositiveInt,
  optionalPositiveInt,
  requireRif,
} = require('../../../core/Validator');

// Gestiona empresas, departamentos y cargos de la organización (tx 1-7)
class Empresa {
  // Lista las empresas registradas (restringido a la empresa del perfil si no es ADMIN)
  async listar(_dto = {}, context = {}) {
    const companyId = getScopedCompanyId(context);
    return db.exe('listarEmpresas', [companyId]);
  }

  // Crea una nueva empresa y registra auditoría
  async crear(dto = {}, context = {}) {
    const data = requireObject(dto);

    const legalName = requireText(data.legalName ?? data.nombre, 'Nombre de la empresa', { min: 2, max: 150 });
    const rif = requireRif(data.rif, 'RIF');
    const ivssEmployerNo = optionalText(data.ivssEmployerNo, 'N° patronal IVSS', { min: 2, max: 50 });
    const address = optionalText(data.address, 'Dirección', { min: 2, max: 300 });

    const rows = await db.exe('crearEmpresa', [legalName, rif, ivssEmployerNo, address]);
    const created = rows[0];

    await auditLogger.log({
      tableName: 'company',
      rowId: created.id,
      action: 'INSERT',
      newData: created,
      actor: context.username || 'system',
    });

    return created;
  }

  // Actualiza los datos de una empresa existente
  async actualizar(dto = {}, context = {}) {
    const data = requireObject(dto);

    const id = requirePositiveInt(data.id, 'id');
    assertCompanyScope(context, id);
    const prev = assertFound(await db.exe('getEmpresaById', [id]), `Empresa ${id} no encontrada`);

    const rawName = data.legalName !== undefined ? data.legalName : data.nombre;
    const legalName = rawName !== undefined
      ? requireText(rawName, 'Nombre de la empresa', { min: 2, max: 150 })
      : prev.legalName;
    const rif = data.rif !== undefined
      ? requireRif(data.rif, 'RIF')
      : prev.rif;
    const ivssEmployerNo = data.ivssEmployerNo !== undefined
      ? optionalText(data.ivssEmployerNo, 'N° patronal IVSS', { min: 2, max: 50 })
      : prev.ivssEmployerNo;
    const address = data.address !== undefined
      ? optionalText(data.address, 'Dirección', { min: 2, max: 300 })
      : prev.address;

    const rows = await db.exe('actualizarEmpresa', [id, legalName, rif, ivssEmployerNo, address]);
    const updated = rows[0];

    await auditLogger.log({
      tableName: 'company',
      rowId: id,
      action: 'UPDATE',
      oldData: prev,
      newData: updated,
      actor: context.username || 'system',
    });

    return updated;
  }

  // Lista los departamentos filtrando opcionalmente por empresa
  async listarDepartamentos(dto = {}, context = {}) {
    return this._listarPorEmpresa('listarDepartamentos', dto, context);
  }

  // Crea un departamento asociado a una empresa
  async crearDepartamento(dto = {}, context = {}) {
    return this._crearEnEmpresa({
      queryName: 'crearDepartamento',
      tableName: 'department',
      label: 'Nombre del departamento',
    }, dto, context);
  }

  // Lista los cargos filtrando opcionalmente por empresa
  async listarCargos(dto = {}, context = {}) {
    return this._listarPorEmpresa('listarCargos', dto, context);
  }

  // Crea un cargo asociado a una empresa
  async crearCargo(dto = {}, context = {}) {
    return this._crearEnEmpresa({
      queryName: 'crearCargo',
      tableName: 'job_position',
      label: 'Nombre del cargo',
    }, dto, context);
  }

  // Consulta catálogos organizacionales filtrados por companyId opcional o alcance del perfil
  async _listarPorEmpresa(queryName, dto, context) {
    const data = requireObject(dto);
    const companyId = resolveScopedCompanyId(context, optionalPositiveInt(data.companyId, 'companyId'));
    return db.exe(queryName, [companyId]);
  }

  // Valida la empresa padre, inserta la entidad y registra auditoría
  async _crearEnEmpresa({ queryName, tableName, label }, dto, context) {
    const data = requireObject(dto);

    const companyId = resolveScopedCompanyId(context, requirePositiveInt(data.companyId, 'companyId'));
    const name = requireText(data.name ?? data.nombre, label, { min: 2, max: 120 });

    assertFound(await db.exe('getEmpresaById', [companyId]), `Empresa ${companyId} no encontrada`);

    const rows = await db.exe(queryName, [companyId, name]);
    const created = rows[0];

    await auditLogger.log({
      tableName,
      rowId: created.id,
      action: 'INSERT',
      newData: created,
      actor: context.username || 'system',
    });

    return created;
  }
}

module.exports = Empresa;
