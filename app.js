'use strict';

/* ===== Константы ===== */
const DAY = 86400000;
const MINUTE = 60000;
const STORE_KEY = 'cards-v2';
const LEGACY_KEY = 'cards-v1';
const META_KEY = 'cards-meta-v1';
const LEGACY_INTERVALS = [0, 1, 3, 7, 14, 30];
const DEFAULT_META = { lastBackupAt: 0, backupSnoozeUntil: 0, theme: 'auto' };
const RATING_LABELS = { again: 'Снова', hard: 'Трудно', good: 'Хорошо', easy: 'Легко' };

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

/* ===== Состояние ===== */
let cards = [];
let meta = { ...DEFAULT_META };
let queue = [];
let current = null;
let isFlipped = false;
let sessionRated = 0;
let editingId = null;
let pendingImport = null;
let confirmAction = null;
let activeFilter = 'all';
let deferredInstallPrompt = null;

/* ===== Утилиты ===== */
function storageGet(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function storageSet(key, value) {
  try { localStorage.setItem(key, value); return true; } catch { return false; }
}
function parseJSON(value, fallback) {
  try {
    const parsed = JSON.parse(value);
    return parsed === null || parsed === undefined ? fallback : parsed;
  } catch { return fallback; }
}
function asNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}
function clamp(n, min, max) { return Math.min(max, Math.max(min, n)); }
function firstText(...values) {
  for (const value of values) {
    if (value === null || value === undefined) continue;
    const text = String(value).trim();
    if (text) return text;
  }
  return '';
}
function plural(n, one, few, many) {
  const abs = Math.abs(n) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return many;
  if (last === 1) return one;
  if (last >= 2 && last <= 4) return few;
  return many;
}
function wordCount(n) { return `${n} ${plural(n, 'слово', 'слова', 'слов')}`; }
function cardCount(n) { return `${n} ${plural(n, 'карточка', 'карточки', 'карточек')}`; }
function dayCount(n) { return `${n} ${plural(n, 'день', 'дня', 'дней')}`; }
function formatDate(ts) {
  return new Date(ts).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
}
function localDateStamp(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
function endOfToday() {
  const date = new Date();
  date.setHours(23, 59, 59, 999);
  return date.getTime();
}
function isDueToday(card) { return card.nextReviewDate <= endOfToday(); }
function isLearned(card) { return card.repetition >= 3 && card.interval >= 21; }
function uid() {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  } catch { /* ignore */ }
  return `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}
function intervalLabel(days) {
  if (!days || days <= 0) return 'сейчас';
  return dayCount(days);
}

/* ===== Нормализация и миграция данных ===== */
function normalizeCard(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const front = firstText(raw.front, raw.word, raw.term, raw.english);
  const back = firstText(raw.back, raw.translation, raw.meaning, raw.russian, raw.value);
  if (!front || !back) return null;

  const now = Date.now();
  const legacyBox = (raw.box !== undefined && raw.interval === undefined)
    ? Math.floor(clamp(asNumber(raw.box), 0, LEGACY_INTERVALS.length - 1))
    : null;

  let interval = Math.max(0, Math.round(asNumber(raw.interval)));
  let repetition = Math.max(0, Math.round(asNumber(raw.repetition)));
  if (legacyBox !== null) {
    interval = LEGACY_INTERVALS[legacyBox] || 0;
    repetition = legacyBox;
  }

  const easeFactor = clamp(asNumber(raw.easeFactor) || asNumber(raw.ease) || 2.5, 1.3, 2.8);
  const numericId = (typeof raw.id === 'number' && Number.isFinite(raw.id)) ? raw.id : 0;
  const createdAt = asNumber(raw.createdAt) || (numericId > 1e11 ? numericId : 0) || now;
  let lastReviewedAt = asNumber(raw.lastReviewedAt);
  if (!lastReviewedAt && (repetition > 0 || (legacyBox !== null && legacyBox > 0))) {
    lastReviewedAt = asNumber(raw.updatedAt) || createdAt;
  }

  return {
    id: raw.id !== undefined && raw.id !== null && String(raw.id) !== '' ? String(raw.id) : uid(),
    front,
    back,
    transcription: firstText(raw.transcription, raw.transcript, raw.phonetic, raw.ipa),
    example: firstText(raw.example, raw.exampleSentence, raw.sentence),
    interval,
    repetition,
    easeFactor,
    nextReviewDate: asNumber(raw.nextReviewDate) || asNumber(raw.due),
    createdAt,
    updatedAt: asNumber(raw.updatedAt) || createdAt,
    lastReviewedAt
  };
}

function normalizeCards(list) {
  const out = [];
  const indexById = new Map();
  for (const raw of Array.isArray(list) ? list : []) {
    const card = normalizeCard(raw);
    if (!card) continue;
    if (indexById.has(card.id)) {
      const index = indexById.get(card.id);
      const prev = out[index];
      const winner = card.updatedAt >= prev.updatedAt ? card : prev;
      const loser = winner === card ? prev : card;
      if (!winner.transcription) winner.transcription = loser.transcription;
      if (!winner.example) winner.example = loser.example;
      out[index] = winner;
    } else {
      indexById.set(card.id, out.length);
      out.push(card);
    }
  }
  return out;
}

function loadData() {
  const savedMeta = parseJSON(storageGet(META_KEY), null);
  if (savedMeta && typeof savedMeta === 'object' && !Array.isArray(savedMeta)) {
    meta = { ...DEFAULT_META, ...savedMeta };
  }
  if (!['auto', 'light', 'dark'].includes(meta.theme)) meta.theme = 'auto';

  const raw = storageGet(STORE_KEY);
  if (raw !== null) {
    cards = normalizeCards(parseJSON(raw, []));
    return;
  }

  const legacy = parseJSON(storageGet(LEGACY_KEY), []);
  if (Array.isArray(legacy) && legacy.length) {
    cards = normalizeCards(legacy);
    saveCards();
  }
}

function saveCards() {
  const ok = storageSet(STORE_KEY, JSON.stringify(cards));
  if (!ok) toast('Не удалось сохранить данные на устройстве', 'error', 4000);
}
function saveMeta() { storageSet(META_KEY, JSON.stringify(meta)); }

/* ===== Тема ===== */
function resolvedTheme() {
  if (meta.theme === 'light' || meta.theme === 'dark') return meta.theme;
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
function applyTheme() {
  const resolved = resolvedTheme();
  document.documentElement.dataset.theme = resolved;
  const themeColor = $('#themeColorMeta');
  if (themeColor) themeColor.setAttribute('content', resolved === 'dark' ? '#0e1621' : '#eef2f7');
  $$('#themeChoices [data-theme-choice]').forEach(button => {
    const active = button.dataset.themeChoice === meta.theme;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
}

/* ===== Статистика ===== */
function dueTotal() {
  const end = endOfToday();
  return cards.filter(card => card.nextReviewDate <= end).length;
}
function newTotal() { return cards.filter(card => !card.lastReviewedAt).length; }
function learnedTotal() { return cards.filter(isLearned).length; }

function updateStats() {
  const due = dueTotal();
  const fresh = newTotal();
  const learned = learnedTotal();
  const values = {
    studyDue: due,
    studyNew: fresh,
    studyLearned: learned,
    statTotal: cards.length,
    statDue: due,
    statNew: fresh,
    statLearned: learned,
    countAll: cards.length,
    countDue: due,
    countLearned: learned,
    countNew: fresh
  };
  Object.entries(values).forEach(([id, value]) => {
    const el = document.getElementById(id);
    if (el) el.textContent = String(value);
  });
  const headerMeta = $('#headerMeta');
  if (headerMeta) {
    headerMeta.textContent = cards.length
      ? `${due ? `${due} к повторению` : 'Всё повторено'} · ${wordCount(cards.length)}`
      : 'Офлайн-тренажёр';
  }
}

/* ===== Напоминание о резервной копии ===== */
function backupDaysAgo() {
  if (!meta.lastBackupAt) return null;
  return Math.max(0, Math.floor((Date.now() - meta.lastBackupAt) / DAY));
}
function updateBackupBanner() {
  const banner = $('#backupBanner');
  if (!banner) return;
  const days = backupDaysAgo();
  const needsBackup = days === null || days >= 7;
  const snoozed = meta.backupSnoozeUntil > Date.now();
  if (!cards.length || !needsBackup || snoozed) {
    banner.hidden = true;
    return;
  }
  const text = $('#backupBannerText');
  if (text) {
    text.textContent = days === null
      ? 'Копия ещё не создавалась. Сохраните базу в файл, чтобы не потерять прогресс.'
      : `Последняя копия ${days === 0 ? 'сегодня' : `${dayCount(days)} назад`}. Самое время сохранить базу.`;
  }
  banner.hidden = false;
}
function markBackupDone() {
  meta.lastBackupAt = Date.now();
  meta.backupSnoozeUntil = 0;
  saveMeta();
  updateBackupBanner();
  renderSettings();
}
function snoozeBackup() {
  meta.backupSnoozeUntil = Date.now() + DAY;
  saveMeta();
  updateBackupBanner();
}

/* ===== Интервальное повторение (SM-2) ===== */
function applyRating(card, rating) {
  const now = Date.now();
  const quality = { again: 0, hard: 3, good: 4, easy: 5 }[rating];
  let interval = card.interval || 0;
  let repetition = card.repetition || 0;
  let easeFactor = card.easeFactor || 2.5;

  if (quality < 3) {
    repetition = 0;
    interval = 0;
    easeFactor = Math.max(1.3, easeFactor - 0.2);
    card.nextReviewDate = now + 10 * MINUTE;
  } else {
    if (repetition === 0) {
      interval = rating === 'easy' ? 4 : 1;
    } else if (repetition === 1) {
      interval = rating === 'easy' ? 10 : 6;
    } else {
      const factor = rating === 'hard' ? 0.85 : rating === 'easy' ? 1.3 : 1;
      interval = Math.max(1, Math.round(interval * easeFactor * factor));
    }
    repetition += 1;
    easeFactor += 0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02);
    easeFactor = clamp(easeFactor, 1.3, 2.8);
    card.nextReviewDate = now + interval * DAY;
  }

  card.interval = interval;
  card.repetition = repetition;
  card.easeFactor = Math.round(easeFactor * 100) / 100;
  card.lastReviewedAt = now;
  card.updatedAt = now;
  return interval;
}

/* ===== Тренировка ===== */
function startStudy() {
  const end = endOfToday();
  queue = cards
    .filter(card => card.nextReviewDate <= end)
    .sort((a, b) => a.nextReviewDate - b.nextReviewDate || a.createdAt - b.createdAt);
  current = null;
  isFlipped = false;
  sessionRated = 0;
  nextCard();
}

function cardAriaLabel(card, flipped) {
  const parts = [`Слово: ${card.front}`];
  if (card.transcription) parts.push(card.transcription);
  if (flipped) {
    parts.push(`Перевод: ${card.back}`);
    if (card.example) parts.push(`Пример: ${card.example}`);
    parts.push('Оцените, насколько хорошо помните слово');
  } else {
    parts.push('Нажмите, чтобы увидеть перевод');
  }
  return parts.join(' · ');
}

function nextCard() {
  current = queue.shift() || null;
  isFlipped = false;

  const area = $('#studyArea');
  const empty = $('#studyEmpty');
  const card = $('#card');
  const answers = $('#answers');
  const counter = $('#counter');
  if (!area || !empty || !card || !answers) return;

  if (!current) {
    area.hidden = true;
    empty.hidden = false;
    answers.hidden = true;
    counter.textContent = '';
    const title = empty.querySelector('h2');
    const text = empty.querySelector('p');
    if (title) title.textContent = cards.length ? 'На сегодня всё' : 'Пока пусто';
    if (text) {
      text.textContent = cards.length
        ? 'Повторений больше нет. Добавьте новые слова или возвращайтесь позже.'
        : 'Добавьте первое английское слово — и начнём тренировку.';
    }
    return;
  }

  area.hidden = false;
  empty.hidden = true;
  answers.hidden = true;
  card.classList.remove('flipped');
  card.setAttribute('aria-label', cardAriaLabel(current, false));

  $('#frontWord').textContent = current.front;
  const transcription = $('#frontTranscription');
  transcription.textContent = current.transcription;
  transcription.hidden = !current.transcription;

  $('#backWord').textContent = current.back;
  const example = $('#backExample');
  example.textContent = current.example;
  example.hidden = !current.example;

  const frontFace = card.querySelector('.front');
  const backFace = card.querySelector('.back');
  if (frontFace) frontFace.scrollTop = 0;
  if (backFace) backFace.scrollTop = 0;

  counter.textContent = `Осталось: ${queue.length + 1}${sessionRated ? ` · оценено: ${sessionRated}` : ''}`;
}

function flipCard() {
  if (!current || isFlipped) return;
  isFlipped = true;
  $('#card').classList.add('flipped');
  $('#card').setAttribute('aria-label', cardAriaLabel(current, true));
  $('#answers').hidden = false;
}

function rateCard(rating) {
  if (!current || !isFlipped || !RATING_LABELS[rating]) return;
  const card = cards.find(item => String(item.id) === String(current.id));
  if (!card) {
    nextCard();
    return;
  }

  const interval = applyRating(card, rating);
  saveCards();
  sessionRated += 1;

  if (rating === 'again') {
    queue.push(card);
    toast('Снова · повторим ещё раз сегодня', 'warn', 2200);
  } else {
    toast(`${RATING_LABELS[rating]} · следующее повторение через ${intervalLabel(interval)}`, 'success', 2200);
  }

  current = card;
  updateAll();
  nextCard();
}

/* ===== Список слов ===== */
function cardStatus(card) {
  if (!card.lastReviewedAt) return { label: 'Новое', cls: 'new' };
  if (isLearned(card)) return { label: 'Выучено', cls: 'learned' };
  if (isDueToday(card)) return { label: 'На сегодня', cls: 'due' };
  return { label: 'В плане', cls: 'scheduled' };
}
function scheduleText(card) {
  if (!card.lastReviewedAt) return 'Ещё не изучено';
  if (isDueToday(card)) return 'Пора повторить';
  return `Следующее: ${formatDate(card.nextReviewDate)}`;
}
function matchesFilter(card) {
  if (activeFilter === 'due') return isDueToday(card);
  if (activeFilter === 'learned') return isLearned(card);
  if (activeFilter === 'new') return !card.lastReviewedAt;
  return true;
}

function createWordRow(card) {
  const li = document.createElement('li');
  li.className = 'word-row';

  const main = document.createElement('button');
  main.type = 'button';
  main.className = 'word-main';
  main.setAttribute('aria-label', `Редактировать «${card.front}»`);
  main.addEventListener('click', () => openWordDialog(card));

  const textWrap = document.createElement('span');
  textWrap.className = 'word-text';

  const title = document.createElement('span');
  title.className = 'word-title';
  const word = document.createElement('b');
  word.textContent = card.front;
  title.appendChild(word);
  if (card.transcription) {
    const transcription = document.createElement('span');
    transcription.className = 'word-transcription';
    transcription.textContent = card.transcription;
    title.appendChild(transcription);
  }

  const translation = document.createElement('span');
  translation.className = 'word-translation';
  translation.textContent = card.back;

  const meta = document.createElement('span');
  meta.className = 'word-meta';
  const status = cardStatus(card);
  const chip = document.createElement('span');
  chip.className = `chip ${status.cls}`;
  chip.textContent = status.label;
  const schedule = document.createElement('span');
  schedule.className = 'word-schedule';
  schedule.textContent = scheduleText(card);
  meta.append(chip, schedule);

  textWrap.append(title, translation, meta);
  main.appendChild(textWrap);

  const actions = document.createElement('div');
  actions.className = 'word-actions';

  const editBtn = document.createElement('button');
  editBtn.type = 'button';
  editBtn.textContent = '✎';
  editBtn.title = 'Редактировать';
  editBtn.setAttribute('aria-label', `Редактировать «${card.front}»`);
  editBtn.addEventListener('click', () => openWordDialog(card));

  const deleteBtn = document.createElement('button');
  deleteBtn.type = 'button';
  deleteBtn.className = 'danger';
  deleteBtn.textContent = '✕';
  deleteBtn.title = 'Удалить';
  deleteBtn.setAttribute('aria-label', `Удалить «${card.front}»`);
  deleteBtn.addEventListener('click', () => askDelete(card));

  actions.append(editBtn, deleteBtn);
  li.append(main, actions);
  return li;
}

function renderList() {
  const ul = $('#words');
  const empty = $('#listEmpty');
  const summary = $('#listSummary');
  if (!ul) return;

  const query = ($('#search')?.value || '').trim().toLowerCase();
  const dueBoundary = endOfToday();
  const list = cards.filter(card => {
    if (!matchesFilter(card)) return false;
    if (!query) return true;
    const haystack = `${card.front} ${card.back} ${card.transcription} ${card.example}`.toLowerCase();
    return haystack.includes(query);
  });

  list.sort((a, b) => {
    const aDue = a.nextReviewDate <= dueBoundary ? 0 : 1;
    const bDue = b.nextReviewDate <= dueBoundary ? 0 : 1;
    if (aDue !== bDue) return aDue - bDue;
    return a.nextReviewDate - b.nextReviewDate || a.front.localeCompare(b.front, 'ru');
  });

  ul.innerHTML = '';
  for (const card of list) ul.appendChild(createWordRow(card));

  if (summary) {
    summary.textContent = cards.length
      ? `${wordCount(cards.length)} · ${dueTotal()} на сегодня`
      : 'Добавьте первое слово';
  }

  if (empty) {
    if (list.length) {
      empty.hidden = true;
    } else {
      empty.hidden = false;
      const text = $('#listEmptyText');
      if (text) text.textContent = cards.length
        ? 'Ничего не найдено. Попробуйте изменить запрос или фильтр.'
        : 'Пока нет карточек. Добавьте первое слово.';
    }
  }

  $$('.chip-btn').forEach(button => button.classList.toggle('active', button.dataset.filter === activeFilter));
}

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
}

function updateAll() {
  updateStats();
  if (!$('#view-cards').hidden) renderList();
  renderSettings();
  updateBackupBanner();
  applyTheme();
}

/* ===== Вкладки ===== */
function showTab(name) {
  const known = ['study', 'cards', 'settings'];
  if (!known.includes(name)) name = 'study';

  $$('.tabbar [data-tab]').forEach(button => {
    const active = button.dataset.tab === name;
    button.classList.toggle('active', active);
    if (active) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });

  $$('main > section').forEach(section => {
    section.hidden = section.id !== `view-${name}`;
  });

  if (name === 'study') startStudy();
  if (name === 'cards') renderList();
  if (name === 'settings') renderSettings();
  window.scrollTo({ top: 0, behavior: 'auto' });
}

/* ===== Тосты ===== */
function toast(message, type = 'info', duration = 2800) {
  const host = $('#toastHost');
  if (!host) return;
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  host.appendChild(el);
  while (host.children.length > 3) host.firstElementChild.remove();
  requestAnimationFrame(() => el.classList.add('show'));
  window.setTimeout(() => {
    el.classList.remove('show');
    window.setTimeout(() => el.remove(), 250);
  }, duration);
}

/* ===== Создание и редактирование ===== */
function refreshCurrentCardText() {
  if (!current) return;
  $('#frontWord').textContent = current.front;
  const transcription = $('#frontTranscription');
  transcription.textContent = current.transcription;
  transcription.hidden = !current.transcription;
  $('#backWord').textContent = current.back;
  const example = $('#backExample');
  example.textContent = current.example;
  example.hidden = !current.example;
  $('#card').setAttribute('aria-label', cardAriaLabel(current, isFlipped));
}

function openWordDialog(card = null) {
  const dialog = $('#wordDialog');
  if (!dialog) return;
  editingId = card ? String(card.id) : null;
  $('#wordDialogTitle').textContent = card ? 'Редактировать карточку' : 'Новая карточка';
  $('#fFront').value = card ? card.front : '';
  $('#fBack').value = card ? card.back : '';
  $('#fTranscription').value = card ? card.transcription : '';
  $('#fExample').value = card ? card.example : '';
  $('#wordFormError').textContent = '';
  if (dialog.open) dialog.close();
  dialog.showModal();
  window.setTimeout(() => $('#fFront')?.focus(), 60);
}

function saveWordFromForm() {
  const front = $('#fFront').value.trim().replace(/\s+/g, ' ');
  const back = $('#fBack').value.trim().replace(/\s+/g, ' ');
  const transcription = $('#fTranscription').value.trim();
  const example = $('#fExample').value.trim();
  const error = $('#wordFormError');

  if (!front || !back) {
    error.textContent = 'Заполните слово и перевод';
    return;
  }

  const now = Date.now();
  if (editingId) {
    const card = cards.find(item => String(item.id) === editingId);
    if (!card) {
      $('#wordDialog').close();
      return;
    }
    card.front = front;
    card.back = back;
    card.transcription = transcription;
    card.example = example;
    card.updatedAt = now;
    saveCards();
    if (current && String(current.id) === editingId) refreshCurrentCardText();
    toast('Карточка обновлена', 'success');
  } else {
    const card = {
      id: uid(),
      front,
      back,
      transcription,
      example,
      interval: 0,
      repetition: 0,
      easeFactor: 2.5,
      nextReviewDate: 0,
      createdAt: now,
      updatedAt: now,
      lastReviewedAt: 0
    };
    cards.push(card);
    saveCards();
    toast(`Добавлено: ${front}`, 'success');
    if (!$('#view-study').hidden) {
      if (!current) startStudy();
      else queue.push(card);
    }
  }

  $('#wordDialog').close();
  updateAll();
}

/* ===== Подтверждение ===== */
function openConfirm(title, message, confirmLabel, action, danger = false) {
  const dialog = $('#confirmDialog');
  if (!dialog) return;
  $('#confirmTitle').textContent = title;
  $('#confirmMessage').textContent = message;
  const ok = $('#confirmOk');
  ok.textContent = confirmLabel || 'Подтвердить';
  ok.classList.toggle('danger', !!danger);
  ok.classList.toggle('primary', !danger);
  confirmAction = action;
  if (dialog.open) dialog.close();
  dialog.showModal();
}
function closeConfirm(runAction) {
  const dialog = $('#confirmDialog');
  const action = confirmAction;
  confirmAction = null;
  if (dialog && dialog.open) dialog.close();
  if (runAction && action) action();
}

function askDelete(card) {
  openConfirm(
    'Удалить карточку?',
    `«${card.front}» и весь прогресс повторений будут удалены. Это действие нельзя отменить.`,
    'Удалить',
    () => {
      cards = cards.filter(item => String(item.id) !== String(card.id));
      queue = queue.filter(item => String(item.id) !== String(card.id));
      saveCards();
      if (current && String(current.id) === String(card.id)) {
        current = null;
        nextCard();
      }
      updateAll();
      toast('Карточка удалена', 'success');
    },
    true
  );
}

/* ===== Экспорт ===== */
function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}

async function exportBackup() {
  if (!cards.length) {
    toast('Пока нечего сохранять — добавьте хотя бы одно слово', 'info');
    return;
  }

  const filename = `vocab-backup-${localDateStamp()}.json`;
  const payload = {
    app: 'cards',
    schema: 2,
    version: 2,
    exportedAt: new Date().toISOString(),
    count: cards.length,
    cards
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });

  let file = null;
  try {
    file = new File([blob], filename, { type: 'application/json' });
  } catch {
    file = null;
  }

  let canShareFiles = false;
  try {
    canShareFiles = !!(file && navigator.share && navigator.canShare && navigator.canShare({ files: [file] }));
  } catch {
    canShareFiles = false;
  }

  if (canShareFiles) {
    try {
      await navigator.share({
        files: [file],
        title: 'Резервная копия словаря',
        text: `Карточки английских слов: ${wordCount(cards.length)}`
      });
      markBackupDone();
      toast('Резервная копия сохранена', 'success');
      return;
    } catch (error) {
      if (error && error.name === 'AbortError') return;
      // Если системное меню недоступно — скачиваем файл обычным способом.
    }
  }

  downloadBlob(blob, filename);
  markBackupDone();
  toast(`Файл ${filename} сохранён`, 'success', 4000);
}

/* ===== Импорт ===== */
function readFileText(file) {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('read-error'));
    reader.readAsText(file);
  });
}

function wordKey(card) {
  return `${card.front.trim().toLowerCase()}\u0000${card.back.trim().toLowerCase()}`;
}

function mergeCardLists(base, incoming) {
  const result = base.map(card => ({ ...card }));
  const byId = new Map(result.map(card => [String(card.id), card]));
  const byWord = new Map(result.map(card => [wordKey(card), card]));
  let added = 0;
  let updated = 0;

  for (const item of incoming) {
    const target = byId.get(String(item.id)) || byWord.get(wordKey(item));
    if (!target) {
      const copy = { ...item };
      result.push(copy);
      byId.set(String(copy.id), copy);
      byWord.set(wordKey(copy), copy);
      added += 1;
      continue;
    }

    const winner = item.updatedAt >= target.updatedAt ? item : target;
    const loser = winner === item ? target : item;
    const merged = {
      ...target,
      ...winner,
      id: target.id,
      transcription: winner.transcription || loser.transcription,
      example: winner.example || loser.example
    };
    Object.assign(target, merged);
    byId.set(String(target.id), target);
    byWord.set(wordKey(target), target);
    updated += 1;
  }

  return { cards: result, added, updated };
}

async function handleImportFile(file) {
  if (!file) return;
  if (file.size > 10 * 1024 * 1024) {
    toast('Файл слишком большой (максимум 10 МБ)', 'error', 4000);
    return;
  }

  try {
    const text = await readFileText(file);
    const parsed = JSON.parse(text);
    const rawCards = Array.isArray(parsed)
      ? parsed
      : (parsed && Array.isArray(parsed.cards) ? parsed.cards : null);
    if (!rawCards) throw new Error('bad-format');

    const imported = normalizeCards(rawCards);
    if (!imported.length) throw new Error('empty');

    pendingImport = { cards: imported, total: rawCards.length, fileName: file.name };
    $('#importSummary').textContent = `Файл «${file.name}»: распознано ${cardCount(imported.length)} из ${rawCards.length}.`;
    $('#importWarning').textContent = cards.length
      ? `В текущей базе ${cardCount(cards.length)}. При объединении совпадения обновятся по более свежему прогрессу.`
      : 'Текущая база пуста.';
    const dialog = $('#importDialog');
    if (dialog.open) dialog.close();
    dialog.showModal();
  } catch (error) {
    toast('Не удалось прочитать файл. Нужен JSON, созданный этим приложением.', 'error', 5000);
  }
}

function mergeImport() {
  if (!pendingImport) return;
  const data = pendingImport;
  pendingImport = null;
  $('#importDialog').close();

  const result = mergeCardLists(cards, data.cards);
  cards = result.cards;
  saveCards();
  afterBulkChange();
  toast(`Импорт: добавлено ${result.added}, обновлено ${result.updated}`, 'success', 4000);
}

function replaceImport() {
  if (!pendingImport) return;
  const data = pendingImport;
  $('#importDialog').close();
  openConfirm(
    'Перезаписать базу?',
    `Текущие карточки (${cardCount(cards.length)}) будут заменены данными из файла (${cardCount(data.cards.length)}). Рекомендуем сначала сохранить копию.`,
    'Перезаписать',
    () => {
      cards = data.cards.map(card => ({ ...card }));
      pendingImport = null;
      saveCards();
      afterBulkChange();
      toast(`База заменена: ${cardCount(cards.length)}`, 'success', 3500);
    },
    true
  );
}

function afterBulkChange() {
  current = null;
  queue = [];
  sessionRated = 0;
  updateAll();
  if (!$('#view-study').hidden) startStudy();
}

/* ===== Обработчики событий ===== */
function bindEvents() {
  $$('.tabbar [data-tab]').forEach(button => {
    button.addEventListener('click', () => showTab(button.dataset.tab));
  });

  document.addEventListener('click', event => {
    const addButton = event.target.closest('[data-action="add"]');
    if (addButton) {
      event.preventDefault();
      openWordDialog();
    }
  });

  $$('[data-close-dialog]').forEach(button => {
    button.addEventListener('click', () => {
      const dialog = button.closest('dialog');
      if (dialog) dialog.close();
    });
  });

  $('#wordForm')?.addEventListener('submit', event => {
    event.preventDefault();
    saveWordFromForm();
  });

  $('#confirmCancel')?.addEventListener('click', () => closeConfirm(false));
  $('#confirmOk')?.addEventListener('click', () => closeConfirm(true));
  $('#confirmDialog')?.addEventListener('cancel', () => { confirmAction = null; });

  $('#search')?.addEventListener('input', renderList);
  $$('.chip-btn').forEach(button => {
    button.addEventListener('click', () => {
      activeFilter = button.dataset.filter || 'all';
      renderList();
    });
  });

  $$('#answers [data-rating]').forEach(button => {
    button.addEventListener('click', () => rateCard(button.dataset.rating));
  });

  $('#card')?.addEventListener('click', flipCard);

  document.addEventListener('keydown', event => {
    if (event.defaultPrevented) return;
    if (event.target instanceof Element && event.target.closest('input, textarea, select, button, a, [contenteditable="true"]')) return;
    if ($('#view-study').hidden || $$('dialog[open]').length) return;

    if (event.code === 'Space' || event.key === 'Enter') {
      event.preventDefault();
      if (!isFlipped) flipCard();
      return;
    }

    if (isFlipped && ['1', '2', '3', '4'].includes(event.key)) {
      event.preventDefault();
      rateCard(['again', 'hard', 'good', 'easy'][Number(event.key) - 1]);
    }
  });

  $$('#themeChoices [data-theme-choice]').forEach(button => {
    button.addEventListener('click', () => {
      meta.theme = button.dataset.themeChoice;
      saveMeta();
      applyTheme();
      renderSettings();
    });
  });

  $('#backupNowBtn')?.addEventListener('click', exportBackup);
  $('#backupLaterBtn')?.addEventListener('click', snoozeBackup);
  $('#exportBtn')?.addEventListener('click', exportBackup);

  $('#importInput')?.addEventListener('change', async event => {
    const input = event.target;
    const file = input.files && input.files[0];
    input.value = '';
    if (file) await handleImportFile(file);
  });
  $('#importBtn')?.addEventListener('click', () => $('#importInput')?.click());
  $('#importMerge')?.addEventListener('click', mergeImport);
  $('#importReplace')?.addEventListener('click', replaceImport);
  $('#importClose')?.addEventListener('click', () => {
    pendingImport = null;
    $('#importDialog').close();
  });

  ['wordDialog', 'confirmDialog', 'importDialog'].forEach(id => {
    const dialog = document.getElementById(id);
    if (!dialog) return;
    dialog.addEventListener('click', event => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const inside = event.clientX >= rect.left && event.clientX <= rect.right
        && event.clientY >= rect.top && event.clientY <= rect.bottom;
      if (inside) return;
      if (id === 'confirmDialog') closeConfirm(false);
      else dialog.close();
    });
  });

  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    deferredInstallPrompt = event;
    renderSettings();
  });
  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    toast('Приложение установлено на устройство', 'success');
    renderSettings();
  });
  $('#installBtn')?.addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    try { await deferredInstallPrompt.userChoice; } catch { /* ignore */ }
    deferredInstallPrompt = null;
    renderSettings();
  });

  if (window.matchMedia) {
    const themeMedia = window.matchMedia('(prefers-color-scheme: dark)');
    const onThemeChange = () => { if (meta.theme === 'auto') applyTheme(); };
    if (typeof themeMedia.addEventListener === 'function') themeMedia.addEventListener('change', onThemeChange);
    else if (typeof themeMedia.addListener === 'function') themeMedia.addListener(onThemeChange);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    updateStats();
    renderSettings();
    updateBackupBanner();
    if (!$('#view-study').hidden && !current && $$('dialog[open]').length === 0) startStudy();
  });
}

/* ===== PWA ===== */
function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').then(registration => {
      registration.update().catch(() => {});
      registration.addEventListener('updatefound', () => {
        const worker = registration.installing;
        if (!worker) return;
        worker.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) {
            toast('Доступно обновление. Закройте и откройте приложение заново.', 'info', 6000);
          }
        });
      });
    }).catch(error => {
      console.warn('Не удалось зарегистрировать service worker:', error);
    });
  });
}

/* ===== Запуск ===== */
function init() {
  loadData();
  bindEvents();
  applyTheme();
  updateStats();
  renderSettings();
  updateBackupBanner();
  registerServiceWorker();

  const params = new URLSearchParams(window.location.search);
  const tab = params.get('tab');
  if (tab === 'add') {
    showTab('study');
    window.setTimeout(() => openWordDialog(), 120);
  } else if (tab === 'cards' || tab === 'settings') {
    showTab(tab);
  } else {
    showTab('study');
  }
}

init();
