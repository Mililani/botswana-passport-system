'use strict';

(async function () {
  const $ = (id) => document.getElementById(id);
  const t = I18N.t;
  const form = $('booking-form');
  const alertBox = $('form-alert');
  const officeSel = $('office');
  const dateInput = $('appointment_date');
  const slotsEl = $('slots');
  const slotMsg = $('slot-message');
  const dobInput = $('date_of_birth');
  const typeSel = $('application_type');
  const expiryInput = $('current_doc_expiry');
  const renewalBox = $('renewal-status');
  const submitBtn = $('submit-btn');
  let selectedTime = '';
  let slotData = null; // last slot response, re-rendered on language change
  let lastBooking = null;
  let cfg;

  try {
    cfg = await api('/api/config');
  } catch (err) {
    showAlert(alertBox, 'error', `${t('err.unavailable')} ${err.message}`);
    return;
  }

  for (const o of cfg.offices) officeSel.add(new Option(o, o));
  dateInput.min = cfg.minDate;
  dateInput.max = cfg.maxDate;
  dobInput.max = cfg.today;

  const docType = () => form.querySelector('input[name=document_type]:checked')?.value || '';

  // ------------------------------------------------------------ service & application type
  function fillTypes() {
    const doc = cfg.documentTypes[docType()];
    const previous = typeSel.value;
    typeSel.length = 1; // keep "Select…"
    if (!doc) return;
    for (const value of Object.keys(doc.applicationTypes)) typeSel.add(new Option(t(`type.${docType()}.${value}`), value));
    if (doc.applicationTypes[previous]) typeSel.value = previous;
  }

  function onDocChange() {
    fillTypes();
    $('service-fields').hidden = !cfg.documentTypes[docType()];
    setFieldError('document_type', '');
    onTypeChange();
    loadSlots();
  }

  function onTypeChange() {
    const doc = docType();
    const type = typeSel.value;
    const firstOmang = doc === 'omang' && type === 'new';
    $('omang-field').hidden = firstOmang;
    $('birthcert-field').hidden = !firstOmang;
    $('doc-no-field').hidden = !(doc === 'passport' && type && type !== 'new');
    $('doc-no-hint').textContent = t(type === 'renewal' ? 'required' : 'ifknown');
    $('expiry-field').hidden = type !== 'renewal';
    $('expiry-label').textContent = t(`f.expiry.${doc === 'omang' ? 'omang' : 'passport'}`);
    updateRenewalStatus();
  }

  function updateRenewalStatus() {
    const docKey = docType();
    const doc = cfg.documentTypes[docKey];
    if (!doc || typeSel.value !== 'renewal' || !expiryInput.value) {
      renewalBox.hidden = true;
      return;
    }
    const expiry = expiryInput.value;
    const days = daysBetweenIso(cfg.today, expiry);
    const opens = addMonthsIso(expiry, -doc.renewalWindowMonths);
    if (cfg.today < opens) {
      showAlert(renewalBox, 'error', t(`ren.tooEarly.${docKey}`, { expiry: fmtDate(expiry), n: doc.renewalWindowMonths, opens: fmtDate(opens) }));
    } else if (days < 0) {
      showAlert(renewalBox, 'warn', t(`ren.expired.${docKey}`, { days: -days, expiry: fmtDate(expiry) }));
    } else {
      showAlert(renewalBox, 'success', t(`ren.expires.${docKey}`, { days, expiry: fmtDate(expiry) }));
    }
  }

  form.querySelectorAll('input[name=document_type]').forEach((r) => r.addEventListener('change', onDocChange));
  typeSel.addEventListener('change', onTypeChange);
  expiryInput.addEventListener('change', updateRenewalStatus);

  function preselect(doc, type) {
    const radio = form.querySelector(`input[name=document_type][value="${CSS.escape(doc)}"]`);
    if (!radio) return;
    radio.checked = true;
    onDocChange();
    if (type && cfg.documentTypes[doc].applicationTypes[type]) {
      typeSel.value = type;
      onTypeChange();
    }
  }
  document.querySelectorAll('#quick-links button').forEach((b) =>
    b.addEventListener('click', () => {
      preselect(b.dataset.doc, b.dataset.type);
      form.scrollIntoView({ behavior: 'smooth' });
      (b.dataset.type === 'renewal' ? expiryInput : typeSel).focus({ preventScroll: true });
    }),
  );
  const qs = new URLSearchParams(location.search);
  if (qs.get('service')) preselect(qs.get('service'), qs.get('type'));

  // ------------------------------------------------------------ guardian
  function ageFrom(dob) {
    const [y, m, d] = dob.split('-').map(Number);
    const [ty, tm, td] = cfg.today.split('-').map(Number);
    let age = ty - y;
    if (tm < m || (tm === m && td < d)) age--;
    return age;
  }
  dobInput.addEventListener('change', () => {
    $('guardian-section').hidden = !(dobInput.value && ageFrom(dobInput.value) < 18);
  });

  // ------------------------------------------------------------ time slots
  function renderSlots() {
    slotsEl.innerHTML = '';
    if (!slotData) {
      slotMsg.textContent = t('slots.choose');
      return;
    }
    if (slotData.message) {
      slotMsg.textContent = slotData.message;
      return;
    }
    const open = slotData.slots.filter((s) => s.available > 0).length;
    slotMsg.textContent = t(open ? 'slots.select' : 'slots.full');
    for (const s of slotData.slots) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'slot' + (s.time === selectedTime ? ' selected' : '');
      b.disabled = s.available === 0;
      b.innerHTML = `${esc(s.time)}<small>${esc(s.available ? t('slot.left', { n: s.available }) : t('slot.full'))}</small>`;
      b.setAttribute('aria-pressed', String(s.time === selectedTime));
      b.addEventListener('click', () => {
        selectedTime = s.time;
        for (const other of slotsEl.children) {
          other.classList.toggle('selected', other === b);
          other.setAttribute('aria-pressed', String(other === b));
        }
        setFieldError('appointment_time', '');
      });
      slotsEl.appendChild(b);
    }
  }

  async function loadSlots() {
    selectedTime = '';
    slotData = null;
    if (!docType() || !officeSel.value || !dateInput.value) return renderSlots();
    slotsEl.innerHTML = '';
    slotMsg.textContent = t('slots.loading');
    try {
      const q = new URLSearchParams({ document: docType(), office: officeSel.value, date: dateInput.value, lang: I18N.lang });
      slotData = await api('/api/slots?' + q);
      renderSlots();
    } catch (err) {
      slotMsg.textContent = err.message;
    }
  }
  officeSel.addEventListener('change', loadSlots);
  dateInput.addEventListener('change', loadSlots);
  renderSlots();

  // ------------------------------------------------------------ errors
  function setFieldError(name, message) {
    let target = form.querySelector(`.error-text[data-for="${name}"]`);
    const input = form.elements[name];
    const field = input && input.closest ? input.closest('.field') : null;
    if (!target && field) target = field.querySelector('.error-text');
    if (target) target.textContent = message || '';
    if (field) field.classList.toggle('invalid', !!message);
  }
  function clearErrors() {
    form.querySelectorAll('.error-text').forEach((e) => (e.textContent = ''));
    form.querySelectorAll('.field.invalid').forEach((f) => f.classList.remove('invalid'));
    alertBox.hidden = true;
  }

  // ------------------------------------------------------------ submit
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors();
    const body = Object.fromEntries(new FormData(form).entries());
    body.consent = $('consent').checked;
    body.appointment_time = selectedTime;
    body.lang = I18N.lang; // SMS messages are sent in this language

    const missing = [];
    if (!docType()) missing.push(['document_type', t('err.chooseService')]);
    if (!selectedTime) missing.push(['appointment_time', t('err.selectTime')]);
    if (!body.consent) missing.push(['consent', t('err.consent')]);
    if (missing.length) {
      // Ask the server too so every field error is shown at once, not just these.
      if (docType()) {
        try {
          const r = await api('/api/bookings/validate', { method: 'POST', body: { ...body, appointment_time: body.appointment_time || '' } });
          for (const [k, v] of Object.entries(r.fields || {})) setFieldError(k, v);
        } catch { /* fall back to the checks below */ }
      }
      missing.forEach(([k, v]) => setFieldError(k, v));
      showAlert(alertBox, 'error', t('err.fix'));
      alertBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = t('submitting');
    try {
      lastBooking = await api('/api/bookings', { method: 'POST', body });
      showSuccess();
    } catch (err) {
      showAlert(alertBox, 'error', err.message);
      if (err.fields) for (const [k, v] of Object.entries(err.fields)) setFieldError(k, v);
      if (err.fields && err.fields.appointment_time) loadSlots();
      alertBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = t('submit');
    }
  });

  function showSuccess() {
    const r = lastBooking;
    if (!r) return;
    const docKey = r.document_type;
    const typeKey = r.application_type_code;
    $('booking-section').hidden = true;
    $('success-section').hidden = false;
    $('success-ref').textContent = r.reference;
    $('success-summary').innerHTML = `
      <dt>${esc(t('sum.service'))}</dt><dd>${esc(t(`doc.${docKey}.long`))}</dd>
      <dt>${esc(t('sum.application'))}</dt><dd>${esc(typeKey ? t(`type.${docKey}.${typeKey}`) : r.application_type)}</dd>
      <dt>${esc(t('sum.status'))}</dt><dd>${badge(r.status)}</dd>
      <dt>${esc(t('sum.office'))}</dt><dd>${esc(r.office)}</dd>
      <dt>${esc(t('sum.date'))}</dt><dd>${esc(fmtDate(r.appointment_date))}</dd>
      <dt>${esc(t('sum.time'))}</dt><dd>${esc(r.appointment_time)}</dd>`;
    $('success-sms').textContent = t(r.sms_sent ? 'success.sms' : 'success.noSms', { phone: r.phone });
    $('status-link').href = `/status?ref=${encodeURIComponent(r.reference)}`;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ------------------------------------------------------------ language change: re-render dynamic text
  I18N.onChange(() => {
    fillTypes();
    if (cfg.documentTypes[docType()]) onTypeChange();
    if (slotData && !slotData.message) renderSlots();
    else if (slotData) loadSlots();
    else renderSlots();
    if (!$('success-section').hidden) showSuccess();
  });
})();
