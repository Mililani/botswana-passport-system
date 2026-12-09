'use strict';

(async function () {
  const $ = (id) => document.getElementById(id);

  /** api() that sends the officer back to sign-in when the session has expired. */
  async function aapi(url, opts) {
    try {
      return await api(url, opts);
    } catch (err) {
      if (err.status === 401) location.replace('/admin/login');
      throw err;
    }
  }

  let me;
  try {
    me = (await api('/api/admin/me')).user;
  } catch {
    location.replace('/admin/login');
    return;
  }
  const cfg = await aapi('/api/config');

  $('shell').hidden = false;
  $('user-name').textContent = me.full_name;
  $('user-role').textContent = me.role;
  $('user-avatar').textContent = me.full_name
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  $('today-label').textContent = `Bookings at a glance · ${fmtDate(cfg.today)}`;
  if (me.role === 'admin') $('nav-audit').hidden = false;
  $('logout-btn').addEventListener('click', async () => {
    await api('/api/admin/logout', { method: 'POST', body: {} }).catch(() => {});
    location.replace('/admin/login');
  });

  const addDays = addDaysIso;
  const shortDoc = (a) => (a.document_type === 'omang' ? 'Omang' : 'Passport');

  // ------------------------------------------------------------ toast
  let toastTimer;
  function toast(kind, message) {
    const t = $('toast');
    // A modal dialog sits in the browser's top layer, so the toast must live inside it to be visible.
    const host = dlg.open ? dlg : document.body;
    if (t.parentElement !== host) host.appendChild(t);
    t.className = `toast alert ${kind}`;
    t.textContent = message;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.hidden = true), 7000);
  }

  // ------------------------------------------------------------ navigation
  const loaders = { overview: loadOverview, applications: loadApplications, sms: loadSms, audit: loadAudit };
  let currentView = 'overview';
  const dlg = $('app-dialog');
  function show(view) {
    currentView = view;
    document.querySelectorAll('.side-nav button').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
    document.querySelectorAll('[data-panel]').forEach((p) => (p.hidden = p.dataset.panel !== view));
    loaders[view]().catch((err) => toast('error', err.message));
  }
  document.querySelectorAll('.side-nav button').forEach((b) => b.addEventListener('click', () => show(b.dataset.view)));

  function setPendingCount(n) {
    const el = $('nav-pending');
    el.textContent = n;
    el.hidden = !n;
  }

  // ------------------------------------------------------------ overview
  async function loadOverview() {
    const s = await aapi('/api/admin/stats');
    setPendingCount(s.counts.pending);

    const cards = [
      ['pending', 'Pending review', s.counts.pending],
      ['approved', 'Approved (active)', s.counts.approved],
      ['completed', 'Completed', s.counts.completed],
      ['declined', 'Declined', s.counts.declined],
      ['expired', 'Expired', s.counts.expired],
      ['', 'Booked today', s.bookedToday],
    ];
    $('stats').innerHTML = cards
      .map(
        ([st, label, n]) =>
          `<button type="button" class="stat ${st}" data-status="${st}"><div class="label">${esc(label)}</div><div class="value">${n}</div></button>`,
      )
      .join('');
    $('stats').querySelectorAll('.stat').forEach((b) =>
      b.addEventListener('click', () => {
        const f = $('filters');
        f.reset();
        f.elements.status.value = b.dataset.status;
        page = 1;
        show('applications');
      }),
    );

    $('overview-alerts').innerHTML = s.smsFailed
      ? `<div class="alert warn">${s.smsFailed} SMS message(s) failed in the last 7 days. Check the SMS log and resend where needed.</div>`
      : '';

    $('urgent-hint').textContent = `Pending renewals whose document has expired or expires within ${cfg.urgentRenewalDays} days`;
    $('urgent').innerHTML = s.urgentRenewals.length
      ? `<div class="table-wrap"><table><thead><tr><th>Reference</th><th>Applicant</th><th>Service</th><th>Document expiry</th><th>Appointment</th></tr></thead><tbody>
          ${s.urgentRenewals
            .map(
              (a) => `<tr class="clickable" data-id="${a.id}">
                <td class="mono">${esc(a.reference)}</td>
                <td>${esc(a.first_name)} ${esc(a.surname)}</td>
                <td>${esc(shortDoc(a))} renewal</td>
                <td>${esc(fmtDate(a.current_doc_expiry))}<br>${expiryBadge(a.days_to_expiry, cfg.urgentRenewalDays)}</td>
                <td>${esc(fmtDate(a.appointment_date))} ${esc(a.appointment_time)}<br><span class="hint">${esc(a.office)}</span></td>
              </tr>`,
            )
            .join('')}</tbody></table></div>`
      : '<p class="empty">No urgent renewals waiting for review.</p>';
    $('urgent').querySelectorAll('tr.clickable').forEach((tr) => tr.addEventListener('click', () => openApp(tr.dataset.id)));

    const docRows = Object.keys(cfg.documentTypes).map(
      (k) => s.byDocument.find((d) => d.document_type === k) || { document_type: k },
    );
    $('by-document').innerHTML = `<div class="table-wrap"><table><thead><tr><th>Service</th><th>Pending</th><th>of which renewals</th><th>Approved</th><th>Completed</th></tr></thead><tbody>
      ${docRows
        .map(
          (d) =>
            `<tr class="clickable" data-doc="${esc(d.document_type)}"><td>${esc(cfg.documentTypes[d.document_type].label)}</td><td>${d.pending || 0}</td><td>${d.pending_renewals || 0}</td><td>${d.approved || 0}</td><td>${d.completed || 0}</td></tr>`,
        )
        .join('')}</tbody></table></div>`;
    $('by-document').querySelectorAll('tr.clickable').forEach((tr) =>
      tr.addEventListener('click', () => {
        filters.reset();
        filters.elements.document.value = tr.dataset.doc;
        page = 1;
        show('applications');
      }),
    );

    $('todays').innerHTML = s.todaysAppointments.length
      ? `<div class="table-wrap"><table><thead><tr><th>Time</th><th>Applicant</th><th>Office</th><th>Status</th></tr></thead><tbody>
          ${s.todaysAppointments
            .map(
              (a) =>
                `<tr class="clickable" data-id="${a.id}"><td>${esc(a.appointment_time)}</td><td>${esc(a.first_name)} ${esc(a.surname)}<br><span class="mono">${esc(a.reference)}</span></td><td>${esc(a.office)}</td><td>${badge(a.status)}</td></tr>`,
            )
            .join('')}</tbody></table></div>`
      : `<p class="empty">No appointments today (${esc(fmtDate(s.today))}).</p>`;
    $('todays').querySelectorAll('tr.clickable').forEach((tr) => tr.addEventListener('click', () => openApp(tr.dataset.id)));

    $('by-office').innerHTML = s.byOffice.length
      ? `<div class="table-wrap"><table><thead><tr><th>Office</th><th>Pending</th><th>Approved</th><th>Completed</th><th>Declined</th></tr></thead><tbody>
          ${s.byOffice
            .map(
              (o) =>
                `<tr><td>${esc(o.office)}</td><td>${o.pending || 0}</td><td>${o.approved || 0}</td><td>${o.completed || 0}</td><td>${o.declined || 0}</td></tr>`,
            )
            .join('')}</tbody></table></div>`
      : '<p class="empty">No bookings yet.</p>';
  }
  $('refresh-overview').addEventListener('click', () => show('overview'));

  // ------------------------------------------------------------ applications
  const filters = $('filters');
  for (const o of cfg.offices) filters.elements.office.add(new Option(o, o));
  let page = 1;
  let lastPage = 1;

  async function loadApplications() {
    const params = new URLSearchParams();
    for (const name of ['status', 'document', 'type', 'office', 'date', 'q']) {
      const v = filters.elements[name].value.trim();
      if (v) params.set(name, v);
    }
    params.set('page', page);
    const data = await aapi('/api/admin/applications?' + params);
    lastPage = Math.max(1, Math.ceil(data.total / data.pageSize));
    page = data.page;

    const tbody = $('app-rows');
    tbody.innerHTML = data.items.length
      ? data.items
          .map(
            (a) => `<tr class="clickable" data-id="${a.id}">
              <td class="mono">${esc(a.reference)}</td>
              <td>${esc(a.first_name)} ${esc(a.surname)}<br><span class="hint">${esc(a.phone)}</span></td>
              <td class="mono">${a.omang ? esc(a.omang) : `${esc(a.birth_certificate_no)}<br><span class="hint">birth cert.</span>`}</td>
              <td><strong>${esc(shortDoc(a))}</strong><br>${esc(a.application_type_label)}${a.application_type === 'renewal' ? '<br>' + expiryBadge(a.days_to_expiry, cfg.urgentRenewalDays) : ''}</td>
              <td>${esc(a.office)}</td>
              <td>${esc(fmtDate(a.appointment_date))}<br><span class="hint">${esc(a.appointment_time)}</span></td>
              <td>${badge(a.status)}${a.completion_deadline && a.status === 'approved' ? `<br><span class="hint">by ${esc(fmtDate(a.completion_deadline))}</span>` : ''}</td>
              <td>${esc(fmtDateTime(a.created_at))}</td>
            </tr>`,
          )
          .join('')
      : `<tr><td colspan="8" class="empty">No applications match these filters.</td></tr>`;
    tbody.querySelectorAll('tr.clickable').forEach((tr) => tr.addEventListener('click', () => openApp(tr.dataset.id)));

    const from = data.total ? (data.page - 1) * data.pageSize + 1 : 0;
    $('pager-info').textContent = `${from}–${Math.min(data.page * data.pageSize, data.total)} of ${data.total}`;
    $('prev-page').disabled = page <= 1;
    $('next-page').disabled = page >= lastPage;
  }
  filters.addEventListener('submit', (e) => {
    e.preventDefault();
    page = 1;
    loadApplications().catch((err) => toast('error', err.message));
  });
  filters.addEventListener('reset', () =>
    setTimeout(() => {
      page = 1;
      loadApplications().catch((err) => toast('error', err.message));
    }),
  );
  filters.elements.status.addEventListener('change', () => filters.requestSubmit());
  filters.elements.office.addEventListener('change', () => filters.requestSubmit());
  filters.elements.document.addEventListener('change', () => filters.requestSubmit());
  filters.elements.type.addEventListener('change', () => filters.requestSubmit());
  filters.elements.date.addEventListener('change', () => filters.requestSubmit());
  $('prev-page').addEventListener('click', () => {
    page = Math.max(1, page - 1);
    loadApplications().catch((err) => toast('error', err.message));
  });
  $('next-page').addEventListener('click', () => {
    page = Math.min(lastPage, page + 1);
    loadApplications().catch((err) => toast('error', err.message));
  });

  // ------------------------------------------------------------ application dialog
  $('dlg-close').addEventListener('click', () => dlg.close());
  dlg.addEventListener('close', () => loaders[currentView]().catch(() => {}));

  async function openApp(id) {
    try {
      const d = await aapi(`/api/admin/applications/${encodeURIComponent(id)}`);
      renderDialog(d);
      if (!dlg.open) dlg.showModal();
    } catch (err) {
      toast('error', err.message);
    }
  }

  const ACTION_LABELS = {
    approve: 'Approved',
    decline: 'Declined',
    complete: 'Marked completed',
    resend_sms: 'SMS resent',
  };


  function renderDialog(d) {
    const a = d.application;
    $('dlg-title').textContent = `${a.first_name} ${a.surname} · ${a.reference}`;
    $('dlg-status').innerHTML = badge(a.status);

    const row = (label, value) => `<div><dt>${esc(label)}</dt><dd>${value}</dd></div>`;
    let html = `<dl class="detail-grid">
      ${row('Service', `${esc(a.document_label)}<br><span class="hint">${esc(a.application_type_label)}</span>`)}
      ${row('Full name', esc([a.first_name, a.middle_names, a.surname].filter(Boolean).join(' ')))}
      ${a.omang ? row('Omang', `<span class="mono">${esc(a.omang)}</span>`) : row('Birth certificate', `<span class="mono">${esc(a.birth_certificate_no)}</span>`)}
      ${a.current_document_no ? row('Current passport no.', `<span class="mono">${esc(a.current_document_no)}</span>`) : ''}
      ${a.current_doc_expiry ? row(`Current ${a.document_type === 'omang' ? 'Omang' : 'passport'} expires`, `${esc(fmtDate(a.current_doc_expiry))}<br>${expiryBadge(a.days_to_expiry, cfg.urgentRenewalDays)}`) : ''}
      ${row('Date of birth', esc(fmtDate(a.date_of_birth)))}
      ${row('Gender', a.gender === 'M' ? 'Male' : 'Female')}
      ${row('Place of birth', esc(a.place_of_birth))}
      ${row('Mobile', esc(a.phone))}
      ${row('Language', `${esc(a.language_label)}<br><span class="hint">SMS are sent in this language</span>`)}
      ${row('Email', esc(a.email || '—'))}
      ${a.guardian_name ? row('Parent / guardian', `${esc(a.guardian_name)}<br><span class="mono">${esc(a.guardian_omang)}</span>`) : ''}
      ${row('Office', esc(a.office))}
      ${row('Appointment', `${esc(fmtDate(a.appointment_date))} at ${esc(a.appointment_time)}`)}
      ${a.completion_deadline ? row('Complete by', `${esc(fmtDate(a.completion_deadline))} (${a.completion_days} days)`) : ''}
      ${a.decline_reason ? row('Decline reason', esc(a.decline_reason)) : ''}
      ${a.admin_note ? row('Internal note', esc(a.admin_note)) : ''}
      ${a.reviewed_by ? row('Reviewed by', `${esc(a.reviewed_by)}<br><span class="hint">${esc(fmtDateTime(a.reviewed_at))}</span>`) : ''}
      ${row('Booked', esc(fmtDateTime(a.created_at)))}
    </dl>`;

    if (a.status === 'expired') {
      html += `<div class="alert warn">The completion period ended on ${esc(fmtDate(a.completion_deadline))} and the applicant has not been marked as completed.</div>`;
    }

    // ---- actions
    if (a.status === 'pending') {
      const timeOptions = cfg.timeSlots
        .map((t) => `<option value="${esc(t)}"${t === a.appointment_time ? ' selected' : ''}>${esc(t)}</option>`)
        .join('');
      html += `<div class="panel approve">
        <h3>Approve booking</h3>
        <div class="grid">
          <div class="field"><label for="ap-days">Days to complete application</label>
            <input id="ap-days" type="number" min="1" max="${d.defaults.maxCompletionDays}" value="${d.defaults.completionDays}"></div>
          <div class="field"><label for="ap-date">Appointment date</label>
            <input id="ap-date" type="date" min="${esc(cfg.today)}" max="${esc(cfg.maxDate)}" value="${esc(a.appointment_date)}"></div>
          <div class="field"><label for="ap-time">Time</label><select id="ap-time">${timeOptions}</select></div>
          <div class="field span-2"><label for="ap-note">Internal note <span class="hint">optional · not sent to applicant</span></label>
            <textarea id="ap-note" rows="2" maxlength="500"></textarea></div>
        </div>
        <p class="deadline-preview" id="ap-preview"></p>
        <div class="sms-preview" id="ap-sms"></div>
        <div class="actions"><button class="btn ok" type="button" id="ap-btn">Approve and send SMS</button></div>
      </div>`;
    }
    if (a.status === 'approved' || a.status === 'expired') {
      html += `<div class="panel">
        <h3>Applicant attended</h3>
        <p class="hint">Use this once the applicant has visited the office and their application has been captured.</p>
        <div class="actions"><button class="btn" type="button" id="complete-btn">Mark as completed</button></div>
      </div>`;
    }
    if (a.status === 'pending' || a.status === 'approved') {
      const reasons = d.declineReasons.map((r) => `<option>${esc(r)}</option>`).join('');
      html += `<div class="panel decline">
        <h3>${a.status === 'approved' ? 'Cancel approval' : 'Decline booking'}</h3>
        <div class="grid">
          <div class="field span-2"><label for="dc-pick">Common reasons</label>
            <select id="dc-pick"><option value="">Choose a reason or type your own below…</option>${reasons}</select></div>
          <div class="field span-2"><label for="dc-reason">Reason sent to applicant by SMS</label>
            <textarea id="dc-reason" rows="2" maxlength="200"></textarea></div>
        </div>
        <br>
        <div class="actions"><button class="btn danger" type="button" id="dc-btn">Decline and send SMS</button></div>
      </div>`;
    }
    if (a.status !== 'expired') {
      html += `<div class="actions"><button class="btn secondary small" type="button" id="resend-btn">Resend latest SMS</button></div><br>`;
    }

    // ---- history
    html += `<div class="two-col">
      <div class="panel"><h3>SMS sent</h3>${
        d.sms.length
          ? `<ul class="timeline">${d.sms
              .map(
                (m) =>
                  `<li><time>${esc(fmtDateTime(m.created_at))}</time>${badge(m.status)} <strong>${esc(m.kind)}</strong><div class="sms-preview">${esc(m.message)}</div>${m.error ? `<span class="error-text">${esc(m.error)}</span>` : ''}</li>`,
              )
              .join('')}</ul>`
          : '<p class="hint">No SMS sent yet.</p>'
      }</div>
      <div class="panel"><h3>History</h3>${
        d.history.length
          ? `<ul class="timeline">${d.history
              .map((h) => {
                let extra = '';
                try {
                  const det = h.details ? JSON.parse(h.details) : null;
                  if (det && det.deadline) extra = ` · ${det.days} days, until ${fmtDate(det.deadline)}`;
                  if (det && det.reason) extra = ` · ${det.reason}`;
                } catch {
                  /* ignore */
                }
                return `<li><time>${esc(fmtDateTime(h.created_at))}</time><strong>${esc(ACTION_LABELS[h.action] || h.action)}</strong> by ${esc(h.username)}${esc(extra)}</li>`;
              })
              .join('')}</ul>`
          : '<p class="hint">No actions yet.</p>'
      }</div>
    </div>`;

    $('dlg-body').innerHTML = html;
    wireDialog(a);
  }

  function smsToast(prefix, sms) {
    if (!sms) return toast('success', prefix);
    if (sms.status === 'sent') toast('success', `${prefix} SMS sent to the applicant.`);
    else toast('warn', `${prefix} But the SMS failed: ${sms.error}. Use "Resend latest SMS" to retry.`);
  }

  async function runAction(btn, url, body, prefix, id) {
    btn.disabled = true;
    try {
      const r = await aapi(url, { method: 'POST', body });
      smsToast(prefix, r.sms);
      await openApp(id);
      const s = await aapi('/api/admin/stats');
      setPendingCount(s.counts.pending);
    } catch (err) {
      toast('error', err.message);
      btn.disabled = false;
    }
  }

  let previewTimer;
  function wireDialog(a) {
    const base = `/api/admin/applications/${a.id}`;

    if ($('ap-btn')) {
      const update = () => {
        const days = parseInt($('ap-days').value, 10);
        const date = $('ap-date').value;
        const time = $('ap-time').value;
        if (!days || days < 1) {
          $('ap-preview').textContent = 'Enter the number of days.';
          $('ap-sms').textContent = '';
          return;
        }
        const deadline = addDays(cfg.today, days);
        const late = date > deadline;
        $('ap-preview').textContent = late
          ? `Warning: the appointment (${fmtDate(date)}) is after the deadline (${fmtDate(deadline)}). Increase the days or move the appointment.`
          : `The applicant must complete their application by ${fmtDate(deadline)}.`;
        $('ap-preview').className = late ? 'deadline-preview error-text' : 'deadline-preview';
        clearTimeout(previewTimer);
        previewTimer = setTimeout(async () => {
          try {
            const p = await aapi(`${base}/sms-preview?${new URLSearchParams({ days, date, time })}`);
            if ($('ap-sms')) $('ap-sms').textContent = `SMS preview (${p.language}): ${p.message}`;
          } catch {
            /* preview is best-effort */
          }
        }, 250);
      };
      ['ap-days', 'ap-date', 'ap-time'].forEach((id) => $(id).addEventListener('input', update));
      update();
      $('ap-btn').addEventListener('click', () =>
        runAction(
          $('ap-btn'),
          `${base}/approve`,
          {
            days: parseInt($('ap-days').value, 10),
            appointment_date: $('ap-date').value,
            appointment_time: $('ap-time').value,
            note: $('ap-note').value,
          },
          'Booking approved.',
          a.id,
        ),
      );
    }

    if ($('dc-btn')) {
      $('dc-pick').addEventListener('change', () => {
        if ($('dc-pick').value) $('dc-reason').value = $('dc-pick').value;
      });
      $('dc-btn').addEventListener('click', () => {
        const reason = $('dc-reason').value.trim();
        if (reason.length < 5) return toast('error', 'Enter a reason for the applicant.');
        if (!confirm(`Decline booking ${a.reference}? The applicant will be told by SMS.`)) return;
        runAction($('dc-btn'), `${base}/decline`, { reason }, 'Booking declined.', a.id);
      });
    }

    if ($('complete-btn')) {
      $('complete-btn').addEventListener('click', () => {
        if (!confirm(`Mark ${a.reference} as completed?`)) return;
        runAction($('complete-btn'), `${base}/complete`, {}, 'Marked as completed.', a.id);
      });
    }

    if ($('resend-btn')) {
      $('resend-btn').addEventListener('click', () => runAction($('resend-btn'), `${base}/resend-sms`, {}, 'Resent.', a.id));
    }
  }

  // ------------------------------------------------------------ SMS log
  async function loadSms() {
    const { items } = await aapi('/api/admin/sms-log');
    const tbody = $('sms-rows');
    tbody.innerHTML = items.length
      ? items
          .map(
            (m) => `<tr${m.application_id ? ` class="clickable" data-id="${m.application_id}"` : ''}>
              <td>${esc(fmtDateTime(m.created_at))}</td>
              <td class="mono">${esc(m.reference || '—')}</td>
              <td>${esc(m.kind)}</td>
              <td>${esc(m.phone)}</td>
              <td class="msg">${esc(m.message)}${m.error ? `<br><span class="error-text">${esc(m.error)}</span>` : ''}</td>
              <td>${badge(m.status)}<br><span class="hint">${esc(m.provider)}</span></td>
            </tr>`,
          )
          .join('')
      : '<tr><td colspan="6" class="empty">No SMS sent yet.</td></tr>';
    tbody.querySelectorAll('tr.clickable').forEach((tr) => tr.addEventListener('click', () => openApp(tr.dataset.id)));
  }
  $('refresh-sms').addEventListener('click', () => show('sms'));

  // ------------------------------------------------------------ Audit log
  async function loadAudit() {
    const { items } = await aapi('/api/admin/audit');
    $('audit-rows').innerHTML = items.length
      ? items
          .map(
            (l) => `<tr>
              <td>${esc(fmtDateTime(l.created_at))}</td>
              <td>${esc(l.username || '—')}</td>
              <td>${esc(l.action)}</td>
              <td class="mono">${esc(l.reference || '')}</td>
              <td class="mono">${esc(l.details || '')}</td>
              <td class="mono">${esc(l.ip || '')}</td>
            </tr>`,
          )
          .join('')
      : '<tr><td colspan="6" class="empty">No entries yet.</td></tr>';
  }
  $('refresh-audit').addEventListener('click', () => show('audit'));

  show('overview');
  setInterval(() => {
    if (!dlg.open && currentView === 'overview') loadOverview().catch(() => {});
  }, 60000);
})();
