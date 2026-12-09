'use strict';
// Welcome page: renders requirement lists, renewal windows and service tags from the server config.
(async function () {
  const $ = (id) => document.getElementById(id);
  let cfg;
  try {
    cfg = await api('/api/config');
  } catch {
    return; // static content still explains the process
  }
  let tab = 'passport';

  function render() {
    const t = I18N.t;
    for (const doc of Object.keys(cfg.documentTypes)) {
      // Short labels ("Replacement (lost)" -> "Replacement"), each shown once.
      const labels = Object.keys(cfg.documentTypes[doc].applicationTypes)
        .map((type) => t(`type.${doc}.${type}`).replace(/\s*\(.*\)$/, ''));
      $(`tags-${doc}`).innerHTML = [...new Set(labels)].map((l) => `<li>${esc(l)}</li>`).join('');
    }
    $('req-list').innerHTML = Object.entries(cfg.requirements[tab])
      .map(
        ([type, items]) =>
          `<li><strong>${esc(t(`type.${tab}.${type}`))}</strong><div class="chips">${items
            .map((c) => `<span>${esc(t(`req.${c}`))}</span>`)
            .join('')}</div></li>`,
      )
      .join('');
    $('renew-passport').textContent = t('w.renew.passport', { n: cfg.documentTypes.passport.renewalWindowMonths });
    $('renew-omang').textContent = t('w.renew.omang', { n: cfg.documentTypes.omang.renewalWindowMonths });
  }

  document.querySelectorAll('[data-tab]').forEach((b) =>
    b.addEventListener('click', () => {
      tab = b.dataset.tab;
      document.querySelectorAll('[data-tab]').forEach((x) => {
        x.classList.toggle('active', x === b);
        x.setAttribute('aria-selected', String(x === b));
      });
      render();
    }),
  );

  I18N.onChange(render);
  render();
})();
