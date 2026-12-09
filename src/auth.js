'use strict';
const crypto = require('node:crypto');
const { db } = require('./db');
const config = require('./config');

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

function verifyPassword(password, stored) {
  const [alg, saltHex, hashHex] = String(stored).split('$');
  if (alg !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

// Used to keep response time similar when the username does not exist.
const DUMMY_HASH = hashPassword(crypto.randomBytes(16).toString('hex'));

function authenticate(username, password) {
  const admin = db.prepare('SELECT * FROM admins WHERE username = ? AND active = 1').get(username);
  if (!admin) {
    verifyPassword(password, DUMMY_HASH);
    return null;
  }
  return verifyPassword(password, admin.password_hash) ? admin : null;
}

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

function createSession(adminId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expires = Date.now() + config.session.hours * 3600 * 1000;
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  db.prepare('INSERT INTO sessions (token_hash, admin_id, expires_at) VALUES (?, ?, ?)').run(
    sha256(token),
    adminId,
    expires,
  );
  return token;
}

function readToken(req) {
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === config.session.cookieName) return decodeURIComponent(v.join('='));
  }
  return null;
}

function getSessionAdmin(req) {
  const token = readToken(req);
  if (!token) return null;
  return (
    db
      .prepare(
        `SELECT a.id, a.username, a.full_name, a.role
           FROM sessions s JOIN admins a ON a.id = s.admin_id
          WHERE s.token_hash = ? AND s.expires_at > ? AND a.active = 1`,
      )
      .get(sha256(token), Date.now()) || null
  );
}

function destroySession(req) {
  const token = readToken(req);
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
}

function sessionCookie(token) {
  const parts = [
    `${config.session.cookieName}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${config.session.hours * 3600}`,
  ];
  if (config.production) parts.push('Secure');
  return parts.join('; ');
}

function clearCookie() {
  return `${config.session.cookieName}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`;
}

function createAdmin({ username, fullName, password, role = 'officer' }) {
  if (!/^[a-z0-9._-]{3,32}$/.test(username)) throw new Error('Username must be 3-32 chars: a-z 0-9 . _ -');
  if (String(password).length < 10) throw new Error('Password must be at least 10 characters');
  if (!['admin', 'officer'].includes(role)) throw new Error("Role must be 'admin' or 'officer'");
  db.prepare('INSERT INTO admins (username, full_name, role, password_hash) VALUES (?, ?, ?, ?)').run(
    username,
    fullName,
    role,
    hashPassword(password),
  );
}

/** Creates the first administrator on first start if none exists. */
function ensureBootstrapAdmin() {
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM admins').get();
  if (n > 0) return;
  const username = (process.env.ADMIN_USERNAME || 'admin').toLowerCase();
  const password = process.env.ADMIN_PASSWORD || crypto.randomBytes(9).toString('base64url');
  createAdmin({ username, fullName: 'System Administrator', password, role: 'admin' });
  console.log('\n================ FIRST RUN ================');
  console.log(' Administrator account created');
  console.log(`   username: ${username}`);
  if (!process.env.ADMIN_PASSWORD) console.log(`   password: ${password}   <-- store it now, it is not shown again`);
  console.log('===========================================\n');
}

module.exports = {
  hashPassword,
  authenticate,
  createSession,
  getSessionAdmin,
  destroySession,
  sessionCookie,
  clearCookie,
  createAdmin,
  ensureBootstrapAdmin,
};
