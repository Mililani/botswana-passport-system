'use strict';

/** Public pages load i18n.js (English / Setswana); the admin dashboard stays in English. */
const hasI18n = () => typeof I18N !== 'undefined';

/** fetch wrapper: JSON in, JSON out; throws Error with .status and .fields on failure. */
async function api(url, { method = 'GET', body } = {}) {
  const opts = { method, headers: { Accept: 'application/json' }, credentials: 'same-origin' };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(url, opts);
  } catch {
    const msg = hasI18n() ? I18N.t('net.error') : 'Could not reach the server. Check your connection and try again.';
    throw Object.assign(new Error(msg), { status: 0 });
  }
  let data = {};
  try {
    data = await res.json();
  } catch {
    /* empty body */
  }
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.fields = data.fields;
    throw err;
  }
  return data;
}

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function fmtDate(iso) {
  if (!iso) return '—';
  if (hasI18n()) return I18N.date(iso);
  return new Date(iso.slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-GB', {
    timeZone: 'UTC',
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

/** SQLite datetime('now') is UTC 'YYYY-MM-DD HH:MM:SS'; show it in Botswana time. */
function fmtDateTime(sqlUtc) {
  if (!sqlUtc) return '—';
  const d = new Date(sqlUtc.replace(' ', 'T') + (sqlUtc.endsWith('Z') ? '' : 'Z'));
  return d.toLocaleString('en-GB', {
    timeZone: 'Africa/Gaborone',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function addDaysIso(iso, n) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function addMonthsIso(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(d, last));
  return t.toISOString().slice(0, 10);
}

function daysBetweenIso(a, b) {
  return Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000);
}

/** "Expired 12 days ago" / "Expires in 40 days" badge for a renewal. */
function expiryBadge(days, urgentDays = 30) {
  if (days === null || days === undefined) return '';
  if (days < 0) return `<span class="badge urgent">Expired ${-days} day${days === -1 ? '' : 's'} ago</span>`;
  if (days === 0) return '<span class="badge urgent">Expires today</span>';
  const cls = days <= urgentDays ? 'soon' : 'doc';
  return `<span class="badge ${cls}">Expires in ${days} day${days === 1 ? '' : 's'}</span>`;
}

const STATUS_LABELS = {
  pending: 'Pending review',
  approved: 'Approved',
  declined: 'Declined',
  completed: 'Completed',
  expired: 'Expired',
};

function badge(status) {
  const label = hasI18n() ? I18N.t(`status.${status}`) : STATUS_LABELS[status] || status;
  return `<span class="badge ${esc(status)}">${esc(label)}</span>`;
}

function showAlert(el, kind, message) {
  el.className = `alert ${kind}`;
  el.textContent = message;
  el.hidden = false;
}
