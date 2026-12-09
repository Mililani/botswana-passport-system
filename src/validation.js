'use strict';
const config = require('./config');
const { todayBW, isIsoDate, addDays, addMonths, isWeekday } = require('./util');
const { t, lang: pickLang, formatDate } = require('./i18n');

const NAME_RE = /^[A-Za-z][A-Za-z '.-]{0,59}$/;
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const DOC_NO_RE = /^[A-Z0-9]{5,15}$/;

/** Accepts 71234567, +267 71 234 567, 26771234567, 0026771234567. Returns +267XXXXXXXX or null. */
function normalizePhone(raw) {
  const d = String(raw || '').replace(/[\s\-()]/g, '');
  if (/^\+2677\d{7}$/.test(d)) return d;
  if (/^2677\d{7}$/.test(d)) return '+' + d;
  if (/^002677\d{7}$/.test(d)) return '+' + d.slice(2);
  if (/^7\d{7}$/.test(d)) return '+267' + d;
  return null;
}

function ageOn(dob, onDate) {
  const [y, m, d] = dob.split('-').map(Number);
  const [ty, tm, td] = onDate.split('-').map(Number);
  let age = ty - y;
  if (tm < m || (tm === m && td < d)) age -= 1;
  return age;
}

const str = (v, max = 100) => String(v ?? '').trim().slice(0, max);
const docNo = (v) => str(v, 30).toUpperCase().replace(/[\s-]/g, '');

/** Earliest date a document expiring on `expiry` may be booked for renewal. */
function renewalOpensOn(documentType, expiry) {
  return addMonths(expiry, -config.documentTypes[documentType].renewalWindowMonths);
}

/**
 * Validates an appointment. Returns an error message (in `lang`) or null.
 * Public bookings start tomorrow; officers may also pick today.
 */
function validateAppointment(office, date, time, { allowToday = false, lang = 'en' } = {}) {
  if (!config.offices.includes(office)) return t(lang, 'a.office');
  if (!isIsoDate(date)) return t(lang, 'a.date');
  const today = todayBW();
  const min = allowToday ? today : addDays(today, 1);
  const max = addDays(today, config.bookingWindowDays);
  if (date < min) return t(lang, allowToday ? 'a.past' : 'a.fromTomorrow');
  if (date > max) return t(lang, 'a.window', { n: config.bookingWindowDays });
  if (!isWeekday(date)) return t(lang, 'a.weekend');
  if (!config.timeSlots.includes(time)) return t(lang, 'a.time');
  return null;
}

function validateBooking(body) {
  const errors = {};
  const b = body && typeof body === 'object' ? body : {};
  const today = todayBW();
  const L = pickLang(b.lang);

  const data = {
    language: L,
    document_type: str(b.document_type, 20),
    first_name: str(b.first_name, 60),
    middle_names: str(b.middle_names, 100) || null,
    surname: str(b.surname, 60),
    omang: str(b.omang, 20).replace(/\s/g, '') || null,
    birth_certificate_no: docNo(b.birth_certificate_no) || null,
    date_of_birth: str(b.date_of_birth, 10),
    gender: str(b.gender, 1).toUpperCase(),
    place_of_birth: str(b.place_of_birth, 80),
    phone: normalizePhone(b.phone),
    email: str(b.email, 254).toLowerCase() || null,
    application_type: str(b.application_type, 30),
    current_document_no: docNo(b.current_document_no) || null,
    current_doc_expiry: str(b.current_doc_expiry, 10) || null,
    guardian_name: str(b.guardian_name, 120) || null,
    guardian_omang: str(b.guardian_omang, 20).replace(/\s/g, '') || null,
    office: str(b.office, 40),
    appointment_date: str(b.appointment_date, 10),
    appointment_time: str(b.appointment_time, 5),
  };

  const doc = config.documentTypes[data.document_type];
  if (!doc) {
    errors.document_type = t(L, 'v.document_type');
  } else if (!doc.applicationTypes[data.application_type]) {
    errors.application_type = t(L, 'v.application_type');
  }
  const isOmang = data.document_type === 'omang';
  const type = data.application_type;
  const firstOmang = isOmang && type === 'new';

  // ---- names
  if (!NAME_RE.test(data.first_name)) errors.first_name = t(L, 'v.first_name');
  if (data.middle_names && !/^[A-Za-z '.-]{1,100}$/.test(data.middle_names)) errors.middle_names = t(L, 'v.middle');
  if (!NAME_RE.test(data.surname)) errors.surname = t(L, 'v.surname');

  // ---- identity: a first-time Omang applicant has no Omang yet, so they use their birth certificate
  if (firstOmang) {
    data.omang = null;
    if (!data.birth_certificate_no || !/^[A-Z0-9]{4,20}$/.test(data.birth_certificate_no)) {
      errors.birth_certificate_no = t(L, 'v.birthcert');
    }
  } else {
    data.birth_certificate_no = null;
    if (!/^\d{9}$/.test(data.omang || '')) errors.omang = t(L, 'v.omang');
  }

  if (!['M', 'F'].includes(data.gender)) errors.gender = t(L, 'v.gender');
  if (data.place_of_birth.length < 2) errors.place_of_birth = t(L, 'v.pob');
  if (!data.phone) errors.phone = t(L, 'v.phone');
  if (data.email && !EMAIL_RE.test(data.email)) errors.email = t(L, 'v.email');

  // ---- age
  let minor = false;
  if (!isIsoDate(data.date_of_birth) || data.date_of_birth >= today) {
    errors.date_of_birth = t(L, 'v.dob');
  } else {
    const age = ageOn(data.date_of_birth, today);
    if (age > 120) errors.date_of_birth = t(L, 'v.dob');
    else if (doc && age < doc.minAge) errors.date_of_birth = t(L, 'v.minAge', { n: doc.minAge });
    minor = age < 18;
  }
  if (minor) {
    if (!data.guardian_name || data.guardian_name.length < 3) errors.guardian_name = t(L, 'v.guardian_name');
    if (!/^\d{9}$/.test(data.guardian_omang || '')) errors.guardian_omang = t(L, 'v.guardian_omang');
  } else {
    data.guardian_name = null;
    data.guardian_omang = null;
  }

  // ---- current document (renewals and replacements)
  if (isOmang || type === 'new') {
    data.current_document_no = null; // for an Omang, the Omang number is the document number
  } else if (data.current_document_no && !DOC_NO_RE.test(data.current_document_no)) {
    errors.current_document_no = t(L, 'v.docno');
  } else if (type === 'renewal' && !data.current_document_no) {
    errors.current_document_no = t(L, 'v.docnoRequired');
  }

  if (type === 'renewal' && doc) {
    const kind = isOmang ? 'omang' : 'passport';
    if (!isIsoDate(data.current_doc_expiry || '')) {
      errors.current_doc_expiry = t(L, `v.expiry.${kind}`);
    } else if (data.current_doc_expiry > addMonths(today, 120)) {
      errors.current_doc_expiry = t(L, 'v.expiryFar');
    } else {
      const opens = renewalOpensOn(data.document_type, data.current_doc_expiry);
      if (today < opens) {
        errors.current_doc_expiry = t(L, `v.tooEarly.${kind}`, {
          expiry: formatDate(data.current_doc_expiry, L),
          n: doc.renewalWindowMonths,
          opens: formatDate(opens, L),
        });
      }
    }
  } else {
    data.current_doc_expiry = null;
  }

  if (b.consent !== true) errors.consent = t(L, 'v.consent');

  const apptErr = validateAppointment(data.office, data.appointment_date, data.appointment_time, { lang: L });
  if (apptErr) {
    if (!config.offices.includes(data.office)) errors.office = apptErr;
    else if (!config.timeSlots.includes(data.appointment_time) && isIsoDate(data.appointment_date)) errors.appointment_time = apptErr;
    else errors.appointment_date = apptErr;
  }

  return { errors, data };
}

function maskId(value) {
  return value ? '*****' + String(value).slice(-4) : '';
}

module.exports = { validateBooking, validateAppointment, normalizePhone, maskId, ageOn, renewalOpensOn };
