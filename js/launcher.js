'use strict';

/* Poglyad · Лаунчер: оболочка, настройки, вкладки (Этап 3 расширит до Хаба) */

/* ===== Настройки ===== */
function renderSettings() {
  const installBtn = $('#installBtn');
  if (installBtn) {
    const standalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)
      || window.navigator.standalone === true;
    installBtn.hidden = !deferredInstallPrompt || standalone;
  }

  const status = $('#backupStatus');
  if (status) {
    const days = backupDaysAgo();
    if (days === null) {
      status.textContent = 'Резервная копия ещё не создавалась. Сохраните базу после первых карточек — так прогресс не потеряется.';
      status.classList.add('warning');
    } else {
      status.textContent = `Последняя копия: ${formatDate(meta.lastBackupAt)}${days === 0 ? ' (сегодня)' : ` (${dayCount(days)} назад)`}.`;
      status.classList.toggle('warning', days >= 7);
    }
  }

  $$('#themeChoices [data-theme-choice]').forEach(button => {
    const active = button.dataset.themeChoice === meta.theme;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });

  updateTrainingModeUI();
}

function updateAll() {
  updateStats();
  if (!$('#view-cards').hidden) renderList();
  renderSettings();
  updateBackupBanner();
  applyTheme();
  renderStreak();
  renderSport();
}

function setMoreTab(tab) {
  moreTab = tab === 'sport' ? 'sport' : 'words';
  $$('#moreTabs [data-more-tab]').forEach(button => {
    const active = button.dataset.moreTab === moreTab;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  const wordsHost = $('#moreWords');
  const sportHost = $('#moreSport');
  if (wordsHost) wordsHost.hidden = moreTab !== 'words';
  if (sportHost) sportHost.hidden = moreTab !== 'sport';
  if (moreTab === 'sport') renderSport();
  else renderStreak();
}

/* ===== Вкладки ===== */
function showTab(name, options = {}) {
  const known = ['study', 'cards', 'settings'];
  if (!known.includes(name)) name = 'study';
  refreshDayState();
  stopPlayback();

  $$('.tabbar [data-tab]').forEach(button => {
    const active = button.dataset.tab === name;
    button.classList.toggle('active', active);
    if (active) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });

  $$('main > section').forEach(section => {
    section.hidden = section.id !== `view-${name}`;
  });

  if (name === 'study') startStudy(options.mode || 'due');
  if (name === 'cards') renderList();
  if (name === 'settings') {
    renderSettings();
    renderStreak();
    renderSport();
    if (options.moreTab) setMoreTab(options.moreTab);
  }
  window.scrollTo({ top: 0, behavior: 'auto' });
}
