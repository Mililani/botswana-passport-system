'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const config = require('./config');

fs.mkdirSync(path.dirname(config.dbFile), { recursive: true });
const db = new DatabaseSync(config.dbFile);

const applicationsTable = (name) => `
  CREATE TABLE IF NOT EXISTS ${name} (
    id                   INTEGER PRIMARY KEY AUTOINCREMENT,
    reference            TEXT NOT NULL UNIQUE,
    document_type        TEXT NOT NULL DEFAULT 'passport' CHECK (document_type IN ('passport','omang')),
    language             TEXT NOT NULL DEFAULT 'en',  -- applicant's chosen language; SMS are sent in it
    first_name           TEXT NOT NULL,
    middle_names         TEXT,
    surname              TEXT NOT NULL,
    omang                TEXT,            -- NULL only for a first-time Omang applicant
    birth_certificate_no TEXT,            -- identifies a first-time Omang applicant
    date_of_birth        TEXT NOT NULL,
    gender               TEXT NOT NULL,
    place_of_birth       TEXT NOT NULL,
    phone                TEXT NOT NULL,
    email                TEXT,
    application_type     TEXT NOT NULL,
    current_document_no  TEXT,            -- passport number being renewed / replaced
    current_doc_expiry   TEXT,            -- expiry date of the document being renewed
    guardian_name        TEXT,
    guardian_omang       TEXT,
    office               TEXT NOT NULL,
    appointment_date     TEXT NOT NULL,
    appointment_time     TEXT NOT NULL,
    status               TEXT NOT NULL DEFAULT 'pending'
                         CHECK (status IN ('pending','approved','declined','completed')),
    completion_days      INTEGER,
    completion_deadline  TEXT,
    admin_note           TEXT,
    decline_reason       TEXT,
    reviewed_by          TEXT,
    reviewed_at          TEXT,
    completed_at         TEXT,
    consent_at           TEXT NOT NULL,
    created_at           TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at           TEXT NOT NULL DEFAULT (datetime('now')),
    CHECK (omang IS NOT NULL OR birth_certificate_no IS NOT NULL)
  )`;

db.exec('PRAGMA journal_mode = WAL;');

// Migration: databases created before Omang support have previous_passport_no and no document_type.
const existingCols = db.prepare("SELECT name FROM pragma_table_info('applications')").all().map((c) => c.name);
if (existingCols.length && !existingCols.includes('document_type')) {
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec('BEGIN');
  try {
    db.exec(applicationsTable('applications_v2'));
    db.exec(`
      INSERT INTO applications_v2
        (id, reference, document_type, first_name, middle_names, surname, omang, date_of_birth, gender,
         place_of_birth, phone, email, application_type, current_document_no, guardian_name, guardian_omang,
         office, appointment_date, appointment_time, status, completion_days, completion_deadline, admin_note,
         decline_reason, reviewed_by, reviewed_at, completed_at, consent_at, created_at, updated_at)
      SELECT id, reference, 'passport', first_name, middle_names, surname, omang, date_of_birth, gender,
         place_of_birth, phone, email, application_type, previous_passport_no, guardian_name, guardian_omang,
         office, appointment_date, appointment_time, status, completion_days, completion_deadline, admin_note,
         decline_reason, reviewed_by, reviewed_at, completed_at, consent_at, created_at, updated_at
        FROM applications;
      DROP TABLE applications;
      ALTER TABLE applications_v2 RENAME TO applications;`);
    db.exec('COMMIT');
    console.log('Database migrated: added Omang services and renewal expiry dates.');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }
}

db.exec(`
  PRAGMA foreign_keys = ON;

  ${applicationsTable('applications')};
`);

// Migration: add the language column to databases created before Setswana support.
if (!db.prepare("SELECT name FROM pragma_table_info('applications')").all().some((c) => c.name === 'language')) {
  db.exec("ALTER TABLE applications ADD COLUMN language TEXT NOT NULL DEFAULT 'en'");
}

db.exec(`
  CREATE INDEX IF NOT EXISTS idx_app_status ON applications(status);
  CREATE INDEX IF NOT EXISTS idx_app_omang ON applications(omang);
  CREATE INDEX IF NOT EXISTS idx_app_birthcert ON applications(birth_certificate_no);
  CREATE INDEX IF NOT EXISTS idx_app_slot ON applications(document_type, office, appointment_date, appointment_time);

  CREATE TABLE IF NOT EXISTS admins (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT NOT NULL UNIQUE,
    full_name     TEXT NOT NULL,
    role          TEXT NOT NULL DEFAULT 'officer' CHECK (role IN ('admin','officer')),
    password_hash TEXT NOT NULL,
    active        INTEGER NOT NULL DEFAULT 1,
    created_at    TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    admin_id   INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sms_log (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    application_id INTEGER REFERENCES applications(id),
    kind           TEXT NOT NULL,
    phone          TEXT NOT NULL,
    message        TEXT NOT NULL,
    provider       TEXT NOT NULL,
    status         TEXT NOT NULL,
    provider_ref   TEXT,
    error          TEXT,
    created_at     TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS audit_log (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    admin_id       INTEGER,
    username       TEXT,
    action         TEXT NOT NULL,
    application_id INTEGER,
    details        TEXT,
    ip             TEXT,
    created_at     TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

/**
 * SQL expression for the status shown to people: an approved booking whose
 * completion deadline has passed is shown as 'expired'. Needs the :today parameter.
 */
const DISPLAY_STATUS = `CASE WHEN a.status = 'approved' AND a.completion_deadline < :today
                         THEN 'expired' ELSE a.status END`;

module.exports = { db, DISPLAY_STATUS };
