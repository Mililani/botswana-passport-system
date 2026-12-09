'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const config = require('./src/config');
const { db, DISPLAY_STATUS } = require('./src/db');
const auth = require('./src/auth');
const sms = require('./src/sms');
const { validateBooking, validateAppointment, maskId } = require('./src/validation');
const { HttpError, todayBW, addDays, daysBetween, rateLimiter } = require('./src/util');
const { t, lang: pickLang } = require('./src/i18n');

const PUBLIC_DIR = path.join(__dirname, 'public');
const STATUSES = ['pending', 'approved', 'declined', 'completed', 'expired'];

// ---------------------------------------------------------------- helpers

const bookingLimiter = rateLimiter(10, 60 * 60 * 1000); // 10 bookings / hour / IP
const statusLimiter = rateLimiter(30, 15 * 60 * 1000); // 30 lookups / 15 min / IP
const loginLimiter = rateLimiter(10, 15 * 60 * 1000); // 10 logins / 15 min / IP

function clientIp(req) {
  if (config.trustProxy && req.headers['x-forwarded-for']) {
    return String(req.headers['x-forwarded-for']).split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    // Requiring JSON blocks simple cross-site form posts (CSRF) in addition to SameSite cookies.
    if (!String(req.headers['content-type'] || '').startsWith('application/json')) {
      return reject(new HttpError(415, 'Content-Type must be application/json'));
    }
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 64 * 1024) {
        reject(new HttpError(413, 'Request too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
      } catch {
        reject(new HttpError(400, 'Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function audit(admin, action, applicationId, details, req) {
  db.prepare(
    'INSERT INTO audit_log (admin_id, username, action, application_id, details, ip) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(
    admin ? admin.id : null,
    admin ? admin.username : null,
    action,
    applicationId ?? null,
    details ? JSON.stringify(details) : null,
    clientIp(req),
  );
}

function getApp(id) {
  return (
    db
      .prepare(`SELECT a.*, ${DISPLAY_STATUS} AS display_status FROM applications a WHERE a.id = :id`)
      .get({ id: Number(id), today: todayBW() }) || null
  );
}

function requireApp(id) {
  const app = /^\d+$/.test(String(id)) ? getApp(id) : null;
  if (!app) throw new HttpError(404, 'Application not found.');
  return app;
}

/**
 * Bookings holding a slot (pending or approved) for one service, optionally excluding one application.
 * Passport and Omang counters have separate capacity.
 */
function slotCount(documentType, office, date, time, excludeId = 0) {
  return db
    .prepare(
      `SELECT COUNT(*) AS n FROM applications
        WHERE document_type = ? AND office = ? AND appointment_date = ? AND appointment_time = ?
          AND status IN ('pending','approved') AND id <> ?`,
    )
    .get(documentType, office, date, time, excludeId).n;
}

const REF_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 chars, no 0/O/1/I
function newReference(prefix) {
  for (;;) {
    let s = '';
    for (const b of crypto.randomBytes(8)) s += REF_ALPHABET[b % 32];
    const ref = `${prefix}-${s.slice(0, 4)}-${s.slice(4)}`;
    if (!db.prepare('SELECT 1 FROM applications WHERE reference = ?').get(ref)) return ref;
  }
}

function typeLabel(documentType, applicationType) {
  return config.documentTypes[documentType]?.applicationTypes[applicationType] || applicationType;
}

function presentApp(a, { full = false } = {}) {
  const today = todayBW();
  const out = {
    id: a.id,
    reference: a.reference,
    document_type: a.document_type,
    document_label: config.documentTypes[a.document_type]?.label || a.document_type,
    language: a.language,
    language_label: config.languages[a.language] || a.language,
    first_name: a.first_name,
    middle_names: a.middle_names,
    surname: a.surname,
    omang: full ? a.omang : maskId(a.omang),
    birth_certificate_no: full ? a.birth_certificate_no : maskId(a.birth_certificate_no),
    phone: a.phone,
    application_type: a.application_type,
    application_type_label: typeLabel(a.document_type, a.application_type),
    current_doc_expiry: a.current_doc_expiry,
    // Negative = already expired. Only meaningful for renewals.
    days_to_expiry: a.current_doc_expiry ? daysBetween(today, a.current_doc_expiry) : null,
    office: a.office,
    appointment_date: a.appointment_date,
    appointment_time: a.appointment_time,
    status: a.display_status || a.status,
    completion_days: a.completion_days,
    completion_deadline: a.completion_deadline,
    created_at: a.created_at,
  };
  if (full) {
    Object.assign(out, {
      date_of_birth: a.date_of_birth,
      gender: a.gender,
      place_of_birth: a.place_of_birth,
      email: a.email,
      current_document_no: a.current_document_no,
      guardian_name: a.guardian_name,
      guardian_omang: a.guardian_omang,
      admin_note: a.admin_note,
      decline_reason: a.decline_reason,
      reviewed_by: a.reviewed_by,
      reviewed_at: a.reviewed_at,
      completed_at: a.completed_at,
      consent_at: a.consent_at,
      updated_at: a.updated_at,
    });
  }
  return out;
}

// ---------------------------------------------------------------- router

const routes = [];
function route(method, pattern, handler, opts = {}) {
  const keys = [];
  const re = new RegExp(
    '^' +
      pattern.replace(/:(\w+)/g, (_, k) => {
        keys.push(k);
        return '([^/]+)';
      }) +
      '$',
  );
  routes.push({ method, re, keys, handler, ...opts });
}

// ---------------------------------------------------------------- public API

route('GET', '/api/config', async (req, res) => {
  const today = todayBW();
  json(res, 200, {
    offices: config.offices,
    timeSlots: config.timeSlots,
    documentTypes: Object.fromEntries(
      Object.entries(config.documentTypes).map(([k, d]) => [
        k,
        { label: d.label, minAge: d.minAge, renewalWindowMonths: d.renewalWindowMonths, applicationTypes: d.applicationTypes },
      ]),
    ),
    urgentRenewalDays: config.urgentRenewalDays,
    requirements: config.requirements,
    languages: config.languages,
    today,
    minDate: addDays(today, 1),
    maxDate: addDays(today, config.bookingWindowDays),
  });
});

route('GET', '/api/slots', async (req, res, { query }) => {
  const docType = config.documentTypes[query.document] ? query.document : 'passport';
  const err = validateAppointment(query.office, query.date, config.timeSlots[0], { lang: pickLang(query.lang) });
  if (err) return json(res, 200, { slots: [], message: err });
  const slots = config.timeSlots.map((time) => {
    const left = Math.max(0, config.slotCapacity - slotCount(docType, query.office, query.date, time));
    return { time, available: left };
  });
  json(res, 200, { slots });
});

// Field checks only: nothing is stored, so it does not count towards the booking limit.
route('POST', '/api/bookings/validate', async (req, res) => {
  const body = await readJson(req);
  const L = pickLang(body.lang);
  if (!statusLimiter(clientIp(req))) throw new HttpError(429, t(L, 'e.rate.booking'));
  const { errors } = validateBooking(body);
  json(res, 200, { fields: errors });
});

route('POST', '/api/bookings', async (req, res) => {
  const body = await readJson(req);
  const L = pickLang(body.lang);
  if (!bookingLimiter(clientIp(req))) throw new HttpError(429, t(L, 'e.rate.booking'));
  const { errors, data } = validateBooking(body);
  if (Object.keys(errors).length) throw new HttpError(422, t(L, 'e.fix'), errors);

  const today = todayBW();
  // One active booking per person per service: someone may book a passport and an Omang at the same time.
  const idCol = data.omang ? 'omang' : 'birth_certificate_no';
  const active = db
    .prepare(
      `SELECT 1 FROM applications
        WHERE ${idCol} = :id AND document_type = :doc
          AND (status = 'pending' OR (status = 'approved' AND completion_deadline >= :today))`,
    )
    .get({ id: data.omang || data.birth_certificate_no, doc: data.document_type, today });
  if (active) throw new HttpError(409, t(L, `e.active.${data.document_type}`));
  if (slotCount(data.document_type, data.office, data.appointment_date, data.appointment_time) >= config.slotCapacity) {
    throw new HttpError(409, t(L, 'e.slotFull'), { appointment_time: t(L, 'e.slotFullShort') });
  }

  const reference = newReference(config.documentTypes[data.document_type].refPrefix);
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO applications
        (reference, language, document_type, first_name, middle_names, surname, omang, birth_certificate_no, date_of_birth,
         gender, place_of_birth, phone, email, application_type, current_document_no, current_doc_expiry,
         guardian_name, guardian_omang, office, appointment_date, appointment_time, consent_at)
       VALUES
        (:reference, :language, :document_type, :first_name, :middle_names, :surname, :omang, :birth_certificate_no,
         :date_of_birth, :gender, :place_of_birth, :phone, :email, :application_type, :current_document_no,
         :current_doc_expiry, :guardian_name, :guardian_omang, :office, :appointment_date, :appointment_time,
         datetime('now'))`,
    )
    .run({ reference, ...data });

  const app = getApp(lastInsertRowid);
  const smsResult = await sms.notify('received', app);
  json(res, 201, {
    reference,
    document_label: config.documentTypes[app.document_type].label,
    application_type: typeLabel(app.document_type, app.application_type),
    document_type: app.document_type,
    application_type_code: app.application_type,
    status: 'pending',
    office: app.office,
    appointment_date: app.appointment_date,
    appointment_time: app.appointment_time,
    phone: app.phone,
    sms_sent: smsResult.status === 'sent',
  });
});

route('GET', '/api/bookings/status', async (req, res, { query }) => {
  const L = pickLang(query.lang);
  if (!statusLimiter(clientIp(req))) throw new HttpError(429, t(L, 'e.rate.status'));
  const ref = String(query.ref || '').trim().toUpperCase();
  // Omang number, or birth certificate number for a first-time Omang applicant.
  const idNumber = String(query.id || '').toUpperCase().replace(/[\s-]/g, '');
  if (!ref || idNumber.length < 4) throw new HttpError(400, t(L, 'e.status.missing'));
  const a = db
    .prepare(
      `SELECT a.*, ${DISPLAY_STATUS} AS display_status FROM applications a
        WHERE reference = :ref AND (omang = :id OR birth_certificate_no = :id)`,
    )
    .get({ ref, id: idNumber, today: todayBW() });
  if (!a) throw new HttpError(404, t(L, 'e.status.notFound'));
  json(res, 200, {
    reference: a.reference,
    first_name: a.first_name,
    status: a.display_status,
    document_type: a.document_type,
    document_label: config.documentTypes[a.document_type].label,
    application_type: typeLabel(a.document_type, a.application_type),
    application_type_code: a.application_type,
    current_doc_expiry: a.current_doc_expiry,
    office: a.office,
    appointment_date: a.appointment_date,
    appointment_time: a.appointment_time,
    completion_days: a.completion_days,
    completion_deadline: a.completion_deadline,
    decline_reason: a.decline_reason,
    created_at: a.created_at,
  });
});

// ---------------------------------------------------------------- admin API

route('POST', '/api/admin/login', async (req, res) => {
  if (!loginLimiter(clientIp(req))) throw new HttpError(429, 'Too many sign-in attempts. Try again in 15 minutes.');
  const body = await readJson(req);
  const username = String(body.username || '').trim().toLowerCase().slice(0, 32);
  const admin = auth.authenticate(username, String(body.password || ''));
  if (!admin) {
    audit(null, 'login_failed', null, { username }, req);
    throw new HttpError(401, 'Invalid username or password.');
  }
  res.setHeader('Set-Cookie', auth.sessionCookie(auth.createSession(admin.id)));
  audit(admin, 'login', null, null, req);
  json(res, 200, { user: { username: admin.username, full_name: admin.full_name, role: admin.role } });
});

route('POST', '/api/admin/logout', async (req, res) => {
  auth.destroySession(req);
  res.setHeader('Set-Cookie', auth.clearCookie());
  json(res, 200, { ok: true });
});

route('GET', '/api/admin/me', async (req, res, { admin }) => json(res, 200, { user: admin }), { auth: true });

route(
  'GET',
  '/api/admin/stats',
  async (req, res) => {
    const today = todayBW();
    const counts = Object.fromEntries(STATUSES.map((s) => [s, 0]));
    for (const r of db
      .prepare(`SELECT ${DISPLAY_STATUS} AS s, COUNT(*) AS n FROM applications a GROUP BY s`)
      .all({ today })) {
      counts[r.s] = r.n;
    }
    const todays = db
      .prepare(
        `SELECT a.*, ${DISPLAY_STATUS} AS display_status FROM applications a
          WHERE appointment_date = :today AND status IN ('pending','approved','completed')
          ORDER BY appointment_time, office`,
      )
      .all({ today });
    const byOffice = db
      .prepare(
        `SELECT office,
                SUM(status = 'pending') AS pending,
                SUM(status = 'approved' AND completion_deadline >= :today) AS approved,
                SUM(status = 'completed') AS completed,
                SUM(status = 'declined') AS declined
           FROM applications GROUP BY office ORDER BY office`,
      )
      .all({ today });
    const bookedToday = db
      .prepare(`SELECT COUNT(*) AS n FROM applications WHERE date(created_at, '+2 hours') = ?`)
      .get(today).n;
    const byDocument = db
      .prepare(
        `SELECT document_type,
                SUM(status = 'pending') AS pending,
                SUM(status = 'pending' AND application_type = 'renewal') AS pending_renewals,
                SUM(status = 'approved' AND completion_deadline >= :today) AS approved,
                SUM(status = 'completed') AS completed
           FROM applications GROUP BY document_type`,
      )
      .all({ today });
    // Pending renewals whose current document has expired or is about to: review these first.
    const urgentRenewals = db
      .prepare(
        `SELECT a.*, ${DISPLAY_STATUS} AS display_status FROM applications a
          WHERE status = 'pending' AND application_type = 'renewal' AND current_doc_expiry <= :cutoff
          ORDER BY current_doc_expiry LIMIT 15`,
      )
      .all({ today, cutoff: addDays(today, config.urgentRenewalDays) });
    const smsFailed = db
      .prepare(`SELECT COUNT(*) AS n FROM sms_log WHERE status = 'failed' AND created_at >= datetime('now','-7 days')`)
      .get().n;
    json(res, 200, {
      today,
      counts,
      bookedToday,
      smsFailed,
      todaysAppointments: todays.map((a) => presentApp(a)),
      urgentRenewals: urgentRenewals.map((a) => presentApp(a)),
      byDocument,
      byOffice,
    });
  },
  { auth: true },
);

route(
  'GET',
  '/api/admin/applications',
  async (req, res, { query }) => {
    const where = [];
    const p = {};
    const status = String(query.status || '');
    if (status && !STATUSES.includes(status)) throw new HttpError(400, 'Unknown status filter.');
    if (status === 'expired') {
      where.push(`a.status = 'approved' AND a.completion_deadline < :today`);
    } else if (status === 'approved') {
      where.push(`a.status = 'approved' AND a.completion_deadline >= :today`);
    } else if (status) {
      where.push('a.status = :status');
      p.status = status;
    }
    if (status === 'expired' || status === 'approved') p.today = todayBW();
    if (query.document) {
      if (!config.documentTypes[query.document]) throw new HttpError(400, 'Unknown service filter.');
      where.push('a.document_type = :document');
      p.document = String(query.document);
    }
    if (query.type) {
      where.push('a.application_type = :type');
      p.type = String(query.type).slice(0, 30);
    }
    if (query.office) {
      where.push('a.office = :office');
      p.office = String(query.office);
    }
    if (query.date) {
      where.push('a.appointment_date = :date');
      p.date = String(query.date);
    }
    if (query.q && String(query.q).trim()) {
      where.push(
        `(a.reference LIKE :q OR a.first_name LIKE :q OR a.surname LIKE :q OR a.omang LIKE :q OR a.phone LIKE :q
          OR a.birth_certificate_no LIKE :q OR a.current_document_no LIKE :q)`,
      );
      p.q = '%' + String(query.q).trim().slice(0, 60) + '%';
    }
    const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const total = db.prepare(`SELECT COUNT(*) AS n FROM applications a ${whereSql}`).get(p).n;

    const pageSize = 20;
    const page = Math.max(1, Math.min(Number(query.page) || 1, Math.ceil(total / pageSize) || 1));
    const order =
      status === 'pending'
        ? 'a.appointment_date ASC, a.appointment_time ASC'
        : 'a.created_at DESC, a.id DESC';
    const rows = db
      .prepare(
        `SELECT a.*, ${DISPLAY_STATUS} AS display_status FROM applications a ${whereSql}
          ORDER BY ${order} LIMIT :limit OFFSET :offset`,
      )
      .all({ ...p, today: todayBW(), limit: pageSize, offset: (page - 1) * pageSize });

    json(res, 200, { total, page, pageSize, items: rows.map((a) => presentApp(a)) });
  },
  { auth: true },
);

route(
  'GET',
  '/api/admin/applications/:id',
  async (req, res, { params, admin }) => {
    const app = requireApp(params.id);
    audit(admin, 'view', app.id, null, req);
    const smsHistory = db
      .prepare('SELECT kind, phone, message, provider, status, error, created_at FROM sms_log WHERE application_id = ? ORDER BY id DESC')
      .all(app.id);
    const history = db
      .prepare(
        `SELECT username, action, details, created_at FROM audit_log
          WHERE application_id = ? AND action <> 'view' ORDER BY id DESC`,
      )
      .all(app.id);
    json(res, 200, {
      application: presentApp(app, { full: true }),
      sms: smsHistory,
      history,
      defaults: { completionDays: config.defaultCompletionDays, maxCompletionDays: config.maxCompletionDays },
      declineReasons: config.declineReasons,
    });
  },
  { auth: true },
);

/** Exact text of the approval SMS (in the applicant's language) for the values on the approve form. */
route(
  'GET',
  '/api/admin/applications/:id/sms-preview',
  async (req, res, { params, query }) => {
    const app = requireApp(params.id);
    const days = Math.min(Math.max(parseInt(query.days, 10) || 1, 1), config.maxCompletionDays);
    const message = sms.buildMessage('approved', {
      ...app,
      appointment_date: /^\d{4}-\d{2}-\d{2}$/.test(query.date || '') ? query.date : app.appointment_date,
      appointment_time: config.timeSlots.includes(query.time) ? query.time : app.appointment_time,
      completion_days: days,
      completion_deadline: addDays(todayBW(), days),
    });
    json(res, 200, { message, language: config.languages[app.language] || app.language });
  },
  { auth: true },
);

route(
  'POST',
  '/api/admin/applications/:id/approve',
  async (req, res, { params, admin }) => {
    const app = requireApp(params.id);
    if (app.status !== 'pending') throw new HttpError(409, `Only pending bookings can be approved (this one is ${app.display_status}).`);
    const body = await readJson(req);

    const days = Number(body.days);
    if (!Number.isInteger(days) || days < 1 || days > config.maxCompletionDays) {
      throw new HttpError(422, `Days to complete must be a whole number from 1 to ${config.maxCompletionDays}.`);
    }

    let date = app.appointment_date;
    let time = app.appointment_time;
    if (body.appointment_date && (body.appointment_date !== date || body.appointment_time !== time)) {
      const err = validateAppointment(app.office, body.appointment_date, body.appointment_time, { allowToday: true });
      if (err) throw new HttpError(422, err);
      if (slotCount(app.document_type, app.office, body.appointment_date, body.appointment_time, app.id) >= config.slotCapacity) {
        throw new HttpError(409, 'That slot is already full. Choose another time.');
      }
      date = body.appointment_date;
      time = body.appointment_time;
    }

    const today = todayBW();
    if (date < today) throw new HttpError(422, 'The appointment date has passed. Set a new appointment date before approving.');
    const deadline = addDays(today, days);
    if (date > deadline) {
      throw new HttpError(
        422,
        `The appointment (${date}) is after the completion deadline (${deadline}). Increase the days or move the appointment earlier.`,
      );
    }
    const note = String(body.note || '').trim().slice(0, 500) || null;

    db.prepare(
      `UPDATE applications
          SET status = 'approved', appointment_date = ?, appointment_time = ?, completion_days = ?,
              completion_deadline = ?, admin_note = ?, decline_reason = NULL, reviewed_by = ?,
              reviewed_at = datetime('now'), updated_at = datetime('now')
        WHERE id = ?`,
    ).run(date, time, days, deadline, note, admin.username, app.id);
    audit(admin, 'approve', app.id, { days, deadline, appointment_date: date, appointment_time: time }, req);

    const updated = getApp(app.id);
    const smsResult = await sms.notify('approved', updated);
    json(res, 200, { application: presentApp(updated, { full: true }), sms: smsResult });
  },
  { auth: true },
);

route(
  'POST',
  '/api/admin/applications/:id/decline',
  async (req, res, { params, admin }) => {
    const app = requireApp(params.id);
    if (!['pending', 'approved'].includes(app.status)) {
      throw new HttpError(409, `This booking cannot be declined (it is ${app.display_status}).`);
    }
    const body = await readJson(req);
    const reason = String(body.reason || '').trim().replace(/\s+/g, ' ').slice(0, 200);
    if (reason.length < 5) throw new HttpError(422, 'Give the applicant a reason (at least 5 characters).');

    db.prepare(
      `UPDATE applications
          SET status = 'declined', decline_reason = ?, reviewed_by = ?, reviewed_at = datetime('now'),
              updated_at = datetime('now')
        WHERE id = ?`,
    ).run(reason, admin.username, app.id);
    audit(admin, 'decline', app.id, { reason, previous_status: app.status }, req);

    const updated = getApp(app.id);
    const smsResult = await sms.notify('declined', updated);
    json(res, 200, { application: presentApp(updated, { full: true }), sms: smsResult });
  },
  { auth: true },
);

route(
  'POST',
  '/api/admin/applications/:id/complete',
  async (req, res, { params, admin }) => {
    const app = requireApp(params.id);
    if (app.status !== 'approved') throw new HttpError(409, 'Only approved bookings can be marked as completed.');
    db.prepare(
      `UPDATE applications SET status = 'completed', completed_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`,
    ).run(app.id);
    audit(admin, 'complete', app.id, { was_expired: app.display_status === 'expired' }, req);

    const updated = getApp(app.id);
    const smsResult = await sms.notify('completed', updated);
    json(res, 200, { application: presentApp(updated, { full: true }), sms: smsResult });
  },
  { auth: true },
);

route(
  'POST',
  '/api/admin/applications/:id/resend-sms',
  async (req, res, { params, admin }) => {
    const app = requireApp(params.id);
    const kind = { pending: 'received', approved: 'approved', declined: 'declined', completed: 'completed' }[app.display_status];
    if (!kind) throw new HttpError(409, 'There is no SMS to resend for an expired booking.');
    const smsResult = await sms.notify(kind, app);
    audit(admin, 'resend_sms', app.id, { kind, status: smsResult.status }, req);
    json(res, 200, { sms: smsResult });
  },
  { auth: true },
);

route(
  'GET',
  '/api/admin/sms-log',
  async (req, res) => {
    const rows = db
      .prepare(
        `SELECT s.id, s.kind, s.phone, s.message, s.provider, s.status, s.error, s.created_at, a.reference, a.id AS application_id
           FROM sms_log s LEFT JOIN applications a ON a.id = s.application_id
          ORDER BY s.id DESC LIMIT 200`,
      )
      .all();
    json(res, 200, { items: rows });
  },
  { auth: true },
);

route(
  'GET',
  '/api/admin/audit',
  async (req, res) => {
    const rows = db
      .prepare(
        `SELECT l.id, l.username, l.action, l.details, l.ip, l.created_at, a.reference
           FROM audit_log l LEFT JOIN applications a ON a.id = l.application_id
          ORDER BY l.id DESC LIMIT 300`,
      )
      .all();
    json(res, 200, { items: rows });
  },
  { auth: true, role: 'admin' },
);

// ---------------------------------------------------------------- static files

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};
const PAGES = {
  '/': 'index.html',
  '/book': 'book.html',
  '/status': 'status.html',
  '/admin': 'admin/index.html',
  '/admin/': 'admin/index.html',
  '/admin/login': 'admin/login.html',
};

function serveStatic(req, res, pathname) {
  const rel = PAGES[pathname] || pathname.replace(/^\/+/, '');
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) throw new HttpError(404, 'Not found');
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }
    const ext = path.extname(file);
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': ext === '.html' ? 'no-store' : 'public, max-age=300',
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

// ---------------------------------------------------------------- server

function setSecurityHeaders(res) {
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; " +
      "frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  if (config.production) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
}

const server = http.createServer(async (req, res) => {
  setSecurityHeaders(res);
  const url = new URL(req.url, 'http://localhost');
  const pathname = url.pathname;
  try {
    if (pathname.startsWith('/api/')) {
      let match = null;
      for (const r of routes) {
        if (r.method !== req.method) continue;
        const m = r.re.exec(pathname);
        if (m) {
          match = { r, params: Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])) };
          break;
        }
      }
      if (!match) throw new HttpError(404, 'Not found');
      const ctx = { params: match.params, query: Object.fromEntries(url.searchParams) };
      if (match.r.auth) {
        const admin = auth.getSessionAdmin(req);
        if (!admin) throw new HttpError(401, 'Please sign in.');
        if (match.r.role && admin.role !== match.r.role) throw new HttpError(403, 'You do not have access to this.');
        ctx.admin = admin;
      }
      await match.r.handler(req, res, ctx);
    } else if (req.method === 'GET' || req.method === 'HEAD') {
      serveStatic(req, res, pathname);
    } else {
      throw new HttpError(405, 'Method not allowed');
    }
  } catch (err) {
    if (res.headersSent) return res.end();
    if (err instanceof HttpError) {
      json(res, err.status, err.fields ? { error: err.message, fields: err.fields } : { error: err.message });
    } else {
      console.error(err);
      json(res, 500, { error: 'Something went wrong. Please try again.' });
    }
  }
});

auth.ensureBootstrapAdmin();
server.listen(config.port, () => {
  console.log(`Passport booking system running on http://localhost:${config.port}`);
  console.log(`  Public booking:   http://localhost:${config.port}/`);
  console.log(`  Check status:     http://localhost:${config.port}/status`);
  console.log(`  Admin dashboard:  http://localhost:${config.port}/admin`);
  console.log(`  SMS provider:     ${config.sms.provider}`);
});
