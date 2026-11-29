'use strict';
const db = require('../db/DBComponent');

// Busca un usuario por nombre de usuario (insensible a mayúsculas)
async function findByUsername(username) {
  const rows = await db.exe('getUser', [username]);
  return rows[0] || null;
}

// Busca un usuario por su identificador
async function findById(userId) {
  const rows = await db.exe('getUserById', [userId]);
  return rows[0] || null;
}

// Lista los perfiles activos asignados a un usuario
function getProfiles(userId) {
  return db.exe('getProfiles', [userId]);
}

module.exports = { findByUsername, findById, getProfiles };
