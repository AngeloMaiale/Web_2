'use strict';
const db = require('../../db/DBComponent');
const auditLogger = require('../../../core/AuditLogger');
const { NotFoundError } = require('../../../core/Errors');
const {
  unwrapDto,
  requireObject,
  requireText,
  optionalText,
  requirePositiveInt,
  optionalPositiveInt,
  requireRif,
} = require('../../../core/Validator');

// Gestiona empresas, departamentos y cargos de la organización
class Empresa {
  // Lista todas las empresas registradas
  async listar(_rawDto = {}, _rawContext = {}) {
    return db.exe('listarEmpresas', []);
  }

  // Crea una nueva empresa y registra auditoría
  async crear(rawDto = {}, rawContext = {}) {
    const { dto, context } = unwrapDto(rawDto, rawContext);
    const data = requireObject(dto);

    const nombre = requireText(data.nombre ?? data.legalName, 'Nombre de la empresa', { min: 2, max: 150 });
    const rif = requireRif(data.rif, 'RIF');
    const ivssEmployerNo = optionalText(data.ivssEmployerNo, 'N° patronal IVSS', { min: 2, max: 50 });
    const address = optionalText(data.address, 'Dirección', { min: 2, max: 300 });

    const rows = await db.exe('crearEmpresa', [nombre, rif, ivssEmployerNo, address]);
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
  async actualizar(rawDto = {}, rawContext = {}) {
    const { dto, context } = unwrapDto(rawDto, rawContext);
    const data = requireObject(dto);

    const id = requirePositiveInt(data.id, 'id');
    const prevRows = await db.exe('getEmpresaById', [id]);
    const prev = prevRows[0];
    if (!prev) {
      throw new NotFoundError(`Empresa ${id} no encontrada`);
    }

    const rawNombre = data.nombre !== undefined ? data.nombre : data.legalName;
    const nombre = rawNombre !== undefined
      ? requireText(rawNombre, 'Nombre de la empresa', { min: 2, max: 150 })
      : prev.nombre;
    const rif = data.rif !== undefined
      ? requireRif(data.rif, 'RIF')
      : prev.rif;
    const ivssEmployerNo = data.ivssEmployerNo !== undefined
      ? optionalText(data.ivssEmployerNo, 'N° patronal IVSS', { min: 2, max: 50 })
      : prev.ivssEmployerNo;
    const address = data.address !== undefined
      ? optionalText(data.address, 'Dirección', { min: 2, max: 300 })
      : prev.address;

    const rows = await db.exe('actualizarEmpresa', [id, nombre, rif, ivssEmployerNo, address]);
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
  async listarDepartamentos(rawDto = {}, rawContext = {}) {
    return this._listarPorEmpresa('listarDepartamentos', rawDto, rawContext);
  }

  // Crea un departamento asociado a una empresa
  async crearDepartamento(rawDto = {}, rawContext = {}) {
    return this._crearEnEmpresa({
      queryName: 'crearDepartamento',
      tableName: 'department',
      label: 'Nombre del departamento',
    }, rawDto, rawContext);
  }

  // Lista los cargos filtrando opcionalmente por empresa
  async listarCargos(rawDto = {}, rawContext = {}) {
    return this._listarPorEmpresa('listarCargos', rawDto, rawContext);
  }

  // Crea un cargo asociado a una empresa
  async crearCargo(rawDto = {}, rawContext = {}) {
    return this._crearEnEmpresa({
      queryName: 'crearCargo',
      tableName: 'job_position',
      label: 'Nombre del cargo',
    }, rawDto, rawContext);
  }

  // Consulta catálogos organizacionales filtrados por companyId opcional
  async _listarPorEmpresa(queryName, rawDto, rawContext) {
    const { dto } = unwrapDto(rawDto, rawContext);
    const data = requireObject(dto);
    const companyId = optionalPositiveInt(data.companyId, 'companyId');
    return db.exe(queryName, [companyId]);
  }

  // Valida la empresa padre, inserta la entidad y registra auditoría
  async _crearEnEmpresa({ queryName, tableName, label }, rawDto, rawContext) {
    const { dto, context } = unwrapDto(rawDto, rawContext);
    const data = requireObject(dto);

    const companyId = requirePositiveInt(data.companyId, 'companyId');
    const name = requireText(data.name ?? data.nombre, label, { min: 2, max: 120 });

    const companyRows = await db.exe('getEmpresaById', [companyId]);
    if (!companyRows[0]) {
      throw new NotFoundError(`Empresa ${companyId} no encontrada`);
    }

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
