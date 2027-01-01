'use strict';

/* Poglyad · Лаунчер: Хаб, оболочка, навигация модулей */

PG.currentView = 'hub';
PG.currentModule = 'hub';
PG.currentTab = 'hub';

const PG_WORDS_VIEWS = {
  study: 'view-study',
  cards: 'view-cards',
  settings: 'view-settings'
};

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

PG.refreshBadges = function refreshBadges() {
  const badges = [
    ['words', 'hubBadgeWords'],
    ['sport', 'hubBadgeSport'],
    ['exams', 'hubBadgeExams']
  ];
  for (const [moduleId, elementId] of badges) {
    const el = document.getElementById(elementId);
    if (!el) continue;
    const module = PG.getModule(moduleId);
    if (!module || typeof module.getBadge !== 'function') continue;
    const badge = module.getBadge();
    if (badge !== undefined && badge !== null) el.textContent = String(badge);
  }
};

PG.refreshAll = function refreshAll() {
  updateStats();
  if (PG.currentModule === 'words' && PG.currentView === 'cards') renderList();
  renderSettings();
  updateBackupBanner();
  applyTheme();
  renderStreak();
  renderSport();
  PG.refreshBadges();
};

function updateAll() {
  PG.refreshAll();
}

PG.afterDataChange = function afterDataChange() {
  current = null;
  queue = [];
  sessionRated = 0;
  scheduleEditorBuilt = false;
  scheduleEditorDirty = false;
  PG.refreshAll();
  if (PG.currentModule === 'words' && PG.currentView === 'study' && !$('#view-study').hidden) startStudy(studyMode);
};

function setMoreTab(tab) {
  moreTab = tab === 'sport' ? 'sport' : 'words';
  if (moreTab === 'sport') showTab('sport');
  else showTab('settings');
}

/* ===== Маршруты и история ===== */
function parseTabParam(tab) {
  switch (tab) {
    case 'study':
      return { moduleId: 'words', tabId: 'study' };
    case 'cards':
      return { moduleId: 'words', tabId: 'cards' };
    case 'add':
      return { moduleId: 'words', tabId: 'study', openAdd: true };
    case 'settings':
      return { moduleId: 'words', tabId: 'settings' };
    case 'sport':
      return { moduleId: 'sport', tabId: 'today' };
    case 'exams':
      return { moduleId: 'exams', tabId: 'training' };
    case 'hub':
    case null:
    case '':
      return { moduleId: 'hub', tabId: 'hub' };
    default:
      return { moduleId: 'hub', tabId: 'hub' };
  }
}

function normalizeRoute(moduleId, tabId) {
  if (!moduleId || moduleId === 'hub') return { moduleId: 'hub', tabId: 'hub' };
  const module = PG.getModule(moduleId);
  if (!module) return { moduleId: 'hub', tabId: 'hub' };
  const tabs = (module.tabs || []).filter(tab => tab.action !== 'add');
  const hasTab = tabs.some(tab => tab.id === tabId);
  const fallback = moduleId === 'words' ? 'study' : (tabs[0] ? tabs[0].id : '');
  return { moduleId, tabId: hasTab ? tabId : fallback };
}

function routeUrl(moduleId, tabId) {
  try {
    const url = new URL(window.location.href);
    if (moduleId === 'words') {
      url.searchParams.set('tab', tabId === 'study' ? 'study' : tabId === 'cards' ? 'cards' : 'settings');
    } else if (moduleId === 'sport') {
      url.searchParams.set('tab', 'sport');
    } else if (moduleId === 'exams') {
      url.searchParams.set('tab', 'exams');
    } else {
      url.searchParams.delete('tab');
    }
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return window.location.pathname;
  }
}

function hubHistoryState() {
  return { pg: 'hub' };
}

function moduleHistoryState(moduleId, tabId, hubBehind = true) {
  return { pg: 'module', module: moduleId, tab: tabId, hubBehind: hubBehind !== false };
}

/* ===== Отрисовка оболочки ===== */
function createTabButton(module, tab) {
  const button = document.createElement('button');
  button.type = 'button';
  if (tab.action === 'add') {
    button.dataset.action = tab.action;
    button.className = 'tab-add';
    button.setAttribute('aria-label', tab.label || 'Добавить');
  } else {
    button.dataset.tab = tab.id;
    const active = PG.currentModule === module.id && PG.currentView === tab.id;
    if (active) {
      button.classList.add('active');
      button.setAttribute('aria-current', 'page');
    }
  }
  const icon = document.createElement('span');
  icon.className = 'tab-icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.textContent = tab.icon || '';
  const label = document.createElement('span');
  label.className = 'tab-label';
  label.textContent = tab.label || tab.id;
  button.append(icon, label);
  if (module.id === 'sport' && tab.id === 'today') {
    const dot = document.createElement('span');
    dot.className = 'tab-dot';
    dot.id = 'sportTabDot';
    dot.hidden = true;
    dot.setAttribute('aria-hidden', 'true');
    button.appendChild(dot);
  }
  return button;
}

function renderTabbar(module) {
  const bar = $('#tabbar');
  if (!bar) return;
  if (!module || !Array.isArray(module.tabs) || !module.tabs.length) {
    bar.replaceChildren();
    bar.hidden = true;
    return;
  }
  bar.replaceChildren(...module.tabs.map(tab => createTabButton(module, tab)));
  bar.hidden = false;
  bar.setAttribute('aria-label', `Навигация: ${module.title || module.id}`);
}

function renderAppHeader(module) {
  const inModule = !!module;
  const hubBrand = $('#hubBrand');
  const hubMark = $('#hubMark');
  const backBtn = $('#hubBackBtn');
  const heading = $('#moduleHeading');
  const mark = $('#moduleMark');
  const header = $('#appHeader');
  if (hubBrand) hubBrand.hidden = inModule;
  if (hubMark) hubMark.hidden = inModule;
  if (backBtn) backBtn.hidden = !inModule;
  if (heading) heading.hidden = !inModule;
  if (mark) mark.hidden = !inModule;
  if (header) header.classList.toggle('module-mode', inModule);
  if (inModule) {
    const title = $('#moduleTitle');
    if (title) title.textContent = module.title || module.id;
    if (mark) mark.textContent = module.icon || '';
  }
}

function applyRoute(moduleId, tabId, options = {}) {
  const route = normalizeRoute(moduleId, tabId);
  const module = route.moduleId === 'hub' ? null : PG.getModule(route.moduleId);
  refreshDayState();
  stopPlayback();

  PG.currentModule = route.moduleId;
  PG.currentView = route.tabId;
  PG.currentTab = route.tabId;
  if (route.moduleId === 'sport') moreTab = 'sport';
  else if (route.moduleId === 'words') moreTab = 'words';

  $$('main > section').forEach(section => { section.hidden = true; });

  if (route.moduleId === 'hub') {
    const hub = $('#view-hub');
    if (hub) hub.hidden = false;
  } else if (route.moduleId === 'words') {
    const view = document.getElementById(PG_WORDS_VIEWS[route.tabId] || 'view-study');
    if (view) view.hidden = false;
  } else if (route.moduleId === 'sport') {
    const view = $('#view-sport');
    if (view) view.hidden = false;
    $$('#view-sport [data-sport-panel]').forEach(panel => {
      panel.hidden = panel.dataset.sportPanel !== route.tabId;
    });
  } else if (route.moduleId === 'exams') {
    const view = $('#view-exams');
    if (view) view.hidden = false;
    $$('#view-exams [data-exam-panel]').forEach(panel => {
      panel.hidden = panel.dataset.examPanel !== route.tabId;
    });
  }

  renderAppHeader(module);
  renderTabbar(module);

  if (route.moduleId === 'words') {
    updateStats();
    if (route.tabId === 'study') startStudy(options.mode || 'due');
    else if (route.tabId === 'cards') renderList();
    else if (route.tabId === 'settings') {
      renderSettings();
      renderStreak();
    }
  } else if (route.moduleId === 'sport') {
    renderSport();
  } else if (route.moduleId === 'exams') {
    if (module && typeof module.onShow === 'function') module.onShow(route.tabId);
  } else if (route.moduleId === 'hub') {
    renderSettings();
    updateBackupBanner();
    renderStreak();
  }

  PG.refreshBadges();
  window.scrollTo({ top: 0, behavior: 'auto' });
}

function navigate(moduleId, tabId, options = {}) {
  const route = normalizeRoute(moduleId, tabId);
  if (route.moduleId === 'hub') {
    if (PG.currentModule === 'hub') {
      if (!options.fromPop) applyRoute('hub', 'hub', options);
      return;
    }
    if (options.fromPop) {
      applyRoute('hub', 'hub', options);
      return;
    }
    const state = window.history.state;
    if (state && state.pg === 'module' && state.hubBehind) {
      window.history.back();
      return;
    }
    window.history.replaceState(hubHistoryState(), '', routeUrl('hub', 'hub'));
    applyRoute('hub', 'hub', options);
    return;
  }

  if (options.fromPop) {
    applyRoute(route.moduleId, route.tabId, options);
    return;
  }

  const hubBehind = PG.currentModule === 'hub'
    ? true
    : (window.history.state && window.history.state.pg === 'module' ? window.history.state.hubBehind !== false : true);
  const state = moduleHistoryState(route.moduleId, route.tabId, hubBehind);

  if (PG.currentModule === 'hub') {
    window.history.pushState(state, '', routeUrl(route.moduleId, route.tabId));
  } else {
    window.history.replaceState(state, '', routeUrl(route.moduleId, route.tabId));
  }
  applyRoute(route.moduleId, route.tabId, options);
}

PG.navigate = navigate;

PG.openModule = function openModule(moduleId) {
  const module = PG.getModule(moduleId);
  if (!module) return;
  const firstTab = moduleId === 'words'
    ? 'study'
    : ((module.tabs || []).find(tab => tab.action !== 'add') || {}).id;
  navigate(moduleId, firstTab);
};

PG.goHub = function goHub() {
  navigate('hub', 'hub');
};

PG.handlePopState = function handlePopState() {
  const state = window.history.state;
  if (state && state.pg === 'hub') {
    applyRoute('hub', 'hub', { fromPop: true });
    return;
  }
  if (state && state.pg === 'module' && state.module) {
    applyRoute(state.module, state.tab, { fromPop: true });
    return;
  }
  const target = parseTabParam(new URLSearchParams(window.location.search).get('tab'));
  applyRoute(target.moduleId, target.tabId, { fromPop: true });
};

PG.startRouter = function startRouter() {
  const params = new URLSearchParams(window.location.search);
  const target = parseTabParam(params.get('tab'));
  if (target.moduleId === 'hub') {
    window.history.replaceState(hubHistoryState(), '', routeUrl('hub', 'hub'));
    applyRoute('hub', 'hub', { initial: true });
    return;
  }
  window.history.replaceState(hubHistoryState(), '', routeUrl('hub', 'hub'));
  const route = normalizeRoute(target.moduleId, target.tabId);
  window.history.pushState(moduleHistoryState(route.moduleId, route.tabId, true), '', routeUrl(route.moduleId, route.tabId));
  applyRoute(route.moduleId, route.tabId, {});
  if (target.openAdd) window.setTimeout(() => openWordDialog(), 120);
};

function resolveTabTarget(name, options = {}) {
  if (name === 'hub') return { moduleId: 'hub', tabId: 'hub' };
  if (name === 'words') return { moduleId: 'words', tabId: options.tab || 'study' };
  if (name === 'sport') return { moduleId: 'sport', tabId: options.tab || 'today' };
  if (name === 'exams') return { moduleId: 'exams', tabId: options.tab || 'training' };
  if (name === 'add') return { moduleId: 'words', tabId: 'study', openAdd: true };
  if (name === 'study' || name === 'cards' || name === 'settings') {
    if (name === 'settings' && options.moreTab === 'sport') return { moduleId: 'sport', tabId: 'today' };
    return { moduleId: 'words', tabId: name };
  }
  if (options.moreTab === 'sport') return { moduleId: 'sport', tabId: 'today' };
  const current = PG.getModule(PG.currentModule);
  if (current && Array.isArray(current.tabs) && current.tabs.some(tab => tab.id === name && tab.action !== 'add')) {
    return { moduleId: current.id, tabId: name };
  }
  for (const moduleId of ['sport', 'exams']) {
    const module = PG.getModule(moduleId);
    if (module && Array.isArray(module.tabs) && module.tabs.some(tab => tab.id === name && tab.action !== 'add')) {
      return { moduleId, tabId: name };
    }
  }
  return { moduleId: 'words', tabId: 'study' };
}

/* ===== Вкладки (совместимый вход) ===== */
function showTab(name, options = {}) {
  const target = resolveTabTarget(name, options);
  if (target.moduleId === 'hub') {
    navigate('hub', 'hub');
    return;
  }
  navigate(target.moduleId, target.tabId, { mode: options.mode });
  if (target.openAdd) window.setTimeout(() => openWordDialog(), 120);
}
