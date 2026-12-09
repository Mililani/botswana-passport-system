'use strict';

(function () {
  const form = document.getElementById('login-form');
  const alertBox = document.getElementById('login-alert');
  const btn = document.getElementById('login-btn');

  // Already signed in? Go straight to the dashboard.
  api('/api/admin/me').then(() => location.replace('/admin'), () => {});

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    alertBox.hidden = true;
    btn.disabled = true;
    try {
      await api('/api/admin/login', {
        method: 'POST',
        body: { username: form.elements.username.value, password: form.elements.password.value },
      });
      location.replace('/admin');
    } catch (err) {
      showAlert(alertBox, 'error', err.message);
      form.elements.password.value = '';
      form.elements.password.focus();
    } finally {
      btn.disabled = false;
    }
  });
})();
