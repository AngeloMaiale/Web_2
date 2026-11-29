'use strict';
const path = require('path');
const db = require('../db/DBComponent');
const logger = require('../../core/Logger');
const { assertFound, ValidationError, NotFoundError } = require('../../core/Errors');

// Administra el catálogo txMap, los permisos en caché Map y la invocación por reflexión de los B.O.
class Security {
  constructor() {
    this.permissionMethodMap = new Map();
    this.permissionOptionMap = new Map();
    this.txMap = new Map();
    this.roleCodeById = new Map();
    this.allOptions = [];
    this.loaded = false;
    this._loadingPromise = null;
  }

  // Genera la llave única de permiso de método en caché
  static methodKey(subsystem, className, method, profile) {
    return `${subsystem}_${className}_${method}_${profile}`;
  }

  // Genera la llave única de permiso de opción de menú en caché
  static optionKey(subsystem, option, profile) {
    return `${subsystem}_${option}_${profile}`;
  }

  // Consulta booleana O(1) de permiso sobre un método
  getPermissionMethod(key) {
    return this.permissionMethodMap.get(String(key)) === true;
  }

  // Consulta booleana O(1) de permiso sobre una opción
  getPermissionOption(key) {
    return this.permissionOptionMap.get(String(key)) === true;
  }

  // Actualiza un permiso de método en BD y caché en tiempo real
  async setPermissionMethod(input) {
    return this._setPermission('method', input);
  }

  // Actualiza un permiso de opción en BD y caché en tiempo real
  async setPermissionOption(input) {
    return this._setPermission('option', input);
  }

  // Garantiza que la configuración de seguridad esté cargada desde BD
  async ensureLoaded() {
    if (this.loaded) return;
    if (!this._loadingPromise) {
      this._loadingPromise = this.loadPermission().finally(() => {
        this._loadingPromise = null;
      });
    }
    await this._loadingPromise;
  }

  // Carga métodos, instancias de B.O., roles, opciones y permisos desde PostgreSQL
  async loadPermission() {
    const [methods, roles, methodPermRows, optionPermRows, options] = await Promise.all([
      db.exe('getAllBOMethods', []),
      db.exe('listRoles', []),
      db.exe('getPermissionMethods', []),
      db.exe('getPermissionOptions', []),
      db.exe('getAllOptions', []),
    ]);

    this.txMap.clear();
    this.roleCodeById.clear();
    for (const r of roles) {
      this.roleCodeById.set(Number(r.id), r.code);
    }

    const boInstances = new Map();
    for (const row of methods) {
      const tx = Number(row.tx);
      const subsystem = row.subsystem;
      const className = row.class;
      const method = row.method;
      const boKey = `${subsystem}/${className}`;

      let instance = boInstances.get(boKey);
      if (instance === undefined) {
        // Cada subsistema aloja sus Business Objects en src/subsystems/<subsystem>/bo/<Class>.js
        const boPath = path.join(__dirname, '..', subsystem, 'bo', className);
        try {
          const BOClass = require(boPath);
          instance = new BOClass();
          boInstances.set(boKey, instance);
        } catch (err) {
          logger.warn(`B.O. aún no disponible para ${boKey} (tx ${tx}): ${err.message}`);
          instance = null;
          boInstances.set(boKey, null);
        }
      }

      this.txMap.set(tx, {
        tx,
        methodId: row.method_id,
        subsystem,
        class: className,
        method,
        instance,
      });
    }

    this.permissionMethodMap.clear();
    for (const row of methodPermRows) {
      if (row.role) {
        this._setMapEntry(this.permissionMethodMap, Security.methodKey(row.subsystem, row.class, row.method, row.role), true);
      }
    }

    this.permissionOptionMap.clear();
    for (const row of optionPermRows) {
      if (row.role) {
        this._setMapEntry(this.permissionOptionMap, Security.optionKey(row.subsystem, row.option, row.role), true);
      }
    }

    this.allOptions = options;
    this.loaded = true;

    logger.info('Seguridad inicializada desde BD', {
      txCount: this.txMap.size,
      methodPermCount: this.permissionMethodMap.size,
      optionPermCount: this.permissionOptionMap.size,
    });
  }

  // Verifica si alguno de los perfiles indicados tiene permiso para ejecutar la transacción tx
  hasPermission(profiles, tx) {
    if (!profiles) return false;
    const txNum = Number(tx);
    if (!Number.isInteger(txNum) || txNum <= 0) return false;

    const txInfo = this.txMap.get(txNum);
    if (!txInfo) return false;

    const profileList = Array.isArray(profiles) ? profiles : [profiles];
    return profileList.some((p) => {
      const roleCode = this._resolveRoleCode(p);
      if (!roleCode) return false;
      const key = Security.methodKey(txInfo.subsystem, txInfo.class, txInfo.method, roleCode);
      return this.getPermissionMethod(key);
    });
  }

  // Retorna las opciones de menú autorizadas para los perfiles indicados
  getAllowedOptions(profiles) {
    if (!profiles) return [];
    const profileList = Array.isArray(profiles) ? profiles : [profiles];
    const allowed = [];

    for (const opt of this.allOptions) {
      const ok = profileList.some((p) => {
        const roleCode = this._resolveRoleCode(p);
        if (!roleCode) return false;
        const key = Security.optionKey(opt.subsystem, opt.option, roleCode);
        return this.getPermissionOption(key);
      });
      if (ok) {
        allowed.push({ subsystem: opt.subsystem, option: opt.option });
      }
    }
    return allowed;
  }

  // Resuelve la transacción por tx y ejecuta el método del B.O. por reflexión manteniendo ...params
  async executeMethod(jsonData, context = {}) {
    const txNum = Number(jsonData?.tx);
    if (!Number.isInteger(txNum) || txNum <= 0) {
      throw new ValidationError('El código de transacción (tx) debe ser un entero positivo');
    }

    const txInfo = this.txMap.get(txNum);
    if (!txInfo) {
      throw new NotFoundError(`Transacción ${txNum} no registrada`);
    }

    const { instance, method, subsystem, class: className } = txInfo;
    if (!instance || typeof instance[method] !== 'function') {
      throw new NotFoundError(`El método '${method}' de ${subsystem}/${className} aún no está implementado`);
    }

    const rawParams = jsonData?.params;
    const params = Array.isArray(rawParams)
      ? (rawParams.length > 0 ? rawParams : [{}])
      : [rawParams ?? {}];

    return await instance[method](...params, context);
  }

  // Resuelve el código de rol a partir de un objeto perfil, roleId o string
  _resolveRoleCode(profile) {
    if (typeof profile === 'object' && profile !== null) {
      return profile.role || profile.roleCode || this.roleCodeById.get(Number(profile.roleId)) || null;
    }
    const asNum = Number(profile);
    if (Number.isInteger(asNum) && this.roleCodeById.has(asNum)) {
      return this.roleCodeById.get(asNum);
    }
    return typeof profile === 'string' && profile.trim() ? profile.trim() : null;
  }

  // Inserta o elimina una entrada booleana en el mapa especificado
  _setMapEntry(map, key, allowed) {
    if (allowed === false) {
      map.delete(String(key));
    } else {
      map.set(String(key), true);
    }
  }

  // Persiste un permiso de método u opción en BD y sincroniza la caché en memoria
  async _setPermission(kind, input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new ValidationError('Parámetro inválido para actualización de permiso');
    }

    const isMethod = kind === 'method';
    const targetField = isMethod ? 'methodId' : 'optionId';
    const roleId = Number(input.roleId);
    const targetId = Number(input[targetField]);
    const allowed = input.allowed !== false;

    if (!Number.isInteger(roleId) || roleId <= 0 || !Number.isInteger(targetId) || targetId <= 0) {
      throw new ValidationError(`roleId y ${targetField} deben ser enteros positivos`);
    }

    const [roleRows, targetRows] = await Promise.all([
      db.exe('getRoleById', [roleId]),
      db.exe(isMethod ? 'getMethodById' : 'getOptionById', [targetId]),
    ]);
    const role = assertFound(roleRows, `Rol ${roleId} no encontrado`);
    const target = assertFound(
      targetRows,
      isMethod ? `Método ${targetId} no encontrado` : `Opción ${targetId} no encontrada`
    );

    const queryName = isMethod
      ? (allowed ? 'grantMethodPermission' : 'revokeMethodPermission')
      : (allowed ? 'grantOptionPermission' : 'revokeOptionPermission');
    await db.exe(queryName, [roleId, targetId]);

    this.roleCodeById.set(Number(role.id), role.code);
    if (isMethod) {
      const key = Security.methodKey(target.subsystem, target.class, target.method, role.code);
      this._setMapEntry(this.permissionMethodMap, key, allowed);
    } else {
      const key = Security.optionKey(target.subsystem, target.option, role.code);
      this._setMapEntry(this.permissionOptionMap, key, allowed);
    }

    return { roleId, [targetField]: targetId, allowed };
  }
}

module.exports = new Security();
