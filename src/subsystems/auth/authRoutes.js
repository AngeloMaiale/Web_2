'use strict';
const express = require('express');
const auth = require('./AuthService');
const users = require('./UserRepository');
const jwtSession = require('./JwtSession');
const security = require('../seguridad/Security');
const logger = require('../../core/Logger');
const { ValidationError, AuthError, ForbiddenError, okResponse, translateError } = require('../../core/Errors');

const router = express.Router();

// Inicia sesión validando credenciales y devolviendo JWT + opciones autorizadas
router.post('/login', async (req, res) => {
  try {
    await security.ensureLoaded();
    const { username, password } = req.body || {};
    const userData = await auth.authenticate(username, password);
    const { token, session } = jwtSession.createToken(userData);
    const profilesForOptions = session.activeProfile ? [session.activeProfile] : session.profiles;
    const allowedOptions = security.getAllowedOptions(profilesForOptions);

    res.setHeader('Authorization', `Bearer ${token}`);
    logger.security('Login exitoso', {
      userId: session.userId,
      username: session.username,
      activeProfile: session.activeProfile?.role || null,
      ip: req.ip,
    });

    res.json(okResponse({ token, session, allowedOptions }, 'Inicio de sesión exitoso'));
  } catch (err) {
    if (err instanceof ValidationError || err instanceof AuthError) {
      logger.security('Intento de login fallido', {
        username: req.body?.username || null,
        reason: err.message,
        ip: req.ip,
      });
    } else {
      logger.error('Error interno en /api/auth/login', {
        name: err.name,
        code: err.code || null,
        error: err.message || String(err),
        causes: Array.isArray(err.errors) ? err.errors.map((e) => e.message || e.code) : undefined,
      });
    }
    const { status, body } = translateError(err);
    res.status(status).json(body);
  }
});

// Consulta la sesión JWT vigente y sus opciones de menú
router.get('/session', async (req, res) => {
  try {
    const session = req.sessionUser;
    if (!session) {
      return res.json({ ok: true, code: 'OK', active: false, data: null });
    }

    await security.ensureLoaded();
    const profilesForOptions = session.activeProfile ? [session.activeProfile] : session.profiles;
    const allowedOptions = security.getAllowedOptions(profilesForOptions);
    res.json({
      ok: true,
      code: 'OK',
      active: true,
      data: { session, allowedOptions },
    });
  } catch (err) {
    const { status, body } = translateError(err);
    res.status(status).json(body);
  }
});

// Cambia el perfil activo revalidando estado y perfiles vigentes en BD
router.post('/switch-profile', async (req, res) => {
  try {
    const current = req.sessionUser;
    if (!current) {
      throw new AuthError('Debe iniciar sesión');
    }

    const { role, profileId } = req.body || {};
    const hasRole = typeof role === 'string' && role.trim().length > 0;
    const parsedProfileId = profileId !== undefined && profileId !== null && profileId !== ''
      ? Number(profileId)
      : null;

    if (!hasRole && (!Number.isInteger(parsedProfileId) || parsedProfileId <= 0)) {
      throw new ValidationError('Debe indicar role o profileId válido para cambiar de perfil');
    }

    await security.ensureLoaded();
    const dbUser = await users.findById(current.userId);
    if (!dbUser || !dbUser.active) {
      jwtSession.revoke(req, current);
      throw new AuthError('El usuario se encuentra inactivo');
    }

    const freshProfiles = await users.getProfiles(current.userId);
    const selector = parsedProfileId ? { profileId: parsedProfileId } : { role: role.trim() };
    const switched = jwtSession.switchProfile(req, selector, freshProfiles, current);
    if (!switched || switched.error) {
      throw new ForbiddenError(switched?.error || 'No tiene acceso a ese perfil');
    }

    const { token, session } = switched;
    const allowedOptions = security.getAllowedOptions(session.activeProfile ? [session.activeProfile] : []);
    res.setHeader('Authorization', `Bearer ${token}`);
    logger.security('Cambio de perfil activo', {
      userId: session.userId,
      username: session.username,
      newProfile: session.activeProfile?.role || null,
      ip: req.ip,
    });

    res.json(okResponse({ token, session, allowedOptions }, 'Perfil actualizado'));
  } catch (err) {
    const { status, body } = translateError(err);
    res.status(status).json(body);
  }
});

// Cierra la sesión actual revocando el jti del JWT
router.post('/logout', (req, res) => {
  const session = req.sessionUser;
  const revoked = jwtSession.revoke(req, session);
  if (session) {
    logger.security('Cierre de sesión (JWT revocado)', {
      userId: session.userId,
      username: session.username,
      revoked,
      ip: req.ip,
    });
  }
  res.json(okResponse({ revoked }, 'Sesión cerrada correctamente'));
});

module.exports = router;
