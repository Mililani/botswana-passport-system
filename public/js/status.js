'use strict';

(function () {
  const t = I18N.t;
  const form = document.getElementById('status-form');
  const alertBox = document.getElementById('status-alert');
  const result = document.getElementById('result');
  const btn = document.getElementById('status-btn');
  let last = null; // last result, re-rendered when the language changes

  const preset = new URLSearchParams(location.search).get('ref');
  if (preset) {
    form.elements.ref.value = preset;
    form.elements.id_number.focus();
  }

  const typeKey = (r) => r.application_type_code;

  function message(r) {
    switch (r.status) {
      case 'pending':
        return { kind: 'warn', text: t('st.pending') };
      case 'approved':
        return {
          kind: 'success',
          text: t('st.approved', {
            office: r.office,
            date: fmtDate(r.appointment_date),
            time: r.appointment_time,
            days: r.completion_days,
            deadline: fmtDate(r.completion_deadline),
          }),
        };
      case 'declined':
        return { kind: 'error', text: t('st.declined', { reason: r.decline_reason }) };
      case 'completed':
        return { kind: 'info', text: t(`st.completed.${r.document_type}`) };
      case 'expired':
        return { kind: 'warn', text: t('st.expired', { deadline: fmtDate(r.completion_deadline) }) };
      default:
        return { kind: 'info', text: '' };
    }
  }

  function render() {
    const r = last;
    if (!r) return;
    const m = message(r);
    const tk = typeKey(r);
    const row = (label, value) => `<div><dt>${esc(t(label))}</dt><dd>${value}</dd></div>`;
    result.innerHTML = `
      <div class="result-head"><h2>${esc(t('st.booking'))} <span class="mono">${esc(r.reference)}</span></h2>${badge(r.status)}</div>
      <div class="alert ${m.kind}">${esc(m.text)}</div>
      <dl class="detail-grid">
        ${row('d.applicant', esc(r.first_name))}
        ${row('d.service', esc(t(`doc.${r.document_type}.long`)))}
        ${row('d.apptype', esc(tk ? t(`type.${r.document_type}.${tk}`) : r.application_type))}
        ${r.current_doc_expiry ? row('d.expires', esc(fmtDate(r.current_doc_expiry))) : ''}
        ${row('d.office', esc(r.office))}
        ${row('d.appointment', `${esc(fmtDate(r.appointment_date))} ${esc(t('at'))} ${esc(r.appointment_time)}`)}
        ${r.completion_deadline ? row('d.completeBy', esc(fmtDate(r.completion_deadline))) : ''}
        ${row('d.bookedOn', esc(fmtDateTime(r.created_at)))}
      </dl>`;
    result.hidden = false;
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    alertBox.hidden = true;
    result.hidden = true;
    last = null;
    const ref = form.elements.ref.value.trim();
    const idNumber = form.elements.id_number.value.trim();
    if (!ref || idNumber.length < 4) {
      showAlert(alertBox, 'error', t('st.missing'));
      return;
    }
    btn.disabled = true;
    try {
      last = await api(`/api/bookings/status?${new URLSearchParams({ ref, id: idNumber, lang: I18N.lang })}`);
      render();
    } catch (err) {
      showAlert(alertBox, 'error', err.message);
    } finally {
      btn.disabled = false;
    }
  });

  I18N.onChange(render);
})();
