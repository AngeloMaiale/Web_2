'use strict';
const crypto = require('crypto');
const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'nomina-jwt-secreto-dev';
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '8h';

const revokedTokens = new Map();

// Elimina de memoria los jti revocados cuya expiración ya venció
function cleanupRevoked() {
  if (revokedTokens.size === 0) return;
  const now = Date.now();
  for (const [jti, expMs] of revokedTokens.entries()) {
    if (expMs <= now) {
      revokedTokens.delete(jti);
    }
  }
}

// Extrae el token Bearer de la cabecera Authorization
function extractToken(req) {
  const header = req.headers?.authorization || req.headers?.Authorization;
  if (typeof header !== 'string') return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

// Construye los claims del JWT sincronizando el employeeId del perfil activo
function buildPayload(userData, targetSelector = null) {
  const profiles = Array.isArray(userData.profiles) ? userData.profiles : [];
  let activeProfile = null;

  if (targetSelector && typeof targetSelector === 'object') {
    if (targetSelector.profileId) {
      activeProfile = profiles.find((p) => Number(p.profileId) === Number(targetSelector.profileId)) || null;
    } else if (targetSelector.role) {
      activeProfile = profiles.find((p) => p.role === targetSelector.role) || null;
    }
  } else if (typeof targetSelector === 'string' && targetSelector) {
    activeProfile = profiles.find((p) => p.role === targetSelector) || null;
  }

  if (!activeProfile) {
    activeProfile = userData.activeProfile || profiles[0] || null;
  }

  return {
    userId: userData.userId,
    username: userData.username,
    profiles,
    activeProfile,
    employeeId: activeProfile ? (activeProfile.employeeId ?? null) : null,
    jti: crypto.randomUUID(),
  };
}

// Firma un JWT HS256 y devuelve token junto con los datos de sesión
function createToken(userData, targetSelector = null) {
  const payload = buildPayload(userData, targetSelector);
  const token = jwt.sign(payload, JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: JWT_EXPIRES_IN,
  });
  const decoded = jwt.decode(token);
  const session = {
    userId: payload.userId,
    username: payload.username,
    profiles: payload.profiles,
    activeProfile: payload.activeProfile,
    employeeId: payload.employeeId,
    expiresAt: decoded?.exp ? new Date(decoded.exp * 1000).toISOString() : null,
  };
  return { token, session, jti: payload.jti };
}

// Verifica firma, vigencia y lista de revocación de un token
function verifyToken(token) {
  if (!token) return null;
  cleanupRevoked();
  try {
    const decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
    if (decoded.jti && revokedTokens.has(decoded.jti)) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

// Obtiene el objeto de sesión autenticado desde la petición HTTP
function getSession(req) {
  const token = extractToken(req);
  const decoded = verifyToken(token);
  if (!decoded) return null;
  return {
    userId: decoded.userId,
    username: decoded.username,
    profiles: decoded.profiles || [],
    activeProfile: decoded.activeProfile || null,
    employeeId: decoded.employeeId ?? null,
    jti: decoded.jti,
    exp: decoded.exp,
    expiresAt: decoded.exp ? new Date(decoded.exp * 1000).toISOString() : null,
  };
}

// Revoca el token actual agregando su jti a la lista negra en memoria
function revoke(req, preDecodedSession = null) {
  const session = preDecodedSession || getSession(req);
  if (!session || !session.jti) return false;
  const expMs = session.exp ? session.exp * 1000 : Date.now() + 8 * 60 * 60 * 1000;
  revokedTokens.set(session.jti, expMs);
  return true;
}

// Cambia el perfil activo revocando el token anterior y emitiendo uno nuevo
function switchProfile(req, selector, freshProfiles = null, preDecodedSession = null) {
  const current = preDecodedSession || getSession(req);
  if (!current) return null;

  const profiles = Array.isArray(freshProfiles) ? freshProfiles : current.profiles;
  const target = selector && typeof selector === 'object'
    ? (selector.profileId
      ? profiles.find((p) => Number(p.profileId) === Number(selector.profileId))
      : profiles.find((p) => p.role === selector.role))
    : profiles.find((p) => p.role === selector);

  if (!target) {
    return { error: 'El perfil solicitado no pertenece al usuario' };
  }

  revoke(req, current);
  return createToken({ ...current, profiles, activeProfile: target }, target);
}

module.exports = {
  createToken,
  getSession,
  revoke,
  switchProfile,
};
