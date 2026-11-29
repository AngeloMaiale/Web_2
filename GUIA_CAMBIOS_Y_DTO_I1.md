# Guía de Compatibilidad, Patrón DTO y Cambios Aplicados (Integrante 1 + SQL)

Este documento resume los ajustes realizados sobre los módulos de **Core, Sesión JWT, Seguridad, B.O. de Seguridad y Esquemas SQL** para unificar el contrato con el subsistema de Nómina, corregir fallas detectadas en pruebas y mantener el esquema de ejecución por reflexión en `Security.executeMethod`.

---

## 1. ¿Por qué usar el patrón DTO en todos los Business Objects?

En el patrón **DTO (Data Transfer Object)**, todos los métodos de todos los Business Objects (`nomina/*` y `seguridad/*`) reciben una firma uniforme de 2 argumentos:

```js
async nombreMetodo(dto = {}, context = {})
```

### Ventajas frente a parámetros posicionales sueltos (`(arg1, arg2, arg3, ..., context)`)
1. **Un solo contrato para el Frontend y Postman**: toda llamada a `POST /api/toProcess` envía siempre `{ "tx": <numero>, "params": { ... } }` (o sin `params` si no requiere filtros). El cliente no tiene que recordar qué `tx` usa arreglo `[a, b]` y cuál usa objeto `{ a, b }`.
2. **Estabilidad ante campos opcionales**: en nómina y administración de usuarios hay métodos con 6 a 13 campos (muchos opcionales). Con DTO, enviar `{ id: 2, active: false }` actualiza solo lo necesario sin obligar al cliente a construir arreglos posicionales llenos de `null`.
3. **Evita corrupción silenciosa de `context`**: cuando un método posicional tiene argumentos opcionales al final (por ejemplo `actualizarPermisoMetodo(roleId, methodId, allowed = true, context = {})`) y el cliente omite `allowed` enviando `[2, 5]`, al propagar `...params, context` el objeto `context` cae dentro de `allowed` (evaluándose como `true`) y el `context` real llega como `undefined` (rompiendo el `actor` en `audit_log`). Con DTO `(dto, context)`, `context` siempre ocupa el segundo argumento.
4. **Elimina código parche en los B.O.**: ya no hace falta detectar manualmente si `dto` fue desplazado por `context` en cada método.

---

## 2. Por qué DTO **NO** rompe el esquema esperado de `Security.executeMethod`

El esquema arquitectónico esperado del sistema sigue este flujo exacto:

1. El cliente realiza `POST /api/toProcess` enviando `{ tx, params }`, ocultando `{ subsystem, class, method }`.
2. `Security` resuelve `tx` mediante `txMap` (cargado desde `method` / `class` / `subsystem` en PostgreSQL) hacia `{ subsystem, class, method, instance }`.
3. La carga de clases e instanciación se realiza dinámicamente desde su ruta (`require(boPath)` y `new BOClass()`).
4. `Security.executeMethod(jsonData, context)` invoca dinámicamente el método por su nombre usando **reflexión en JavaScript**:
   `instance[method](...params, context)`

### Por qué funciona sin romper `...params` ni la reflexión
- **La reflexión depende de `instance[method](...)`, no de que `params` sea un arreglo posicional**: en JavaScript, invocar `instance[method](...params, context)` con `params = [{ ... }]` (un DTO dentro del arreglo de argumentos) sigue resolviendo la clase dinámicamente y llamando al método por nombre mediante `instance[method]`.
- **Qué fallaba antes en `executeMethod`**:
  ```js
  // Antes: si jsonData.params era undefined (o []), params quedaba en []
  // y instance[method](...[], context) pasaba context como 1er argumento.
  const params = Array.isArray(jsonData.params)
    ? jsonData.params
    : (jsonData.params !== undefined ? [jsonData.params] : []);
  ```
- **Cómo quedó ahora manteniendo `...params`**:
  ```js
  const rawParams = jsonData?.params;
  const params = Array.isArray(rawParams)
    ? (rawParams.length > 0 ? rawParams : [{}])
    : [rawParams ?? {}];

  return await instance[method](...params, context);
  ```
  - Si `params` es `{ ... }` (DTO) → `params` vale `[{ ... }]` → `instance[method]({ ... }, context)`.
  - Si `params` se omite (`undefined`, `null` o `[]`) → `params` vale `[{}]` → `instance[method]({}, context)` (`context` nunca se desplaza).
  - Si alguna prueba puntual envía un arreglo no vacío `[a, b]` → `...params` sigue propagando `a, b, context` exactamente igual que antes.

---

## 3. Cambios realizados en los archivos de Integrante 1

### A. Business Objects de Seguridad (`Usuario.js`, `Permiso.js` y `seguridad.yaml`)
- **`src/subsystems/seguridad/bo/Usuario.js`**:
  - Unificados `actualizar`, `asignarPerfil` y `cambiarPassword` al patrón `(dto = {}, context = {})`, igual que `listar` y `crear`.
  - Ejemplos de payload ahora uniformes:
    - `tx 72` (`actualizar`): `{ "id": 2, "email": "nuevo@demo.local", "active": false }` (permite limpiar `email` enviando `null` o `""`).
    - `tx 73` (`asignarPerfil`): `{ "userId": 2, "roleId": 3, "displayName": "Trabajador", "companyId": 1, "employeeId": 1 }`.
    - `tx 74` (`cambiarPassword`): `{ "userId": 2, "newPassword": "..." }`.
  - Agregada validación de formato de correo (`optionalEmail`), enteros positivos y existencia en BD (`userId`, `roleId`, `companyId`, `employeeId`) usando `Validator.js` y `assertFound`.
- **`src/subsystems/db/queries/seguridad.yaml`**:
  - En `updateUser`, reemplazado `COALESCE($2, email)` / `COALESCE($3, active)` por asignación directa `$2` y `$3` (previa lectura de `prev` en `Usuario.actualizar`), permitiendo borrar el correo cuando se envía `null`.
- **`src/subsystems/seguridad/bo/Permiso.js`**:
  - Unificados `actualizarPermisoMetodo` (`tx 81`) y `actualizarPermisoOpcion` (`tx 82`) a `(dto = {}, context = {})` con `{ roleId, methodId, allowed }` y `{ roleId, optionId, allowed }`.
  - Corregido el parseo de `allowed` con `optionalBoolean` (evita que `"false"` se evalúe como `true` con `Boolean("false")`).
  - Validado `limit` en `listarAuditoria` (`tx 83`) para evitar que un valor no numérico pase `NaN` a PostgreSQL.

### B. `src/subsystems/seguridad/Security.js`
- Conservado `...params` en `executeMethod` con protección para `params` vacío/omitido (`[rawParams ?? {}]`).
- Agregado `ensureLoaded()` aprovechando `this.loaded` (antes la propiedad no se leía), permitiendo reintento automático si PostgreSQL tardó en responder al arrancar el servidor.
- Unificados `setPermissionMethod` y `setPermissionOption` en un helper privado `_setPermission`, eliminando ramas muertas (`typeof input === 'string'` y `input.key`).
- Eliminada la doble inserción en `permissionMethodMap` y `permissionOptionMap` (antes guardaba cada permiso dos veces por `role.code` y `role.id`). Ahora la clave única es `role.code` con diccionario auxiliar `roleCodeById`, y se corrigió `hasPermission`/`getAllowedOptions` quitando el fallback erróneo `p.profileId`.

### C. Sesión JWT y Rutas Auth (`JwtSession.js`, `UserRepository.js`, `AuthService.js`, `authRoutes.js`)
- **`JwtSession.js`**:
  - Corregido bug crítico en `buildPayload`: `employeeId` ahora toma `activeProfile ? (activeProfile.employeeId ?? null) : null`. Antes, usando `?? userData.employeeId`, al cambiar de un perfil `EMPLOYEE` a `ADMIN` o `PAYROLL_MANAGER` el nuevo JWT heredaba el `employeeId` viejo.
  - Soportado cambio de perfil tanto por `role` como por `profileId`.
  - Removidos exports sin uso (`extractToken`, `verifyToken`, `hasSession`) y limpieza en `AuthService.js` (`ValidationError`, `AuthError`).
- **`UserRepository.js` y `authRoutes.js`**:
  - Agregado `findById(userId)` para que `POST /api/auth/switch-profile` revalide en BD que el usuario siga `active = true` y consulte sus perfiles vigentes antes de emitir el nuevo JWT.
  - Reutilizado `req.sessionUser` para evitar verificar el mismo JWT múltiples veces por petición.

### D. Core HTTP, Logs, Auditoría y BD (`server.js`, `Logger.js`, `AuditLogger.js`, `Errors.js`, `DBComponent.js`, `.dockerignore`)
- **`src/core/AuditLogger.js`**: cuando recibe `txDb` (dentro de `withTransaction`), relanza el error SQL en lugar de silenciarlo, evitando transacciones abortadas (`25P02`) en PostgreSQL.
- **`src/core/Errors.js`**: agregado helper reutilizable `assertFound(rows, message)` y activado el uso real de `ConflictError` (`409`).
- **`src/core/Logger.js`**: normalizadas las llaves sensibles en minúsculas (para que `newpassword` y `passwordhash` sí se redacten), registro HTTP filtrado a rutas `/api` y escritura asíncrona en `logs/*.log` sin bloquear el event loop en archivos estáticos.
- **`src/subsystems/db/DBComponent.js`**: validación contra claves SQL duplicadas al cargar YAML, reemplazo de exportación cruda `pool` por `closePool()` para cierre controlado.
- **`src/server.js`**: fallback de `CORS_ORIGIN` ajustado a `https://localhost:${HTTPS_PORT}` cuando `ENABLE_HTTPS=true`, lectura de JWT limitada al prefijo `/api`, llamada a `security.ensureLoaded()` y respuesta JSON `404` uniforme para rutas `/api/*` desconocidas.
- **`.dockerignore`**: limpiados directorios inexistentes (`.claude`, `docs`) e ignorados `logs`, `certs`, `my-context` y `.env`.

---

## 4. Cambios realizados en los esquemas SQL

### `db/schema.sql`
1. **`legal_base_kind`**: eliminado el valor sin uso `'PROFIT_SHARING'`, dejando `('INTEGRAL_SALARY', 'NORMAL_SALARY')`.
2. **Moneda por defecto `'USD'`**: alineados los `DEFAULT 'USD'` en `employment_terms`, `employee_concept`, `loan` y `payroll_novelty` (manteniendo `DEFAULT 'VES'` únicamente en `employee_bank_account` por corresponder a cuentas nacionales SUDEBAN).
3. **Integridad temporal en `employee_islr_withholding`**: agregado `CHECK (effective_to IS NULL OR effective_to >= effective_from)` y restricción `EXCLUDE USING gist (employee_id WITH =, daterange(effective_from, effective_to, '[]') WITH &&)` para impedir vigencias solapadas de AR-I en BD (al igual que `employment_terms`).
4. **Integridad de fechas en `employee_concept`**: agregado `CHECK (effective_to IS NULL OR effective_to >= effective_from)`.

### `db/auth_schema.sql`
1. **Unicidad de perfiles en `user_profile`**: agregado el índice único `uq_user_profile_role_company ON user_profile (user_id, role_id, COALESCE(company_id, 0))` para impedir que se asigne dos veces exactamente el mismo rol y empresa a un usuario.

### `db/seed_dev.sql`
1. **Cestaticket quincenal en `EMP-001`**: ajustado de `40.00` (`BIWEEKLY`/`MONTHLY`, que generaba `$80/mes`) a `20.00` con `ARRAY['BIWEEKLY']::pay_frequency[]`, cumpliendo la regla de **$40 mensuales** independientemente del salario.
