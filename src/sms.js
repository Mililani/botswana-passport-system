'use strict';
const { db } = require('./db');
const config = require('./config');
const { t, lang: pickLang, formatDate, translateReason } = require('./i18n');

/** "Omang wa gago, pego ya mapodise le ..." / "your Omang, a police report and ..." */
function bringList(a, lang = a.language) {
  const L = pickLang(lang);
  const codes = [...(config.requirements[a.document_type]?.[a.application_type] || ['omang'])];
  if (a.guardian_name) codes.push('guardian');
  const items = codes.map((c) => t(L, `bring.${c}`));
  return items.length > 1 ? `${items.slice(0, -1).join(', ')} ${t(L, 'and')} ${items.at(-1)}` : items[0];
}

function serviceWord(a, L) {
  return t(L, `sms.svc.${a.document_type}${a.application_type === 'renewal' ? '.renewal' : ''}`);
}

/** Builds the SMS text for an event, in the applicant's booking language. */
function buildMessage(kind, a) {
  const L = pickLang(a.language);
  const vars = {
    name: a.first_name,
    svc: serviceWord(a, L),
    ref: a.reference,
    office: a.office,
    date: formatDate(a.appointment_date, L),
    time: a.appointment_time,
    days: a.completion_days,
    deadline: formatDate(a.completion_deadline, L),
    bring: bringList(a, L),
    reason: translateReason(a.decline_reason, L),
    url: config.sms.publicUrl,
  };
  const key = kind === 'completed' ? `sms.completed.${a.document_type}` : `sms.${kind}`;
  return t(L, key, vars);
}

const KINDS = ['received', 'approved', 'declined', 'completed'];

async function sendViaTwilio(to, body) {
  const { accountSid, authToken, from } = config.sms.twilio;
  if (!accountSid || !authToken || !from) throw new Error('Twilio is not configured (TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN / TWILIO_FROM)');
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`, {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + Buffer.from(`${accountSid}:${authToken}`).toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ To: to, From: from, Body: body }),
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || `Twilio responded ${res.status}`);
  return data.sid;
}

async function sendViaConsole(to, body) {
  console.log(`[SMS -> ${to}] ${body}`);
  return 'console-' + Date.now();
}

const providers = { twilio: sendViaTwilio, console: sendViaConsole };

/**
 * Sends the SMS for an application event and records it in sms_log.
 * Never throws: a failed SMS must not undo the booking or the decision.
 */
async function notify(kind, application) {
  if (!KINDS.includes(kind)) throw new Error(`Unknown SMS kind: ${kind}`);
  const message = buildMessage(kind, application);
  const provider = providers[config.sms.provider] ? config.sms.provider : 'console';

  let status = 'sent';
  let providerRef = null;
  let error = null;
  try {
    providerRef = await providers[provider](application.phone, message);
  } catch (err) {
    status = 'failed';
    error = String(err.message || err).slice(0, 500);
    console.error(`[SMS] ${kind} for ${application.reference} failed: ${error}`);
  }

  db.prepare(
    `INSERT INTO sms_log (application_id, kind, phone, message, provider, status, provider_ref, error)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(application.id, kind, application.phone, message, provider, status, providerRef, error);

  return { status, message, error };
}

module.exports = { notify, buildMessage, bringList };
