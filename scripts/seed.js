'use strict';
// Inserts fictitious demo bookings (passports and Omang, incl. renewals) so the dashboard has data. No SMS is sent.
const crypto = require('node:crypto');
const config = require('../src/config');
const { db } = require('../src/db');
const { todayBW, addDays, isWeekday } = require('../src/util');

const first = ['Kagiso', 'Neo', 'Tumelo', 'Boitumelo', 'Thato', 'Lesego', 'Mpho', 'Onalenna', 'Kabelo', 'Naledi', 'Tebogo', 'Masego'];
const last = ['Molefe', 'Kgosi', 'Sebina', 'Mokgadi', 'Tau', 'Ramotswe', 'Seretse', 'Modise', 'Pule', 'Dintwe'];
const pick = (arr) => arr[crypto.randomInt(arr.length)];
const digits = (n) => Array.from({ length: n }, () => crypto.randomInt(10)).join('');

function nextWeekday(from, offset) {
  let d = addDays(from, offset);
  while (!isWeekday(d)) d = addDays(d, 1);
  return d;
}

const today = todayBW();
const insert = db.prepare(`
  INSERT OR IGNORE INTO applications
    (reference, document_type, first_name, surname, omang, birth_certificate_no, date_of_birth, gender,
     place_of_birth, phone, application_type, current_document_no, current_doc_expiry, office,
     appointment_date, appointment_time, status, completion_days, completion_deadline, decline_reason,
     reviewed_by, reviewed_at, consent_at, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now', ?))`);

// [document, application type, status, days until current document expires (renewals only)]
const plan = [
  ['passport', 'renewal', 'pending', -40],
  ['passport', 'renewal', 'pending', 12],
  ['passport', 'renewal', 'pending', 150],
  ['passport', 'new', 'pending'],
  ['passport', 'replacement_lost', 'pending'],
  ['omang', 'renewal', 'pending', -5],
  ['omang', 'renewal', 'pending', 25],
  ['omang', 'new', 'pending'],
  ['omang', 'replacement_damaged', 'pending'],
  ['passport', 'renewal', 'approved', 60],
  ['passport', 'pages_full', 'approved'],
  ['omang', 'renewal', 'approved', 20],
  ['passport', 'new', 'declined'],
  ['omang', 'replacement_lost', 'declined'],
  ['passport', 'renewal', 'completed', 30],
  ['omang', 'renewal', 'completed', -10],
];

for (const [i, [doc, type, status, expiresIn]] of plan.entries()) {
  const prefix = config.documentTypes[doc].refPrefix;
  const ref = `${prefix}-DEMO-${String(i + 1).padStart(4, '0')}`;
  const firstOmang = doc === 'omang' && type === 'new';
  const appt = nextWeekday(today, status === 'completed' ? -10 : 1 + crypto.randomInt(20));
  const approvedish = status === 'approved' || status === 'completed';
  insert.run(
    ref,
    doc,
    pick(first),
    pick(last),
    firstOmang ? null : digits(9),
    firstOmang ? 'BC' + digits(8) : null,
    firstOmang ? `${Number(today.slice(0, 4)) - 16}-0${1 + crypto.randomInt(9)}-1${crypto.randomInt(9)}` : `19${70 + crypto.randomInt(30)}-0${1 + crypto.randomInt(9)}-1${crypto.randomInt(9)}`,
    pick(['M', 'F']),
    pick(config.offices),
    '+2677' + digits(7),
    type,
    doc === 'passport' && type !== 'new' ? 'BN' + digits(7) : null,
    type === 'renewal' ? addDays(today, expiresIn) : null,
    pick(config.offices.slice(0, 5)),
    appt,
    pick(config.timeSlots),
    status,
    approvedish ? 30 : null,
    approvedish ? addDays(today, status === 'completed' ? 5 : 30) : null,
    status === 'declined' ? config.declineReasons[0] : null,
    status === 'pending' ? null : 'admin',
    status === 'pending' ? null : new Date().toISOString(),
    `-${crypto.randomInt(10)} days`,
  );
}
// Give about a third of the demo applicants Setswana as their language.
db.exec("UPDATE applications SET language = 'tn' WHERE reference LIKE '%-DEMO-%' AND id % 3 = 0");
console.log(`Inserted ${plan.length} demo bookings (references BWP-DEMO-xxxx / BWO-DEMO-xxxx).`);
