'use strict';

/* Poglyad · Модуль «Экзамены»: колоды, обучение, экзамен, статистика */

/* ===== Константы и состояние ===== */
const EXAM_TYPES = { ticket: 'Билет', test: 'Тест', practice: 'Практика' };
const EXAM_TYPE_ORDER = ['ticket', 'test', 'practice'];
const EXAM_DEMO_FILES = ['./exams/ielts-mini.json', './exams/session-tickets.json'];
const EXAM_STORES = ['decks', 'progress', 'attempts'];

let examDb = null;
let examDbPromise = null;
let examDecks = [];
let examProgress = new Map();
let examAttempts = [];
let examSettings = { activeDeckId: null, seeded: false };
let examLoaded = false;
let examLoadingPromise = null;
let examStorageWarned = false;
let examUi = {
  learning: null,
  examActiveId: null,
  resultAttemptId: null,
  tickTimer: null
};

/* ===== Утилиты ===== */
function examClone(value) {
  return JSON.parse(JSON.stringify(value));
}
function examEscape(value) {
  return String(value === undefined || value === null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
function normalizeExamText(value, maxLength) {
  if (value === null || value === undefined) return '';
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  return String(value).replace(/\r\n/g, '\n').trim().slice(0, maxLength || 2000);
}
function normalizeExamDeckId(value) {
  if (value === null || value === undefined) return '';
  return String(value).trim().toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9._-]/g, '')
    .replace(/^[-._]+|[-._]+$/g, '')
    .slice(0, 80);
}
function normalizeExamCardId(value) {
  if (value === null || value === undefined) return '';
  return String(value).trim().replace(/\s+/g, '-').slice(0, 80);
}
function examTaskCount(n) {
  return `${n} ${plural(n, 'задание', 'задания', 'заданий')}`;
}
function examFormatClock(ms) {
  const totalSec = Math.max(0, Math.ceil(Math.max(0, asNumber(ms)) / 1000));
  const minutes = Math.floor(totalSec / 60);
  const seconds = totalSec % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}
function examFormatDateTime(ts) {
  if (!ts) return '—';
  return new Date(ts).toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });
}
function examTypeChip(type) {
  const label = EXAM_TYPES[type] || type;
  return `<span class="exam-chip ${examEscape(type)}">${examEscape(label)}</span>`;
}

/* ===== Нормализация данных ===== */
function normalizeExamSettings(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const count = Math.round(asNumber(src.examCount));
  const minutes = Math.round(asNumber(src.examMinutes));
  const seconds = Math.round(asNumber(src.practiceSeconds));
  return {
    examCount: clamp(count > 0 ? count : 20, 1, 200),
    examMinutes: clamp(minutes > 0 ? minutes : 20, 1, 300),
    practiceSeconds: clamp(seconds > 0 ? seconds : 45, 5, 600)
  };
}

function parseExamCard(raw, index, settings) {
  const errors = [];
  const label = `Карточка ${index + 1}`;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { card: null, errors: [`${label}: должна быть объектом`] };
  }
  const type = typeof raw.type === 'string' ? raw.type.trim().toLowerCase() : '';
  if (!EXAM_TYPES[type]) {
    errors.push(`${label}: неизвестный тип «${firstText(raw.type, '—')}» (нужно ticket, test или practice)`);
  }
  const question = normalizeExamText(raw.question, 2000);
  if (!question) errors.push(`${label}: пустой вопрос`);
  const topic = normalizeExamText(raw.topic, 80);
  const hint = normalizeExamText(raw.hint, 500);
  const explanation = normalizeExamText(raw.explanation, 1000);
  const source = normalizeExamText(raw.source, 200);
  const tags = [];
  const seenTags = new Set();
  for (const tagRaw of Array.isArray(raw.tags) ? raw.tags : []) {
    const tag = normalizeExamText(tagRaw, 40);
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seenTags.has(key) || tags.length >= 10) continue;
    seenTags.add(key);
    tags.push(tag);
  }
  let options = [];
  let correct = 0;
  let answer = normalizeExamText(raw.answer, 2000);
  if (type === 'test') {
    options = (Array.isArray(raw.options) ? raw.options : [])
      .map(option => normalizeExamText(option, 300))
      .filter(Boolean)
      .slice(0, 8);
    if (options.length < 2) {
      errors.push(`${label}: для теста нужно минимум 2 варианта ответа (options)`);
    }
    const correctNumber = Number(raw.correct);
    if (!Number.isInteger(correctNumber) || correctNumber < 1 || correctNumber > options.length) {
      errors.push(`${label}: correct должен быть номером верного варианта (от 1 до ${options.length || 'N'})`);
    } else {
      correct = correctNumber;
    }
    if (!answer && correct) answer = options[correct - 1];
    if (!answer) errors.push(`${label}: пустой ответ (answer)`);
  } else if (!answer) {
    errors.push(`${label}: пустой ответ (answer)`);
  }
  let timeSec = 0;
  if (raw.timeSec !== undefined && raw.timeSec !== null && raw.timeSec !== '') {
    const parsed = Math.round(asNumber(raw.timeSec));
    if (parsed > 0) timeSec = clamp(parsed, 5, 3600);
  } else if (type === 'practice') {
    timeSec = settings.practiceSeconds;
  }
  const id = normalizeExamCardId(raw.id) || `card-${index + 1}`;
  if (errors.length) return { card: null, errors };
  return {
    card: { id, type, topic, question, answer, options, correct, timeSec, hint, explanation, source, tags },
    errors: []
  };
}

function parseExamDeck(raw, options = {}) {
  const strict = options.strict === true;
  const errors = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, deck: null, errors: ['Файл не похож на JSON-колоду: ожидается объект.'] };
  }
  if (raw.format !== EXAMS_DECK_FORMAT) {
    errors.push(`Неверный формат: нужно "format": "${EXAMS_DECK_FORMAT}".`);
  }
  if (Number(raw.version) !== EXAMS_DECK_VERSION) {
    errors.push(`Неподдерживаемая версия колоды: нужна "version": ${EXAMS_DECK_VERSION}.`);
  }
  const id = normalizeExamDeckId(raw.id);
  if (!id) errors.push('Не указан id колоды (латиница, цифры, дефис).');
  const title = normalizeExamText(raw.title, 120);
  if (!title) errors.push('Не указано название колоды (title).');
  const description = normalizeExamText(raw.description, 500);
  const settings = normalizeExamSettings(raw.settings);
  const rawCards = Array.isArray(raw.cards) ? raw.cards : [];
  if (!rawCards.length) errors.push('В колоде нет карточек (cards).');
  const cards = [];
  const usedCardIds = new Set();
  let cardIndex = 0;
  for (const rawCard of rawCards) {
    const parsed = parseExamCard(rawCard, cardIndex, settings);
    cardIndex += 1;
    if (!parsed.card) {
      if (strict) errors.push(...parsed.errors);
      continue;
    }
    let card = parsed.card;
    if (usedCardIds.has(card.id)) {
      const base = card.id;
      let n = 2;
      while (usedCardIds.has(`${base}-${n}`)) n += 1;
      card = { ...card, id: `${base}-${n}` };
    }
    usedCardIds.add(card.id);
    cards.push(card);
  }
  if (!cards.length && rawCards.length && !errors.length) {
    errors.push('В колоде нет корректных карточек.');
  }
  if (errors.length) return { ok: false, deck: null, errors };
  settings.examCount = clamp(settings.examCount, 1, Math.min(200, cards.length));
  const deck = {
    format: EXAMS_DECK_FORMAT,
    version: EXAMS_DECK_VERSION,
    id,
    title,
    description,
    settings,
    cards
  };
  return { ok: true, deck, errors: [] };
}

function normalizeExamProgressEntry(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rating = RATING_LABELS[raw.rating] ? raw.rating : '';
  return {
    rating,
    seen: clamp(Math.round(asNumber(raw.seen)), 0, 1000000),
    correct: clamp(Math.round(asNumber(raw.correct)), 0, 1000000),
    wrong: clamp(Math.round(asNumber(raw.wrong)), 0, 1000000),
    lastSeenAt: Math.max(0, Math.round(asNumber(raw.lastSeenAt))),
    updatedAt: Math.max(0, Math.round(asNumber(raw.updatedAt)))
  };
}

function normalizeExamProgressRecord(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const deckId = normalizeExamDeckId(raw.deckId);
  if (!deckId) return null;
  const cards = {};
  const sourceCards = raw.cards && typeof raw.cards === 'object' && !Array.isArray(raw.cards) ? raw.cards : {};
  for (const [cardIdRaw, entryRaw] of Object.entries(sourceCards)) {
    const cardId = normalizeExamCardId(cardIdRaw);
    if (!cardId) continue;
    const entry = normalizeExamProgressEntry(entryRaw);
    if (entry) cards[cardId] = entry;
  }
  return {
    deckId,
    cards,
    updatedAt: Math.max(0, Math.round(asNumber(raw.updatedAt)))
  };
}

function normalizeExamAttemptItem(raw, index) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const type = EXAM_TYPES[raw.type] ? raw.type : '';
  const question = normalizeExamText(raw.question, 2000);
  if (!type || !question) return null;
  let options = [];
  let correct = 0;
  let answer = normalizeExamText(raw.answer, 2000);
  if (type === 'test') {
    options = (Array.isArray(raw.options) ? raw.options : [])
      .map(option => normalizeExamText(option, 300))
      .filter(Boolean)
      .slice(0, 8);
    if (!options.length) return null;
    const correctNumber = Number(raw.correct);
    if (Number.isInteger(correctNumber) && correctNumber >= 1 && correctNumber <= options.length) {
      correct = correctNumber;
    }
    if (!answer && correct) answer = options[correct - 1];
  }
  const userNumber = Number(raw.userAnswer);
  const userAnswer = type === 'test' && Number.isInteger(userNumber) && userNumber >= 1 && userNumber <= options.length
    ? userNumber
    : 0;
  let autoCorrect = null;
  if (type === 'test') {
    if (raw.autoCorrect === true || raw.autoCorrect === false) autoCorrect = raw.autoCorrect;
    else if (raw.autoCorrect === null && raw.userAnswer !== undefined && raw.revealed !== true) autoCorrect = null;
    else if (userAnswer && correct) autoCorrect = userAnswer === correct;
  }
  let selfCounted = null;
  if (type !== 'test' && (raw.selfCounted === true || raw.selfCounted === false)) {
    selfCounted = raw.selfCounted;
  }
  const revealed = raw.revealed === true
    || (type === 'test' ? autoCorrect !== null : selfCounted !== null);
  let timeSec = 0;
  if (raw.timeSec !== undefined && raw.timeSec !== null && raw.timeSec !== '') {
    const parsed = Math.round(asNumber(raw.timeSec));
    if (parsed > 0) timeSec = clamp(parsed, 5, 3600);
  }
  return {
    cardId: normalizeExamCardId(raw.cardId) || `card-${index + 1}`,
    type,
    topic: normalizeExamText(raw.topic, 80),
    question,
    answer,
    options,
    correct,
    timeSec,
    hint: normalizeExamText(raw.hint, 500),
    explanation: normalizeExamText(raw.explanation, 1000),
    source: normalizeExamText(raw.source, 200),
    userAnswer,
    autoCorrect,
    selfCounted,
    revealed,
    answeredAt: Math.max(0, Math.round(asNumber(raw.answeredAt)))
  };
}

function normalizeExamAttempt(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const id = String(raw.id === undefined || raw.id === null ? '' : raw.id).trim().slice(0, 100);
  const deckId = normalizeExamDeckId(raw.deckId);
  if (!id || !deckId) return null;
  const items = [];
  let itemIndex = 0;
  for (const rawItem of Array.isArray(raw.items) ? raw.items : []) {
    const item = normalizeExamAttemptItem(rawItem, itemIndex);
    itemIndex += 1;
    if (item) items.push(item);
  }
  if (!items.length) return null;
  const limitMinutes = clamp(Math.round(asNumber(raw.limitMinutes)) || 20, 1, 300);
  const status = raw.status === 'finished' ? 'finished' : 'in_progress';
  const finishedAtRaw = Math.max(0, Math.round(asNumber(raw.finishedAt)));
  const startedAt = Math.max(0, Math.round(asNumber(raw.startedAt)))
    || finishedAtRaw
    || Date.now();
  const endAt = Math.max(0, Math.round(asNumber(raw.endAt))) || startedAt + limitMinutes * MINUTE;
  const finishedAt = status === 'finished' ? (finishedAtRaw || startedAt) : 0;
  const currentIndex = clamp(Math.round(asNumber(raw.currentIndex)), 0, items.length - 1);
  return {
    id,
    deckId,
    deckTitle: normalizeExamText(raw.deckTitle, 120) || 'Колода',
    mode: 'exam',
    status,
    startedAt,
    endAt,
    finishedAt,
    limitMinutes,
    expired: raw.expired === true,
    currentIndex,
    items,
    progressApplied: raw.progressApplied === true || (status === 'finished' && raw.progressApplied === undefined),
    updatedAt: Math.max(0, Math.round(asNumber(raw.updatedAt))) || finishedAt || startedAt
  };
}

function normalizeExamsBackup(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const decks = [];
  const deckIds = new Set();
  for (const item of Array.isArray(src.decks) ? src.decks : []) {
    const parsed = parseExamDeck(item, { strict: false });
    if (!parsed.ok || deckIds.has(parsed.deck.id)) continue;
    deckIds.add(parsed.deck.id);
    decks.push(parsed.deck);
  }
  const progress = [];
  const progressSeen = new Set();
  for (const item of Array.isArray(src.progress) ? src.progress : []) {
    const record = normalizeExamProgressRecord(item);
    if (!record || !deckIds.has(record.deckId) || progressSeen.has(record.deckId)) continue;
    progressSeen.add(record.deckId);
    progress.push(record);
  }
  const attempts = [];
  const attemptSeen = new Set();
  for (const item of Array.isArray(src.attempts) ? src.attempts : []) {
    const attempt = normalizeExamAttempt(item);
    if (!attempt || !deckIds.has(attempt.deckId) || attemptSeen.has(attempt.id)) continue;
    attemptSeen.add(attempt.id);
    attempts.push(attempt);
  }
  attempts.sort((a, b) => a.startedAt - b.startedAt);
  let activeDeckId = normalizeExamDeckId(src.activeDeckId);
  if (activeDeckId && !deckIds.has(activeDeckId)) activeDeckId = '';
  if (!activeDeckId && decks.length) activeDeckId = decks[0].id;
  return {
    version: 1,
    activeDeckId: activeDeckId || null,
    decks,
    progress,
    attempts
  };
}

/* ===== Шаблон колоды ===== */
function buildExamDeckTemplate() {
  return {
    format: EXAMS_DECK_FORMAT,
    version: EXAMS_DECK_VERSION,
    id: 'my-exam-deck',
    title: 'Моя колода для экзамена',
    description: 'Замените примеры своими вопросами. Одна колода — один JSON-файл.',
    settings: { examCount: 3, examMinutes: 10, practiceSeconds: 60 },
    cards: [
      {
        id: 'ticket-1',
        type: 'ticket',
        topic: 'Тема билета',
        question: 'Вопрос билета: например, «Что такое ...?»',
        answer: 'Эталонный ответ, с которым вы будете сравнивать свой ответ.',
        options: [],
        correct: 0,
        timeSec: 0,
        hint: 'Необязательная подсказка',
        explanation: 'Необязательное пояснение, которое появится после ответа.',
        source: 'Источник или раздел',
        tags: ['билет']
      },
      {
        id: 'test-1',
        type: 'test',
        topic: 'Тема теста',
        question: 'Вопрос теста: выберите один правильный вариант.',
        answer: 'Правильный вариант',
        options: ['Правильный вариант', 'Неверный вариант 1', 'Неверный вариант 2', 'Неверный вариант 3'],
        correct: 1,
        timeSec: 0,
        hint: '',
        explanation: 'Почему этот вариант правильный.',
        source: '',
        tags: ['тест']
      },
      {
        id: 'practice-1',
        type: 'practice',
        topic: 'Практика',
        question: 'Практическое задание: например, решите задачу или напишите короткий ответ.',
        answer: 'Образец решения или эталонный ответ для самопроверки.',
        options: [],
        correct: 0,
        timeSec: 90,
        hint: 'Подсказка к задаче',
        explanation: 'Разбор решения.',
        source: '',
        tags: ['практика']
      }
    ]
  };
}

/* ===== IndexedDB и localStorage ===== */
function openExamsDb() {
  if (examDb) return Promise.resolve(examDb);
  if (examDbPromise) return examDbPromise;
  examDbPromise = new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new Error('IndexedDB недоступен'));
      return;
    }
    let request;
    try {
      request = indexedDB.open(EXAMS_DB, EXAMS_DB_VERSION);
    } catch (error) {
      reject(error);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('decks')) db.createObjectStore('decks', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('progress')) db.createObjectStore('progress', { keyPath: 'deckId' });
      if (!db.objectStoreNames.contains('attempts')) db.createObjectStore('attempts', { keyPath: 'id' });
    };
    request.onsuccess = () => {
      examDb = request.result;
      resolve(examDb);
    };
    request.onerror = () => reject(request.error || new Error('Не удалось открыть базу экзаменов'));
    request.onblocked = () => reject(new Error('База экзаменов заблокирована'));
  }).catch(error => {
    examDbPromise = null;
    throw error;
  });
  return examDbPromise;
}

function examStorageError(error) {
  console.warn('Не удалось сохранить данные экзаменов:', error);
  if (examStorageWarned) return;
  examStorageWarned = true;
  toast('Не удалось сохранить данные экзаменов на устройстве', 'error', 4000);
}

async function examIdbGetAll(storeName) {
  const db = await openExamsDb();
  const tx = db.transaction(storeName, 'readonly');
  const done = idbTransactionDone(tx);
  const rows = await idbRequest(tx.objectStore(storeName).getAll());
  await done;
  return Array.isArray(rows) ? rows : [];
}

async function examIdbPut(storeName, value) {
  try {
    const db = await openExamsDb();
    const tx = db.transaction(storeName, 'readwrite');
    const done = idbTransactionDone(tx);
    tx.objectStore(storeName).put(value);
    await done;
    return true;
  } catch (error) {
    examStorageError(error);
    return false;
  }
}

async function examIdbDelete(storeName, key) {
  try {
    const db = await openExamsDb();
    const tx = db.transaction(storeName, 'readwrite');
    const done = idbTransactionDone(tx);
    tx.objectStore(storeName).delete(key);
    await done;
    return true;
  } catch (error) {
    examStorageError(error);
    return false;
  }
}

async function examIdbReplaceAll(records) {
  try {
    const db = await openExamsDb();
    const tx = db.transaction(EXAM_STORES, 'readwrite');
    const done = idbTransactionDone(tx);
    for (const storeName of EXAM_STORES) tx.objectStore(storeName).clear();
    for (const deck of records.decks || []) tx.objectStore('decks').put(deck);
    for (const progress of records.progress || []) tx.objectStore('progress').put(progress);
    for (const attempt of records.attempts || []) tx.objectStore('attempts').put(attempt);
    await done;
    return true;
  } catch (error) {
    examStorageError(error);
    return false;
  }
}

function persistExamDeck(deck) { return examIdbPut('decks', deck); }
function persistExamProgress(progress) { return examIdbPut('progress', progress); }
function persistExamAttempt(attempt) { return examIdbPut('attempts', attempt); }
function deleteExamAttemptRecord(id) { return examIdbDelete('attempts', id); }

function loadExamSettings() {
  const raw = parseJSON(storageGet(EXAMS_KEY), null);
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    examSettings = {
      activeDeckId: normalizeExamDeckId(raw.activeDeckId) || null,
      seeded: raw.seeded === true
    };
  } else {
    examSettings = { activeDeckId: null, seeded: false };
  }
}
function saveExamSettings() {
  storageSet(EXAMS_KEY, JSON.stringify({
    activeDeckId: examSettings.activeDeckId || null,
    seeded: examSettings.seeded === true
  }));
}

/* ===== Загрузка и состояние ===== */
function ensureExamProgress(deckId) {
  let progress = examProgress.get(deckId);
  if (!progress) {
    progress = { deckId, cards: {}, updatedAt: 0 };
    examProgress.set(deckId, progress);
  }
  return progress;
}
function getExamDeck(deckId) {
  const id = normalizeExamDeckId(deckId);
  if (!id) return null;
  return examDecks.find(deck => deck.id === id) || null;
}
function getActiveExamDeck() {
  if (!examDecks.length) return null;
  return getExamDeck(examSettings.activeDeckId) || examDecks[0];
}
function isExamDifficultEntry(entry) {
  return !!(entry && (entry.rating === 'again' || entry.rating === 'hard'));
}
function isExamLearnedEntry(entry) {
  return !!(entry && (entry.rating === 'good' || entry.rating === 'easy'));
}
function getExamDifficultCardIds(deck, progress) {
  if (!deck || !progress || !progress.cards) return [];
  const ids = [];
  for (const card of deck.cards) {
    if (isExamDifficultEntry(progress.cards[card.id])) ids.push(card.id);
  }
  return ids;
}
function countExamDeckTypes(deck) {
  const counts = { ticket: 0, test: 0, practice: 0 };
  for (const card of deck.cards) counts[card.type] = (counts[card.type] || 0) + 1;
  return counts;
}
function sanitizeExamState() {
  const deckIds = new Set(examDecks.map(deck => deck.id));
  const validProgress = new Map();
  for (const [deckId, progress] of examProgress.entries()) {
    if (deckIds.has(deckId)) validProgress.set(deckId, progress);
  }
  examProgress = validProgress;
  for (const deck of examDecks) {
    const progress = ensureExamProgress(deck.id);
    const cardIds = new Set(deck.cards.map(card => card.id));
    for (const cardId of Object.keys(progress.cards)) {
      if (!cardIds.has(cardId)) delete progress.cards[cardId];
    }
  }
  examAttempts = examAttempts.filter(attempt => deckIds.has(attempt.deckId));
  examAttempts.sort((a, b) => a.startedAt - b.startedAt);
  if (examUi.learning && !deckIds.has(examUi.learning.deckId)) examUi.learning = null;
  if (examUi.examActiveId) {
    const active = examAttempts.find(attempt => attempt.id === examUi.examActiveId && attempt.status === 'in_progress');
    if (!active) examUi.examActiveId = null;
  }
  if (examUi.resultAttemptId) {
    const result = examAttempts.find(attempt => attempt.id === examUi.resultAttemptId && attempt.status === 'finished');
    if (!result) examUi.resultAttemptId = null;
  }
  if (!examSettings.activeDeckId || !deckIds.has(examSettings.activeDeckId)) {
    const next = examDecks.length ? examDecks[0].id : null;
    if (examSettings.activeDeckId !== next) {
      examSettings.activeDeckId = next;
      saveExamSettings();
    }
  }
}

async function loadExams() {
  if (examLoadingPromise) return examLoadingPromise;
  examLoadingPromise = (async () => {
    loadExamSettings();
    try {
      const [deckRows, progressRows, attemptRows] = await Promise.all([
        examIdbGetAll('decks'),
        examIdbGetAll('progress'),
        examIdbGetAll('attempts')
      ]);
      examDecks = [];
      for (const raw of deckRows) {
        const parsed = parseExamDeck(raw, { strict: false });
        if (parsed.ok && !examDecks.some(deck => deck.id === parsed.deck.id)) {
          examDecks.push(parsed.deck);
        }
      }
      examProgress = new Map();
      for (const raw of progressRows) {
        const record = normalizeExamProgressRecord(raw);
        if (record) examProgress.set(record.deckId, record);
      }
      examAttempts = [];
      for (const raw of attemptRows) {
        const attempt = normalizeExamAttempt(raw);
        if (attempt) examAttempts.push(attempt);
      }
      examAttempts.sort((a, b) => a.startedAt - b.startedAt);
    } catch (error) {
      console.warn('Не удалось загрузить модуль экзаменов:', error);
      examDecks = [];
      examProgress = new Map();
      examAttempts = [];
    }
    sanitizeExamState();
    examLoaded = true;
    await ensureExamDemosSeeded();
    sanitizeExamState();
    renderAllExams();
    if (typeof PG.refreshBadges === 'function') PG.refreshBadges();
  })().finally(() => {
    examLoadingPromise = null;
  });
  return examLoadingPromise;
}

/* ===== Демо-наборы ===== */
async function fetchExamDemoDecks() {
  const demos = [];
  for (const url of EXAM_DEMO_FILES) {
    const response = await fetch(url, { cache: 'no-cache' });
    if (!response.ok) throw new Error(`demo-http-${response.status}`);
    const raw = await response.json();
    const parsed = parseExamDeck(raw, { strict: true });
    if (!parsed.ok) throw new Error(`bad-demo: ${parsed.errors[0] || url}`);
    demos.push(parsed.deck);
  }
  return demos;
}

function addExamDeckInMemory(deck) {
  const copy = examClone(deck);
  examDecks.push(copy);
  const progress = { deckId: copy.id, cards: {}, updatedAt: Date.now() };
  examProgress.set(copy.id, progress);
  return { deck: copy, progress };
}

function mergeExamProgressForReplacement(deck, previousProgress) {
  const cardIds = new Set(deck.cards.map(card => card.id));
  const cards = {};
  if (previousProgress && previousProgress.cards) {
    for (const [cardId, entry] of Object.entries(previousProgress.cards)) {
      if (cardIds.has(cardId)) cards[cardId] = { ...entry };
    }
  }
  return { deckId: deck.id, cards, updatedAt: Date.now() };
}

function replaceExamDeckInMemory(deck) {
  const copy = examClone(deck);
  const index = examDecks.findIndex(item => item.id === copy.id);
  if (index >= 0) examDecks[index] = copy;
  else examDecks.push(copy);
  const progress = mergeExamProgressForReplacement(copy, examProgress.get(copy.id) || null);
  examProgress.set(copy.id, progress);
  if (examUi.learning && examUi.learning.deckId === copy.id) examUi.learning = null;
  return { deck: copy, progress };
}

async function ensureExamDemosSeeded() {
  if (examSettings.seeded) return;
  try {
    const demos = await fetchExamDemoDecks();
    for (const deck of demos) {
      if (examDecks.some(item => item.id === deck.id)) continue;
      const entry = addExamDeckInMemory(deck);
      await Promise.all([persistExamDeck(entry.deck), persistExamProgress(entry.progress)]);
    }
    if (!examSettings.activeDeckId || !examDecks.some(deck => deck.id === examSettings.activeDeckId)) {
      examSettings.activeDeckId = examDecks.length ? examDecks[0].id : null;
    }
    examSettings.seeded = true;
    saveExamSettings();
    renderAllExams();
    if (typeof PG.refreshBadges === 'function') PG.refreshBadges();
  } catch (error) {
    console.warn('Не удалось загрузить демо-наборы экзаменов:', error);
  }
}

async function restoreExamDemoDecks() {
  try {
    const demos = await fetchExamDemoDecks();
    const persistJobs = [];
    for (const deck of demos) {
      const entry = replaceExamDeckInMemory(deck);
      persistJobs.push(persistExamDeck(entry.deck));
      persistJobs.push(persistExamProgress(entry.progress));
    }
    if (!examSettings.activeDeckId || !getExamDeck(examSettings.activeDeckId)) {
      examSettings.activeDeckId = demos[0] ? demos[0].id : (examDecks[0] ? examDecks[0].id : null);
    }
    examSettings.seeded = true;
    saveExamSettings();
    await Promise.all(persistJobs);
    afterExamDataChanged();
    toast('Демо-наборы восстановлены', 'success', 3000);
    return true;
  } catch (error) {
    console.warn('Не удалось восстановить демо-наборы:', error);
    toast('Не удалось загрузить демо-наборы. Проверьте подключение к сети.', 'error', 4500);
    return false;
  }
}

function afterExamDataChanged() {
  renderAllExams();
  if (typeof PG.refreshBadges === 'function') PG.refreshBadges();
}

/* ===== Выбор и удаление колод ===== */
function selectExamDeck(deckId, options = {}) {
  const deck = getExamDeck(deckId);
  if (!deck) return false;
  const changed = examSettings.activeDeckId !== deck.id;
  if (changed) {
    examSettings.activeDeckId = deck.id;
    saveExamSettings();
    if (examUi.learning && examUi.learning.deckId !== deck.id) examUi.learning = null;
    if (examUi.examActiveId) {
      const attempt = examAttempts.find(item => item.id === examUi.examActiveId);
      if (!attempt || attempt.deckId !== deck.id) {
        examUi.examActiveId = null;
        stopExamTicker();
      }
    }
    if (examUi.resultAttemptId) {
      const attempt = examAttempts.find(item => item.id === examUi.resultAttemptId);
      if (!attempt || attempt.deckId !== deck.id) examUi.resultAttemptId = null;
    }
  }
  if (!options.silent) toast(`Активная колода: ${deck.title}`, 'success', 2200);
  if (options.render !== false) afterExamDataChanged();
  return true;
}

function deleteExamDeck(deckId) {
  const deck = getExamDeck(deckId);
  if (!deck) return;
  examDecks = examDecks.filter(item => item.id !== deck.id);
  examProgress.delete(deck.id);
  const removedAttempts = examAttempts.filter(attempt => attempt.deckId === deck.id);
  examAttempts = examAttempts.filter(attempt => attempt.deckId !== deck.id);
  if (examSettings.activeDeckId === deck.id) {
    examSettings.activeDeckId = examDecks.length ? examDecks[0].id : null;
    saveExamSettings();
  }
  if (examUi.learning && examUi.learning.deckId === deck.id) examUi.learning = null;
  if (examUi.examActiveId && removedAttempts.some(attempt => attempt.id === examUi.examActiveId)) {
    examUi.examActiveId = null;
    stopExamTicker();
  }
  if (examUi.resultAttemptId && removedAttempts.some(attempt => attempt.id === examUi.resultAttemptId)) {
    examUi.resultAttemptId = null;
  }
  for (const attempt of removedAttempts) deleteExamAttemptRecord(attempt.id);
  examIdbDelete('progress', deck.id);
  examIdbDelete('decks', deck.id);
  afterExamDataChanged();
  toast(`Колода «${deck.title}» удалена`, 'info', 2800);
}

function saveExamDeckSettings(deckId) {
  const deck = getExamDeck(deckId);
  if (!deck) return;
  const card = Array.from(document.querySelectorAll('.exam-deck-card'))
    .find(element => element.dataset.deckId === deck.id);
  const countInput = card ? card.querySelector('[data-exam-setting="examCount"]') : null;
  const minutesInput = card ? card.querySelector('[data-exam-setting="examMinutes"]') : null;
  const maxCount = Math.min(200, deck.cards.length);
  const countValue = countInput ? Number(countInput.value) : NaN;
  const minutesValue = minutesInput ? Number(minutesInput.value) : NaN;
  if (!Number.isInteger(countValue) || countValue < 1 || countValue > maxCount) {
    toast(`Количество вопросов в экзамене: от 1 до ${maxCount}`, 'error', 3200);
    return;
  }
  if (!Number.isInteger(minutesValue) || minutesValue < 1 || minutesValue > 300) {
    toast('Длительность экзамена: от 1 до 300 минут', 'error', 3200);
    return;
  }
  if (deck.settings.examCount === countValue && deck.settings.examMinutes === minutesValue) {
    toast('Настройки колоды не изменились', 'info', 2400);
    return;
  }
  deck.settings.examCount = countValue;
  deck.settings.examMinutes = minutesValue;
  const progress = ensureExamProgress(deck.id);
  progress.updatedAt = Date.now();
  persistExamDeck(deck);
  persistExamProgress(progress);
  afterExamDataChanged();
  toast('Настройки колоды сохранены', 'success', 2600);
}

/* ===== Импорт, шаблон ===== */
async function importExamDeckFile(file) {
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) {
    toast('Файл колоды слишком большой (максимум 5 МБ)', 'error', 4000);
    return;
  }
  let raw;
  try {
    const text = typeof file.text === 'function' ? await file.text() : await readFileText(file);
    raw = JSON.parse(text);
  } catch (error) {
    toast('Не удалось прочитать JSON-файл колоды', 'error', 4200);
    return;
  }
  const parsed = parseExamDeck(raw, { strict: true });
  if (!parsed.ok) {
    toast(`Колода не загружена: ${parsed.errors[0] || 'неверный формат'}`, 'error', 5600);
    return;
  }
  const deck = parsed.deck;
  const existing = getExamDeck(deck.id);
  if (existing) {
    openConfirm(
      'Заменить колоду?',
      `Колода «${existing.title}» (id: ${deck.id}) уже есть. Заменить её содержимое колодой «${deck.title}»? Прогресс по совпадающим карточкам сохранится.`,
      'Заменить',
      () => importExamDeckConfirmed(deck),
      false
    );
    return;
  }
  await importExamDeckConfirmed(deck);
}

async function importExamDeckConfirmed(deck) {
  const existing = getExamDeck(deck.id);
  const entry = existing ? replaceExamDeckInMemory(deck) : addExamDeckInMemory(deck);
  if (!examSettings.activeDeckId || !getExamDeck(examSettings.activeDeckId)) {
    examSettings.activeDeckId = entry.deck.id;
    saveExamSettings();
  }
  await Promise.all([persistExamDeck(entry.deck), persistExamProgress(entry.progress)]);
  afterExamDataChanged();
  toast(existing ? `Колода «${entry.deck.title}» заменена` : `Колода «${entry.deck.title}» добавлена`, 'success', 3200);
}

function downloadExamDeckTemplate() {
  const template = buildExamDeckTemplate();
  const blob = new Blob([JSON.stringify(template, null, 2)], { type: 'application/json' });
  downloadBlob(blob, 'poglyad-exam-deck-template.json');
  toast('Шаблон колоды скачан', 'success', 2600);
}

/* ===== Обучение ===== */
function applyExamLearningRating(deck, cardId, rating) {
  const progress = ensureExamProgress(deck.id);
  const entry = progress.cards[cardId] || {
    rating: '',
    seen: 0,
    correct: 0,
    wrong: 0,
    lastSeenAt: 0,
    updatedAt: 0
  };
  const now = Date.now();
  entry.seen += 1;
  entry.rating = rating;
  if (rating === 'again' || rating === 'hard') entry.wrong += 1;
  else entry.correct += 1;
  entry.lastSeenAt = now;
  entry.updatedAt = now;
  progress.cards[cardId] = entry;
  progress.updatedAt = now;
  persistExamProgress(progress);
}

function startExamLearning(deckId, mode = 'all') {
  const deck = getExamDeck(deckId) || getActiveExamDeck();
  if (!deck) {
    toast('Сначала выберите колоду', 'info', 2800);
    return false;
  }
  let cards = deck.cards.slice();
  const progress = examProgress.get(deck.id) || null;
  if (mode === 'difficult') {
    const difficultIds = new Set(getExamDifficultCardIds(deck, progress));
    cards = cards.filter(card => difficultIds.has(card.id));
    if (!cards.length) {
      toast('Сложных карточек и ошибок пока нет', 'info', 2800);
      return false;
    }
  } else {
    const rank = card => {
      const entry = progress && progress.cards ? progress.cards[card.id] : null;
      if (!entry) return 2;
      if (entry.rating === 'again') return 0;
      if (entry.rating === 'hard') return 1;
      return 3;
    };
    cards = cards.slice().sort((a, b) => rank(a) - rank(b));
  }
  examUi.learning = {
    deckId: deck.id,
    mode: mode === 'difficult' ? 'difficult' : 'all',
    queue: cards.map(card => card.id),
    initialTotal: cards.length,
    answered: 0,
    repeats: {},
    revealed: false,
    selected: 0,
    counts: { again: 0, hard: 0, good: 0, easy: 0 },
    finished: false
  };
  examUi.examActiveId = null;
  examUi.resultAttemptId = null;
  stopExamTicker();
  if (examSettings.activeDeckId !== deck.id) {
    examSettings.activeDeckId = deck.id;
    saveExamSettings();
  }
  afterExamDataChanged();
  return true;
}

function getLearningCard(deck, session) {
  const cardMap = new Map(deck.cards.map(card => [card.id, card]));
  session.queue = session.queue.filter(id => cardMap.has(id));
  return session.queue.length ? cardMap.get(session.queue[0]) : null;
}

function rateExamLearning(rating) {
  const session = examUi.learning;
  if (!session || session.finished || !RATING_LABELS[rating]) return;
  const deck = getExamDeck(session.deckId);
  if (!deck) {
    examUi.learning = null;
    afterExamDataChanged();
    return;
  }
  const card = getLearningCard(deck, session);
  if (!card) {
    session.finished = true;
    renderAllExams();
    return;
  }
  applyExamLearningRating(deck, card.id, rating);
  session.counts[rating] = (session.counts[rating] || 0) + 1;
  session.answered += 1;
  session.queue.shift();
  session.revealed = false;
  session.selected = 0;
  const repeats = session.repeats[card.id] || 0;
  if ((rating === 'again' || rating === 'hard') && repeats < 2) {
    session.repeats[card.id] = repeats + 1;
    if (rating === 'again') {
      const insertAt = Math.min(session.queue.length, 3);
      session.queue.splice(insertAt, 0, card.id);
    } else {
      session.queue.push(card.id);
    }
  }
  if (!session.queue.length) session.finished = true;
  afterExamDataChanged();
}

/* ===== Экзамен ===== */
function shuffleExamList(list) {
  const result = list.slice();
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function pickExamCards(deck, count, onlyIds = null) {
  let pool = deck.cards.slice();
  if (Array.isArray(onlyIds)) {
    const idSet = new Set(onlyIds.map(id => String(id)));
    pool = pool.filter(card => idSet.has(card.id));
  }
  if (!pool.length) return [];
  const limit = clamp(Math.round(asNumber(count)) || pool.length, 1, pool.length);
  if (Array.isArray(onlyIds)) return shuffleExamList(pool).slice(0, limit);
  if (limit >= pool.length) return shuffleExamList(pool);
  const byType = { ticket: [], test: [], practice: [] };
  for (const card of pool) byType[card.type].push(card);
  const availableTypes = EXAM_TYPE_ORDER.filter(type => byType[type].length);
  if (limit < availableTypes.length) return shuffleExamList(pool).slice(0, limit);
  const picked = [];
  const pickedIds = new Set();
  for (const type of shuffleExamList(availableTypes)) {
    const card = shuffleExamList(byType[type])[0];
    picked.push(card);
    pickedIds.add(card.id);
  }
  const rest = shuffleExamList(pool.filter(card => !pickedIds.has(card.id)));
  for (const card of rest) {
    if (picked.length >= limit) break;
    picked.push(card);
  }
  return shuffleExamList(picked.slice(0, limit));
}

function createExamAttempt(deck, cards, minutes) {
  const now = Date.now();
  const limitMinutes = clamp(Math.round(asNumber(minutes)) || deck.settings.examMinutes, 1, 300);
  const items = cards.map(card => ({
    cardId: card.id,
    type: card.type,
    topic: card.topic,
    question: card.question,
    answer: card.answer,
    options: card.options.slice(),
    correct: card.correct,
    timeSec: card.timeSec,
    hint: card.hint,
    explanation: card.explanation,
    source: card.source,
    userAnswer: 0,
    autoCorrect: null,
    selfCounted: null,
    revealed: false,
    answeredAt: 0
  }));
  return {
    id: `exam_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    deckId: deck.id,
    deckTitle: deck.title,
    mode: 'exam',
    status: 'in_progress',
    startedAt: now,
    endAt: now + limitMinutes * MINUTE,
    finishedAt: 0,
    limitMinutes,
    expired: false,
    currentIndex: 0,
    items,
    progressApplied: false,
    updatedAt: now
  };
}

function getInProgressAttempt(deckId) {
  const list = examAttempts
    .filter(attempt => attempt.deckId === deckId && attempt.status === 'in_progress')
    .sort((a, b) => b.startedAt - a.startedAt);
  return list[0] || null;
}
function getLastFinishedAttempt(deckId) {
  const list = examAttempts
    .filter(attempt => attempt.deckId === deckId && attempt.status === 'finished')
    .sort((a, b) => (b.finishedAt || 0) - (a.finishedAt || 0));
  return list[0] || null;
}
function discardInProgressAttempts(deckId) {
  const stale = examAttempts.filter(attempt => attempt.deckId === deckId && attempt.status === 'in_progress');
  if (!stale.length) return;
  examAttempts = examAttempts.filter(attempt => !(attempt.deckId === deckId && attempt.status === 'in_progress'));
  for (const attempt of stale) deleteExamAttemptRecord(attempt.id);
  if (examUi.examActiveId && stale.some(attempt => attempt.id === examUi.examActiveId)) {
    examUi.examActiveId = null;
    stopExamTicker();
  }
  if (examUi.resultAttemptId && stale.some(attempt => attempt.id === examUi.resultAttemptId)) {
    examUi.resultAttemptId = null;
  }
}

function startExamAttempt(deckRef, options = {}) {
  const deck = typeof deckRef === 'string' ? getExamDeck(deckRef) : (deckRef || getActiveExamDeck());
  if (!deck) {
    toast('Сначала выберите колоду', 'info', 2800);
    return false;
  }
  const cards = Array.isArray(options.cardIds) && options.cardIds.length
    ? pickExamCards(deck, options.cardIds.length, options.cardIds)
    : pickExamCards(deck, deck.settings.examCount, null);
  if (!cards.length) {
    toast('В колоде нет подходящих карточек', 'error', 3200);
    return false;
  }
  discardInProgressAttempts(deck.id);
  const attempt = createExamAttempt(deck, cards, options.minutes || deck.settings.examMinutes);
  examAttempts.push(attempt);
  examAttempts.sort((a, b) => a.startedAt - b.startedAt);
  persistExamAttempt(attempt);
  if (examSettings.activeDeckId !== deck.id) {
    examSettings.activeDeckId = deck.id;
    saveExamSettings();
  }
  examUi.learning = null;
  examUi.resultAttemptId = null;
  examUi.examActiveId = attempt.id;
  afterExamDataChanged();
  return true;
}

function itemIsAnswered(item) {
  if (!item) return false;
  if (item.type === 'test') return item.autoCorrect === true || item.autoCorrect === false;
  return item.selfCounted === true || item.selfCounted === false;
}
function itemIsCorrect(item) {
  if (!item) return false;
  if (item.type === 'test') return item.autoCorrect === true;
  return item.selfCounted === true;
}
function attemptScore(attempt) {
  const items = attempt && Array.isArray(attempt.items) ? attempt.items : [];
  const total = items.length;
  let correct = 0;
  let answered = 0;
  for (const item of items) {
    if (itemIsCorrect(item)) correct += 1;
    if (itemIsAnswered(item)) answered += 1;
  }
  return {
    total,
    correct,
    wrong: total - correct,
    answered,
    unanswered: total - answered,
    percent: total ? Math.round((correct / total) * 100) : 0
  };
}

function applyAttemptToProgress(attempt) {
  if (!attempt || attempt.progressApplied) return;
  if (!getExamDeck(attempt.deckId)) {
    attempt.progressApplied = true;
    return;
  }
  const progress = ensureExamProgress(attempt.deckId);
  const now = Date.now();
  for (const item of attempt.items) {
    const entry = progress.cards[item.cardId] || {
      rating: '',
      seen: 0,
      correct: 0,
      wrong: 0,
      lastSeenAt: 0,
      updatedAt: 0
    };
    entry.seen += 1;
    if (itemIsCorrect(item)) {
      entry.correct += 1;
      if (!entry.rating) entry.rating = 'good';
    } else {
      entry.wrong += 1;
      entry.rating = 'again';
    }
    entry.lastSeenAt = now;
    entry.updatedAt = now;
    progress.cards[item.cardId] = entry;
  }
  progress.updatedAt = now;
  attempt.progressApplied = true;
  persistExamProgress(progress);
}

function pruneFinishedAttempts(deckId) {
  const finished = examAttempts
    .filter(attempt => attempt.deckId === deckId && attempt.status === 'finished')
    .sort((a, b) => (b.finishedAt || 0) - (a.finishedAt || 0));
  if (finished.length <= 100) return;
  const remove = finished.slice(100);
  const removeIds = new Set(remove.map(attempt => attempt.id));
  examAttempts = examAttempts.filter(attempt => !removeIds.has(attempt.id));
  for (const attempt of remove) deleteExamAttemptRecord(attempt.id);
}

function finishExamAttempt(attempt, expired = false) {
  if (!attempt || attempt.status === 'finished') return;
  attempt.status = 'finished';
  attempt.finishedAt = Date.now();
  attempt.expired = expired === true;
  attempt.currentIndex = clamp(attempt.currentIndex, 0, attempt.items.length - 1);
  attempt.updatedAt = attempt.finishedAt;
  applyAttemptToProgress(attempt);
  persistExamAttempt(attempt);
  stopExamTicker();
  pruneFinishedAttempts(attempt.deckId);
  if (examUi.examActiveId === attempt.id) examUi.examActiveId = null;
  examUi.resultAttemptId = attempt.id;
  afterExamDataChanged();
  if (expired) toast('Время вышло — экзамен завершён', 'info', 3200);
}

function toggleAttemptSelf(attemptId, index, value) {
  const attempt = examAttempts.find(item => item.id === attemptId && item.status === 'finished');
  if (!attempt) return;
  const item = attempt.items[index];
  if (!item || item.type === 'test') return;
  const next = value === true || value === 1 || value === '1';
  const previous = item.selfCounted === true;
  if (item.selfCounted === next) return;
  item.selfCounted = next;
  if (!item.revealed) item.revealed = true;
  if (!item.answeredAt) item.answeredAt = Date.now();
  attempt.updatedAt = Date.now();
  if (attempt.progressApplied && getExamDeck(attempt.deckId)) {
    const progress = ensureExamProgress(attempt.deckId);
    const entry = progress.cards[item.cardId];
    if (entry) {
      if (next && !previous) {
        entry.correct += 1;
        entry.wrong = Math.max(0, entry.wrong - 1);
        if (entry.rating === 'again' && entry.wrong === 0) entry.rating = 'good';
      } else if (!next && previous) {
        entry.wrong += 1;
        entry.correct = Math.max(0, entry.correct - 1);
        entry.rating = 'again';
      }
      entry.updatedAt = Date.now();
      progress.updatedAt = Date.now();
      persistExamProgress(progress);
    }
  }
  persistExamAttempt(attempt);
  afterExamDataChanged();
}

function retryWrongExam(attemptId) {
  const attempt = examAttempts.find(item => item.id === attemptId && item.status === 'finished');
  const deck = attempt ? getExamDeck(attempt.deckId) : null;
  if (!attempt || !deck) {
    toast('Колода для повтора не найдена', 'error', 3000);
    return;
  }
  const wrongIds = Array.from(new Set(
    attempt.items.filter(item => !itemIsCorrect(item)).map(item => item.cardId)
  )).filter(cardId => deck.cards.some(card => card.id === cardId));
  if (!wrongIds.length) {
    toast('В колоде не осталось карточек для повтора ошибок', 'info', 3000);
    return;
  }
  const total = Math.max(1, attempt.items.length);
  const minutes = clamp(
    Math.max(1, Math.ceil((deck.settings.examMinutes * wrongIds.length) / total)),
    1,
    deck.settings.examMinutes
  );
  startExamAttempt(deck, { cardIds: wrongIds, minutes });
}

function getActiveExamAttempt() {
  if (!examUi.examActiveId) return null;
  return examAttempts.find(attempt => attempt.id === examUi.examActiveId && attempt.status === 'in_progress') || null;
}

function stopExamTicker() {
  if (examUi.tickTimer) {
    window.clearInterval(examUi.tickTimer);
    examUi.tickTimer = null;
  }
}

function updateExamTimerDisplay(attempt) {
  const timer = document.getElementById('examTimer');
  if (!timer) return;
  const remaining = Math.max(0, (attempt ? attempt.endAt : Date.now()) - Date.now());
  timer.textContent = examFormatClock(remaining);
  timer.classList.toggle('low', remaining <= 60000);
}

function examTick() {
  const attempt = getActiveExamAttempt();
  if (!attempt || attempt.status !== 'in_progress') {
    stopExamTicker();
    return;
  }
  if (Date.now() >= attempt.endAt) {
    stopExamTicker();
    finishExamAttempt(attempt, true);
    return;
  }
  updateExamTimerDisplay(attempt);
}

function syncExamTicker() {
  const attempt = getActiveExamAttempt();
  if (!attempt) {
    stopExamTicker();
    return;
  }
  if (!examUi.tickTimer) examUi.tickTimer = window.setInterval(examTick, 250);
  examTick();
}

/* ===== Отрисовка: обучение и экзамен ===== */
function examOptionsHtml(card, selected, revealed, prefix) {
  const letters = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  const action = prefix === 'learn' ? 'learn-option' : 'exam-option';
  return `<div class="exam-options" role="group" aria-label="Варианты ответа">${card.options.map((option, index) => {
    const number = index + 1;
    let className = 'exam-option';
    if (selected === number) className += ' selected';
    if (revealed) {
      if (number === card.correct) className += ' correct';
      else if (selected === number) className += ' wrong';
    }
    return `<button type="button" class="${className}" data-exam-action="${action}" data-option="${number}"${revealed ? ' disabled' : ''}><span class="exam-option-letter">${letters[index] || number}</span><span class="exam-option-text">${examEscape(option)}</span></button>`;
  }).join('')}</div>`;
}

function examAnswerBlockHtml(card) {
  const lines = [`<div class="exam-answer">`];
  lines.push(`<p class="exam-answer-label">${card.type === 'test' ? 'Правильный ответ' : 'Эталонный ответ'}</p>`);
  lines.push(`<div class="exam-answer-text">${examEscape(card.answer)}</div>`);
  if (card.explanation) lines.push(`<p class="exam-explanation">${examEscape(card.explanation)}</p>`);
  if (card.source) lines.push(`<p class="exam-source">Источник: ${examEscape(card.source)}</p>`);
  lines.push('</div>');
  return lines.join('');
}

function examTypeTimeHtml(item, deck) {
  const parts = [];
  if (item.topic) parts.push(`<span class="exam-topic">${examEscape(item.topic)}</span>`);
  if (item.type === 'practice') {
    const seconds = item.timeSec || (deck ? deck.settings.practiceSeconds : 45);
    parts.push(`<span class="exam-time">≈ ${seconds} с</span>`);
  }
  return parts.join('');
}

function examLearningCardHtml(deck, session, card) {
  const revealed = session.revealed === true;
  const parts = [`<div class="panel exam-question-card" id="examLearningCard">`];
  parts.push(`<div class="exam-q-meta">${examTypeChip(card.type)}${examTypeTimeHtml(card, deck)}</div>`);
  parts.push(`<div class="exam-question">${examEscape(card.question)}</div>`);
  if (card.hint) parts.push(`<p class="exam-hint">${examEscape(card.hint)}</p>`);
  if (card.type === 'test') {
    parts.push(examOptionsHtml(card, session.selected, revealed, 'learn'));
  }
  if (!revealed) {
    parts.push('<button type="button" class="btn primary block" data-exam-action="learn-reveal">Показать ответ</button>');
  } else {
    if (card.type === 'test' && session.selected) {
      const ok = session.selected === card.correct;
      parts.push(`<p class="exam-verdict ${ok ? 'good' : 'bad'}">${ok ? 'Верно!' : 'Неверно'}</p>`);
    }
    parts.push(examAnswerBlockHtml(card));
    parts.push(`<div class="exam-rating-row">
      <button type="button" class="exam-rate again" data-exam-action="learn-rate" data-rating="again">Снова<small>забыл</small></button>
      <button type="button" class="exam-rate hard" data-exam-action="learn-rate" data-rating="hard">Трудно<small>с трудом</small></button>
      <button type="button" class="exam-rate good" data-exam-action="learn-rate" data-rating="good">Хорошо<small>помню</small></button>
      <button type="button" class="exam-rate easy" data-exam-action="learn-rate" data-rating="easy">Легко<small>сразу</small></button>
    </div>`);
  }
  parts.push('</div>');
  return parts.join('');
}

function examLearningFinishedHtml(deck, session) {
  const counts = session.counts || {};
  return `<div class="exam-head"><h2>Обучение завершено</h2></div>
  <div class="panel exam-finish-panel">
    <p class="muted">Колода «${examEscape(deck.title)}» · ответов за сессию: ${session.answered}</p>
    <div class="exam-rating-summary">
      <span class="exam-rate-chip again">Снова: ${counts.again || 0}</span>
      <span class="exam-rate-chip hard">Трудно: ${counts.hard || 0}</span>
      <span class="exam-rate-chip good">Хорошо: ${counts.good || 0}</span>
      <span class="exam-rate-chip easy">Легко: ${counts.easy || 0}</span>
    </div>
    <button type="button" class="btn primary block" data-exam-action="start-learning">Ещё раз</button>
    <button type="button" class="btn secondary block" data-exam-action="start-exam">Начать экзамен</button>
    <button type="button" class="btn ghost block" data-exam-action="exit-learning">К тренировке</button>
  </div>`;
}

function examLearningHtml(deck, session) {
  if (session.finished) return examLearningFinishedHtml(deck, session);
  const card = getLearningCard(deck, session);
  if (!card) {
    session.finished = true;
    return examLearningFinishedHtml(deck, session);
  }
  return `<div class="exam-toolbar">
    <button type="button" class="btn small ghost" data-exam-action="exit-learning">← Выйти</button>
    <span class="exam-toolbar-title">Обучение${session.mode === 'difficult' ? ' · сложные' : ''}</span>
    <span class="exam-counter">Осталось: ${session.queue.length}</span>
  </div>
  <p class="muted small-text exam-deck-label">${examEscape(deck.title)}</p>
  ${examLearningCardHtml(deck, session, card)}`;
}

function examIdleHtml(deck) {
  const progress = examProgress.get(deck.id) || { deckId: deck.id, cards: {}, updatedAt: 0 };
  const total = deck.cards.length;
  const learned = deck.cards.filter(card => isExamLearnedEntry(progress.cards[card.id])).length;
  const difficult = getExamDifficultCardIds(deck, progress).length;
  const counts = countExamDeckTypes(deck);
  const lastFinished = getLastFinishedAttempt(deck.id);
  const percent = total ? Math.round((learned / total) * 100) : 0;
  const examCount = Math.min(deck.settings.examCount, total);
  const parts = [];
  parts.push(`<div class="exam-head">
    <div>
      <h2 class="exam-title">${examEscape(deck.title)}</h2>
      ${deck.description ? `<p class="exam-desc muted">${examEscape(deck.description)}</p>` : ''}
    </div>
    <button type="button" class="btn small ghost" data-exam-action="go-decks">Колоды</button>
  </div>`);
  parts.push(`<div class="panel exam-active-panel">
    <div class="exam-meta-row">
      ${counts.ticket ? `<span class="exam-chip ticket">Билеты · ${counts.ticket}</span>` : ''}
      ${counts.test ? `<span class="exam-chip test">Тесты · ${counts.test}</span>` : ''}
      ${counts.practice ? `<span class="exam-chip practice">Практика · ${counts.practice}</span>` : ''}
    </div>
    <div class="exam-progress-line">
      <span>Обучение: изучено <strong>${learned} из ${total}</strong></span>
      <span>Сложных: <strong>${difficult}</strong></span>
    </div>
    <div class="exam-progress-bar"><span style="width:${percent}%"></span></div>
    <p class="hint-text">Экзамен: ${examTaskCount(examCount)} · ${deck.settings.examMinutes} мин. Вопросы выбираются случайно из колоды.</p>
    <button type="button" class="btn primary block" data-exam-action="start-exam">Начать экзамен</button>
    <button type="button" class="btn secondary block" data-exam-action="start-learning">Обучение</button>
    ${difficult ? `<button type="button" class="btn secondary block" data-exam-action="start-difficult">Сложные и ошибки (${difficult})</button>` : ''}
  </div>`);
  if (lastFinished) {
    const score = attemptScore(lastFinished);
    parts.push(`<div class="panel exam-last-panel">
      <div class="exam-last-row">
        <div>
          <strong>Последний экзамен</strong>
          <span class="muted">${examFormatDateTime(lastFinished.finishedAt)} · ${score.correct}/${score.total} · ${score.percent}%</span>
        </div>
        <button type="button" class="btn small secondary" data-exam-action="show-result" data-attempt-id="${examEscape(lastFinished.id)}">Разбор</button>
      </div>
    </div>`);
  }
  return parts.join('');
}

function examContinueHtml(deck, attempt) {
  const score = attemptScore(attempt);
  const remaining = Math.max(0, attempt.endAt - Date.now());
  return `<div class="exam-head"><h2>Экзамен не завершён</h2></div>
  <div class="panel exam-continue-panel">
    <p class="exam-continue-title"><strong>${examEscape(deck.title)}</strong></p>
    <p class="muted">Отвечено ${score.answered} из ${score.total} · осталось ${examFormatClock(remaining)}</p>
    <button type="button" class="btn primary block" data-exam-action="resume-exam" data-attempt-id="${examEscape(attempt.id)}">Продолжить</button>
    <button type="button" class="btn secondary block" data-exam-action="restart-exam" data-attempt-id="${examEscape(attempt.id)}">Начать заново</button>
  </div>`;
}

function examAttemptHtml(deck, attempt) {
  const index = clamp(attempt.currentIndex, 0, attempt.items.length - 1);
  const item = attempt.items[index];
  const answered = itemIsAnswered(item);
  const last = index === attempt.items.length - 1;
  const score = attemptScore(attempt);
  const remaining = Math.max(0, attempt.endAt - Date.now());
  const progressPercent = Math.round(((index + 1) / attempt.items.length) * 100);
  const parts = [];
  parts.push(`<div class="exam-toolbar">
    <span class="exam-toolbar-title">Экзамен · ${examEscape(deck.title)}</span>
    <span class="exam-timer${remaining <= 60000 ? ' low' : ''}" id="examTimer" role="timer" aria-label="Осталось времени">${examFormatClock(remaining)}</span>
    <button type="button" class="btn small ghost" data-exam-action="exam-finish">Завершить</button>
  </div>`);
  parts.push(`<div class="exam-progress-head"><span>Вопрос ${index + 1} из ${attempt.items.length}</span><span>Отвечено: ${score.answered}</span></div>`);
  parts.push(`<div class="exam-progress-bar"><span style="width:${progressPercent}%"></span></div>`);
  parts.push(`<div class="panel exam-question-card" id="examCard" data-exam-item-type="${item.type}">`);
  parts.push(`<div class="exam-q-meta">${examTypeChip(item.type)}${examTypeTimeHtml(item, deck)}</div>`);
  parts.push(`<div class="exam-question">${examEscape(item.question)}</div>`);
  if (item.hint) parts.push(`<p class="exam-hint">${examEscape(item.hint)}</p>`);
  if (item.type === 'test') {
    const revealed = item.autoCorrect === true || item.autoCorrect === false;
    parts.push(examOptionsHtml(item, item.userAnswer, revealed, 'exam'));
    if (!revealed) {
      parts.push('<button type="button" class="btn primary block" data-exam-action="exam-answer">Ответить</button>');
    } else {
      parts.push(`<p class="exam-verdict ${item.autoCorrect ? 'good' : 'bad'}">${item.autoCorrect ? 'Верно!' : 'Неверно'}</p>`);
      if (item.explanation) parts.push(`<p class="exam-explanation">${examEscape(item.explanation)}</p>`);
      if (item.source) parts.push(`<p class="exam-source">Источник: ${examEscape(item.source)}</p>`);
    }
  } else if (!item.revealed) {
    parts.push(`<button type="button" class="btn primary block" data-exam-action="exam-reveal">${item.type === 'practice' ? 'Показать решение' : 'Показать ответ'}</button>`);
  } else {
    parts.push(examAnswerBlockHtml(item));
    parts.push(`<div class="exam-self-row">
      <span class="exam-self-label">Вы ответили верно?</span>
      <div class="exam-self-buttons">
        <button type="button" class="exam-self good${item.selfCounted === true ? ' active' : ''}" data-exam-action="exam-self" data-value="1">Засчитать</button>
        <button type="button" class="exam-self bad${item.selfCounted === false ? ' active' : ''}" data-exam-action="exam-self" data-value="0">Не засчитать</button>
      </div>
    </div>`);
  }
  parts.push('</div>');
  parts.push(`<div class="exam-nav">
    <button type="button" class="btn secondary" data-exam-action="exam-prev"${index > 0 ? '' : ' disabled'}>← Назад</button>
    <button type="button" class="btn primary" data-exam-action="exam-next"${answered ? '' : ' disabled'}>${last ? 'Завершить' : 'Далее →'}</button>
  </div>`);
  return parts.join('');
}

function examReviewItemHtml(attempt, item, index) {
  const correct = itemIsCorrect(item);
  const answered = itemIsAnswered(item);
  const status = !answered ? 'Нет ответа' : (correct ? 'Верно' : 'Ошибка');
  const icon = correct ? '✓' : '✗';
  let userLine = '';
  if (item.type === 'test') {
    const chosen = item.userAnswer ? item.options[item.userAnswer - 1] : '';
    userLine = `<p class="exam-review-line"><span>Ваш ответ:</span> <strong>${chosen ? examEscape(chosen) : '—'}</strong></p>`;
  } else if (item.selfCounted === null) {
    userLine = '<p class="exam-review-line"><span>Самопроверка:</span> <strong>не отмечено</strong></p>';
  } else {
    userLine = `<p class="exam-review-line"><span>Самопроверка:</span> <strong>${item.selfCounted ? 'Засчитано' : 'Не засчитано'}</strong></p>`;
  }
  let selfControls = '';
  if (item.type !== 'test') {
    selfControls = `<div class="exam-review-self">
      <button type="button" class="exam-self good${item.selfCounted === true ? ' active' : ''}" data-exam-action="result-self" data-attempt-id="${examEscape(attempt.id)}" data-index="${index}" data-value="1">Засчитать</button>
      <button type="button" class="exam-self bad${item.selfCounted === false ? ' active' : ''}" data-exam-action="result-self" data-attempt-id="${examEscape(attempt.id)}" data-index="${index}" data-value="0">Не засчитать</button>
    </div>`;
  }
  const answerText = item.answer || (item.correct && item.options[item.correct - 1]) || '—';
  return `<details class="exam-review-item ${correct ? 'correct' : 'wrong'}"${correct ? '' : ' open'}>
    <summary>
      <span class="exam-review-num">${index + 1}</span>
      ${examTypeChip(item.type)}
      <span class="exam-review-question">${examEscape(item.question)}</span>
      <span class="exam-review-status">${icon} ${status}</span>
    </summary>
    <div class="exam-review-body">
      ${item.topic ? `<p class="exam-review-topic">${examEscape(item.topic)}</p>` : ''}
      ${userLine}
      <p class="exam-review-line"><span>${item.type === 'test' ? 'Правильный ответ' : 'Эталон'}:</span> <strong>${examEscape(answerText)}</strong></p>
      ${item.explanation ? `<p class="exam-explanation">${examEscape(item.explanation)}</p>` : ''}
      ${item.source ? `<p class="exam-source">Источник: ${examEscape(item.source)}</p>` : ''}
      ${selfControls}
    </div>
  </details>`;
}

function examResultHtml(attempt) {
  const score = attemptScore(attempt);
  const deck = getExamDeck(attempt.deckId);
  const wrongIds = Array.from(new Set(
    attempt.items.filter(item => !itemIsCorrect(item)).map(item => item.cardId)
  ));
  const retryWrongAvailable = wrongIds.length > 0 && !!deck
    && wrongIds.some(cardId => deck.cards.some(card => card.id === cardId));
  const percentClass = score.percent >= 70 ? 'good' : (score.percent >= 50 ? 'mid' : 'bad');
  return `<div class="exam-head"><h2>${attempt.expired ? 'Время вышло' : 'Экзамен завершён'}</h2></div>
  <div class="panel exam-result-panel" id="examResult">
    <p class="exam-result-deck muted">${examEscape(attempt.deckTitle)} · ${examFormatDateTime(attempt.startedAt)}</p>
    <div class="exam-score-line">
      <strong class="exam-score">${score.correct} / ${score.total}</strong>
      <span class="exam-percent ${percentClass}">${score.percent}%</span>
    </div>
    <p class="muted small-text">Верно: ${score.correct} · Ошибок: ${score.wrong} · Время: ${examFormatClock(Math.max(0, attempt.finishedAt - attempt.startedAt))}</p>
    <div class="exam-result-actions">
      ${retryWrongAvailable ? `<button type="button" class="btn primary block" data-exam-action="retry-wrong" data-attempt-id="${examEscape(attempt.id)}">Повторить ошибки (${wrongIds.length})</button>` : ''}
      <button type="button" class="btn ${retryWrongAvailable ? 'secondary' : 'primary'} block" data-exam-action="retry-all" data-attempt-id="${examEscape(attempt.id)}">Пройти ещё раз</button>
      <button type="button" class="btn ghost block" data-exam-action="exit-result">Готово</button>
    </div>
  </div>
  <h3 class="exam-review-title">Разбор ответов</h3>
  <div class="exam-review">
    ${attempt.items.map((item, index) => examReviewItemHtml(attempt, item, index)).join('')}
  </div>`;
}

function examEmptyTrainingHtml() {
  return `<div class="empty-state compact">
    <div class="empty-icon" aria-hidden="true">?</div>
    <h2>Нет колоды</h2>
    <p>Загрузите JSON-колоду или верните демо-наборы, чтобы начать обучение и экзамены.</p>
    <button type="button" class="btn primary" data-exam-action="go-decks">К колодам</button>
  </div>`;
}

function renderExamTraining() {
  const host = $('#examTraining');
  if (!host) return;
  const deck = getActiveExamDeck();
  if (examUi.learning && (!deck || examUi.learning.deckId !== deck.id)) examUi.learning = null;
  if (!examDecks.length || !deck) {
    examUi.learning = null;
    examUi.examActiveId = null;
    examUi.resultAttemptId = null;
    stopExamTicker();
    host.innerHTML = examEmptyTrainingHtml();
    return;
  }
  if (examUi.resultAttemptId) {
    const attempt = examAttempts.find(item => item.id === examUi.resultAttemptId && item.status === 'finished');
    if (attempt) {
      stopExamTicker();
      host.innerHTML = examResultHtml(attempt);
      return;
    }
    examUi.resultAttemptId = null;
  }
  if (examUi.learning) {
    stopExamTicker();
    host.innerHTML = examLearningHtml(deck, examUi.learning);
    return;
  }
  if (examUi.examActiveId) {
    const attempt = examAttempts.find(item => item.id === examUi.examActiveId && item.status === 'in_progress' && item.deckId === deck.id);
    if (attempt) {
      if (Date.now() >= attempt.endAt) {
        finishExamAttempt(attempt, true);
        return;
      }
      host.innerHTML = examAttemptHtml(deck, attempt);
      syncExamTicker();
      return;
    }
    examUi.examActiveId = null;
  }
  const pending = getInProgressAttempt(deck.id);
  if (pending) {
    if (Date.now() >= pending.endAt) {
      finishExamAttempt(pending, true);
      return;
    }
    stopExamTicker();
    host.innerHTML = examContinueHtml(deck, pending);
    return;
  }
  stopExamTicker();
  host.innerHTML = examIdleHtml(deck);
}

/* ===== Отрисовка: колоды ===== */
function examDeckCardHtml(deck) {
  const active = deck.id === examSettings.activeDeckId;
  const progress = examProgress.get(deck.id) || { deckId: deck.id, cards: {}, updatedAt: 0 };
  const counts = countExamDeckTypes(deck);
  const learned = deck.cards.filter(card => isExamLearnedEntry(progress.cards[card.id])).length;
  const difficult = getExamDifficultCardIds(deck, progress).length;
  const maxCount = Math.min(200, deck.cards.length);
  return `<div class="panel exam-deck-card${active ? ' active' : ''}" data-deck-id="${examEscape(deck.id)}">
    <div class="exam-deck-head">
      <div class="exam-deck-titles">
        <strong class="exam-deck-title">${examEscape(deck.title)}</strong>
        <span class="exam-deck-id muted">id: ${examEscape(deck.id)}</span>
      </div>
      ${active ? '<span class="exam-chip active-chip">Активная</span>' : ''}
    </div>
    ${deck.description ? `<p class="exam-deck-desc muted">${examEscape(deck.description)}</p>` : ''}
    <div class="exam-deck-stats">
      ${counts.ticket ? `<span class="exam-chip ticket">Билеты · ${counts.ticket}</span>` : ''}
      ${counts.test ? `<span class="exam-chip test">Тесты · ${counts.test}</span>` : ''}
      ${counts.practice ? `<span class="exam-chip practice">Практика · ${counts.practice}</span>` : ''}
    </div>
    <p class="exam-deck-progress muted small-text">Изучено ${learned} из ${deck.cards.length}${difficult ? ` · сложных: ${difficult}` : ''}</p>
    <div class="exam-settings-row">
      <label class="exam-setting-field">Вопросов в экзамене
        <input type="number" inputmode="numeric" min="1" max="${maxCount}" step="1" value="${deck.settings.examCount}" data-exam-setting="examCount" aria-label="Количество вопросов в экзамене">
      </label>
      <label class="exam-setting-field">Минут на экзамен
        <input type="number" inputmode="numeric" min="1" max="300" step="1" value="${deck.settings.examMinutes}" data-exam-setting="examMinutes" aria-label="Длительность экзамена в минутах">
      </label>
      <button type="button" class="btn small secondary" data-exam-action="save-deck-settings" data-deck-id="${examEscape(deck.id)}">Сохранить</button>
    </div>
    <div class="exam-deck-actions">
      ${active ? '' : `<button type="button" class="btn small secondary" data-exam-action="select-deck" data-deck-id="${examEscape(deck.id)}">Выбрать</button>`}
      <button type="button" class="btn small primary" data-exam-action="train-deck" data-deck-id="${examEscape(deck.id)}">Тренировка</button>
      <button type="button" class="btn small danger-outline" data-exam-action="delete-deck" data-deck-id="${examEscape(deck.id)}">Удалить</button>
    </div>
  </div>`;
}

function renderExamDecks() {
  const host = $('#examDecks');
  if (!host) return;
  const tools = `<div class="exam-deck-tools">
    <button type="button" class="btn primary" data-exam-action="import-deck">Загрузить колоду (.json)</button>
    <button type="button" class="btn secondary" data-exam-action="download-template">Скачать JSON-шаблон</button>
    <button type="button" class="btn secondary" data-exam-action="restore-demos">Вернуть демо-наборы</button>
  </div>`;
  if (!examDecks.length) {
    host.innerHTML = `<div class="exam-head"><div><h2>Колоды</h2><p class="muted small-text">Одна колода — один JSON-файл. Активная колода используется в разделе «Тренировка».</p></div></div>
    ${tools}
    <div class="empty-state compact">
      <div class="empty-icon" aria-hidden="true">☰</div>
      <h2>Колод пока нет</h2>
      <p>Загрузите свою колоду из JSON-файла или верните встроенные демо-наборы.</p>
      <button type="button" class="btn primary" data-exam-action="restore-demos">Вернуть демо-наборы</button>
    </div>`;
    return;
  }
  host.innerHTML = `<div class="exam-head"><div><h2>Колоды</h2><p class="muted small-text">Одна колода — один JSON-файл. Активная колода используется в разделе «Тренировка».</p></div></div>
  ${tools}
  <div class="exam-deck-list">${examDecks.map(examDeckCardHtml).join('')}</div>`;
}

/* ===== Отрисовка: статистика ===== */
function examStatsDeckHtml(deck) {
  const progress = examProgress.get(deck.id) || { deckId: deck.id, cards: {}, updatedAt: 0 };
  const total = deck.cards.length;
  const learned = deck.cards.filter(card => isExamLearnedEntry(progress.cards[card.id])).length;
  const difficultIds = new Set(getExamDifficultCardIds(deck, progress));
  const difficultCards = deck.cards.filter(card => difficultIds.has(card.id));
  const finished = examAttempts
    .filter(attempt => attempt.deckId === deck.id && attempt.status === 'finished')
    .sort((a, b) => (b.finishedAt || 0) - (a.finishedAt || 0));
  const scores = finished.map(attempt => attemptScore(attempt).percent);
  const average = scores.length ? Math.round(scores.reduce((sum, value) => sum + value, 0) / scores.length) : null;
  const best = scores.length ? Math.max(...scores) : null;
  const active = deck.id === examSettings.activeDeckId;
  const inProgress = getInProgressAttempt(deck.id);
  const learnedPercent = total ? Math.round((learned / total) * 100) : 0;
  const difficultHtml = difficultCards.length
    ? `<ul class="exam-difficult-list">${difficultCards.slice(0, 6).map(card => {
      const entry = progress.cards[card.id] || {};
      const meta = [];
      if (entry.wrong) meta.push(`ошибок: ${entry.wrong}`);
      if (entry.rating) meta.push(RATING_LABELS[entry.rating]);
      return `<li><span class="exam-difficult-q">${examEscape(card.question.slice(0, 90))}${card.question.length > 90 ? '…' : ''}</span>${examTypeChip(card.type)}${meta.length ? `<span class="exam-difficult-meta muted">${examEscape(meta.join(' · '))}</span>` : ''}</li>`;
    }).join('')}${difficultCards.length > 6 ? `<li class="muted">и ещё ${difficultCards.length - 6}…</li>` : ''}</ul>`
    : '<p class="muted small-text">Сложных карточек и ошибок пока нет.</p>';
  const historyHtml = finished.length
    ? finished.slice(0, 5).map(attempt => {
      const score = attemptScore(attempt);
      return `<li class="exam-history-item">
        <div class="exam-history-main">
          <span class="exam-history-date">${examFormatDateTime(attempt.finishedAt)}</span>
          <span class="exam-history-score"><strong>${score.correct}/${score.total}</strong> · ${score.percent}%</span>
          <span class="muted small-text">${examFormatClock(Math.max(0, attempt.finishedAt - attempt.startedAt))}</span>
        </div>
        <button type="button" class="btn small secondary" data-exam-action="open-attempt" data-attempt-id="${examEscape(attempt.id)}">Разбор</button>
      </li>`;
    }).join('')
    : '<li class="exam-history-empty muted">Экзамены ещё не проходились.</li>';
  return `<div class="panel exam-stats-card${active ? ' active' : ''}" data-deck-id="${examEscape(deck.id)}">
    <div class="exam-deck-head">
      <div class="exam-deck-titles">
        <strong class="exam-deck-title">${examEscape(deck.title)}</strong>
        ${inProgress ? '<span class="exam-chip in-progress-chip">Есть незавершённый экзамен</span>' : ''}
      </div>
      ${active ? '<span class="exam-chip active-chip">Активная</span>' : ''}
    </div>
    <div class="exam-progress-line">
      <span>Обучение: <strong>${learned} из ${total}</strong> (${learnedPercent}%)</span>
      <span>Сложных: <strong>${difficultCards.length}</strong></span>
    </div>
    <div class="exam-progress-bar"><span style="width:${learnedPercent}%"></span></div>
    <div class="study-stats exam-stats-grid">
      <div><span>Экзаменов</span><strong>${finished.length}</strong></div>
      <div><span>Средний</span><strong>${average === null ? '—' : `${average}%`}</strong></div>
      <div><span>Лучший</span><strong>${best === null ? '—' : `${best}%`}</strong></div>
    </div>
    <div class="exam-stats-section">
      <div class="exam-stats-subhead">
        <strong>Ошибки и сложные</strong>
        ${difficultCards.length ? `<button type="button" class="btn small secondary" data-exam-action="start-difficult" data-deck-id="${examEscape(deck.id)}">Повторить (${difficultCards.length})</button>` : ''}
      </div>
      ${difficultHtml}
    </div>
    <div class="exam-stats-section">
      <div class="exam-stats-subhead">
        <strong>История экзаменов</strong>
        <span class="muted small-text">${finished.length ? `всего: ${finished.length}` : ''}</span>
      </div>
      <ul class="exam-history-list">${historyHtml}</ul>
    </div>
  </div>`;
}

function renderExamStats() {
  const host = $('#examStats');
  if (!host) return;
  if (!examDecks.length) {
    host.innerHTML = `<div class="empty-state compact">
      <div class="empty-icon" aria-hidden="true">≋</div>
      <h2>Статистика появится после колод</h2>
      <p>Добавьте колоду или верните демо-наборы — здесь появятся прогресс обучения, результаты экзаменов и ошибки.</p>
      <button type="button" class="btn primary" data-exam-action="go-decks">К колодам</button>
    </div>`;
    return;
  }
  host.innerHTML = `<div class="exam-head"><div><h2>Статистика</h2><p class="muted small-text">Прогресс обучения, результаты экзаменов и ошибки по колодам.</p></div></div>
  <div class="exam-stats-list">${examDecks.map(examStatsDeckHtml).join('')}</div>`;
}

function renderAllExams() {
  renderExamTraining();
  renderExamDecks();
  renderExamStats();
}

/* ===== События ===== */
function initExamsEvents() {
  const view = $('#view-exams');
  if (!view) return;
  view.addEventListener('click', handleExamClick);
  view.addEventListener('keydown', event => {
    if (event.key !== 'Enter') return;
    const target = event.target instanceof Element ? event.target.closest('[data-exam-setting]') : null;
    if (!target) return;
    const card = target.closest('.exam-deck-card');
    if (!card) return;
    event.preventDefault();
    saveExamDeckSettings(card.dataset.deckId);
  });
  const input = $('#examDeckInput');
  if (input) {
    input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      input.value = '';
      if (file) await importExamDeckFile(file);
    });
  }
}

function examCurrentAttemptFromTarget(target) {
  const id = target && target.dataset ? target.dataset.attemptId : '';
  if (id) {
    return examAttempts.find(attempt => attempt.id === id && attempt.status === 'in_progress') || null;
  }
  return getActiveExamAttempt();
}

function handleExamClick(event) {
  if (!(event.target instanceof Element)) return;
  const target = event.target.closest('[data-exam-action]');
  if (!target || target.disabled) return;
  const action = target.dataset.examAction;
  const activeDeck = getActiveExamDeck();

  switch (action) {
    case 'go-decks': {
      event.preventDefault();
      PG.navigate('exams', 'decks');
      return;
    }
    case 'start-exam': {
      event.preventDefault();
      startExamAttempt(activeDeck);
      return;
    }
    case 'start-learning': {
      event.preventDefault();
      if (activeDeck) startExamLearning(activeDeck.id, 'all');
      return;
    }
    case 'start-difficult': {
      event.preventDefault();
      const deck = getExamDeck(target.dataset.deckId) || activeDeck;
      if (!deck) return;
      selectExamDeck(deck.id, { silent: true, render: false });
      if (!startExamLearning(deck.id, 'difficult')) return;
      if (PG.currentModule === 'exams' && PG.currentView === 'training') {
        renderAllExams();
      } else {
        PG.navigate('exams', 'training');
      }
      return;
    }
    case 'resume-exam': {
      event.preventDefault();
      const attempt = examCurrentAttemptFromTarget(target) || (activeDeck ? getInProgressAttempt(activeDeck.id) : null);
      if (!attempt) {
        renderAllExams();
        return;
      }
      if (Date.now() >= attempt.endAt) {
        finishExamAttempt(attempt, true);
        return;
      }
      examUi.examActiveId = attempt.id;
      examUi.resultAttemptId = null;
      examUi.learning = null;
      afterExamDataChanged();
      return;
    }
    case 'restart-exam': {
      event.preventDefault();
      const attempt = examCurrentAttemptFromTarget(target);
      if (!activeDeck) return;
      openConfirm(
        'Начать экзамен заново?',
        'Текущая незавершённая попытка будет удалена, вопросы выберутся заново.',
        'Начать заново',
        () => {
          discardInProgressAttempts(activeDeck.id);
          if (attempt) {
            examAttempts = examAttempts.filter(item => item.id !== attempt.id);
            deleteExamAttemptRecord(attempt.id);
          }
          examUi.examActiveId = null;
          examUi.resultAttemptId = null;
          startExamAttempt(activeDeck);
        },
        false
      );
      return;
    }
    case 'exit-learning': {
      event.preventDefault();
      examUi.learning = null;
      afterExamDataChanged();
      return;
    }
    case 'learn-option': {
      event.preventDefault();
      const session = examUi.learning;
      if (!session || session.revealed) return;
      const option = Number(target.dataset.option);
      if (!Number.isInteger(option) || option < 1) return;
      session.selected = option;
      renderExamTraining();
      return;
    }
    case 'learn-reveal': {
      event.preventDefault();
      const session = examUi.learning;
      if (!session || session.revealed) return;
      session.revealed = true;
      renderExamTraining();
      return;
    }
    case 'learn-rate': {
      event.preventDefault();
      rateExamLearning(target.dataset.rating);
      return;
    }
    case 'exam-option': {
      event.preventDefault();
      const attempt = getActiveExamAttempt();
      if (!attempt) return;
      const item = attempt.items[clamp(attempt.currentIndex, 0, attempt.items.length - 1)];
      if (!item || item.type !== 'test' || item.autoCorrect !== null) return;
      const option = Number(target.dataset.option);
      if (!Number.isInteger(option) || option < 1 || option > item.options.length) return;
      item.userAnswer = option;
      attempt.updatedAt = Date.now();
      persistExamAttempt(attempt);
      renderExamTraining();
      return;
    }
    case 'exam-answer': {
      event.preventDefault();
      const attempt = getActiveExamAttempt();
      if (!attempt) return;
      const item = attempt.items[clamp(attempt.currentIndex, 0, attempt.items.length - 1)];
      if (!item || item.type !== 'test' || item.autoCorrect !== null) return;
      if (!item.userAnswer) {
        toast('Выберите вариант ответа', 'info', 2400);
        return;
      }
      item.autoCorrect = item.userAnswer === item.correct;
      item.revealed = true;
      item.answeredAt = Date.now();
      attempt.updatedAt = Date.now();
      persistExamAttempt(attempt);
      renderExamTraining();
      return;
    }
    case 'exam-reveal': {
      event.preventDefault();
      const attempt = getActiveExamAttempt();
      if (!attempt) return;
      const item = attempt.items[clamp(attempt.currentIndex, 0, attempt.items.length - 1)];
      if (!item || item.type === 'test' || item.revealed) return;
      item.revealed = true;
      attempt.updatedAt = Date.now();
      persistExamAttempt(attempt);
      renderExamTraining();
      return;
    }
    case 'exam-self': {
      event.preventDefault();
      const attempt = getActiveExamAttempt();
      if (!attempt) return;
      const item = attempt.items[clamp(attempt.currentIndex, 0, attempt.items.length - 1)];
      if (!item || item.type === 'test') return;
      item.revealed = true;
      item.selfCounted = target.dataset.value === '1';
      item.answeredAt = Date.now();
      attempt.updatedAt = Date.now();
      persistExamAttempt(attempt);
      renderExamTraining();
      return;
    }
    case 'exam-prev': {
      event.preventDefault();
      const attempt = getActiveExamAttempt();
      if (!attempt || attempt.currentIndex <= 0) return;
      attempt.currentIndex = Math.max(0, attempt.currentIndex - 1);
      attempt.updatedAt = Date.now();
      persistExamAttempt(attempt);
      renderExamTraining();
      return;
    }
    case 'exam-next': {
      event.preventDefault();
      const attempt = getActiveExamAttempt();
      if (!attempt) return;
      const index = clamp(attempt.currentIndex, 0, attempt.items.length - 1);
      const item = attempt.items[index];
      if (!itemIsAnswered(item)) {
        toast('Сначала ответьте на вопрос', 'info', 2400);
        return;
      }
      if (Date.now() >= attempt.endAt) {
        finishExamAttempt(attempt, true);
        return;
      }
      if (index >= attempt.items.length - 1) {
        finishExamAttempt(attempt, false);
        return;
      }
      attempt.currentIndex = index + 1;
      attempt.updatedAt = Date.now();
      persistExamAttempt(attempt);
      renderExamTraining();
      window.scrollTo({ top: 0, behavior: 'auto' });
      return;
    }
    case 'exam-finish': {
      event.preventDefault();
      const attempt = getActiveExamAttempt();
      if (!attempt) return;
      const score = attemptScore(attempt);
      const message = score.unanswered > 0
        ? `Без ответа осталось вопросов: ${score.unanswered}. Они будут засчитаны как ошибки.`
        : 'Все вопросы отвечены. Результат сохранится в статистике.';
      openConfirm('Завершить экзамен?', message, 'Завершить', () => finishExamAttempt(attempt, false), false);
      return;
    }
    case 'result-self': {
      event.preventDefault();
      toggleAttemptSelf(target.dataset.attemptId, Number(target.dataset.index), target.dataset.value === '1');
      return;
    }
    case 'retry-wrong': {
      event.preventDefault();
      retryWrongExam(target.dataset.attemptId);
      return;
    }
    case 'retry-all': {
      event.preventDefault();
      const attempt = examAttempts.find(item => item.id === target.dataset.attemptId);
      const deck = attempt ? getExamDeck(attempt.deckId) : activeDeck;
      if (deck) startExamAttempt(deck);
      return;
    }
    case 'exit-result': {
      event.preventDefault();
      examUi.resultAttemptId = null;
      afterExamDataChanged();
      return;
    }
    case 'show-result': {
      event.preventDefault();
      const attempt = examAttempts.find(item => item.id === target.dataset.attemptId && item.status === 'finished');
      if (!attempt) return;
      examUi.resultAttemptId = attempt.id;
      renderAllExams();
      return;
    }
    case 'import-deck': {
      event.preventDefault();
      const input = $('#examDeckInput');
      if (input) input.click();
      return;
    }
    case 'download-template': {
      event.preventDefault();
      downloadExamDeckTemplate();
      return;
    }
    case 'restore-demos': {
      event.preventDefault();
      openConfirm(
        'Вернуть демо-наборы?',
        'Демо-колоды «IELTS mini» и «Сессия: билеты и практика» будут добавлены или восстановлены. Остальные колоды не изменятся.',
        'Вернуть',
        () => restoreExamDemoDecks(),
        false
      );
      return;
    }
    case 'select-deck': {
      event.preventDefault();
      selectExamDeck(target.dataset.deckId);
      return;
    }
    case 'train-deck': {
      event.preventDefault();
      const deck = getExamDeck(target.dataset.deckId);
      if (!deck) return;
      selectExamDeck(deck.id, { silent: true, render: false });
      PG.navigate('exams', 'training');
      return;
    }
    case 'delete-deck': {
      event.preventDefault();
      const deck = getExamDeck(target.dataset.deckId);
      if (!deck) return;
      openConfirm(
        'Удалить колоду?',
        `Колода «${deck.title}» и её прогресс/история экзаменов будут удалены. Демо-наборы можно вернуть кнопкой «Вернуть демо-наборы».`,
        'Удалить',
        () => deleteExamDeck(deck.id),
        true
      );
      return;
    }
    case 'save-deck-settings': {
      event.preventDefault();
      saveExamDeckSettings(target.dataset.deckId);
      return;
    }
    case 'open-attempt': {
      event.preventDefault();
      const attempt = examAttempts.find(item => item.id === target.dataset.attemptId && item.status === 'finished');
      if (!attempt) return;
      if (examSettings.activeDeckId !== attempt.deckId && getExamDeck(attempt.deckId)) {
        examSettings.activeDeckId = attempt.deckId;
        saveExamSettings();
        if (examUi.learning && examUi.learning.deckId !== attempt.deckId) examUi.learning = null;
      }
      PG.navigate('exams', 'training');
      examUi.resultAttemptId = attempt.id;
      renderAllExams();
      return;
    }
    default:
      return;
  }
}

/* ===== Резервные копии ===== */
function normalizeExamsBackupExport(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  if (data.exams && typeof data.exams === 'object' && !Array.isArray(data.exams)) {
    return normalizeExamsBackup(data.exams);
  }
  return normalizeExamsBackup(data);
}

async function applyExamsBackup(data, mode = 'merge') {
  if (!data || data.hasExamsDomain !== true || !data.exams) return { applied: false };
  if (!examLoaded && examLoadingPromise) await examLoadingPromise;
  const incoming = normalizeExamsBackupExport(data.exams);
  if (!incoming) return { applied: false };
  if (mode === 'replace') {
    examDecks = incoming.decks.map(examClone);
    examProgress = new Map();
    const incomingProgress = new Map((incoming.progress || []).map(item => [item.deckId, examClone(item)]));
    for (const deck of examDecks) {
      examProgress.set(deck.id, incomingProgress.get(deck.id) || { deckId: deck.id, cards: {}, updatedAt: 0 });
    }
    const deckIds = new Set(examDecks.map(deck => deck.id));
    examAttempts = incoming.attempts
      .filter(attempt => deckIds.has(attempt.deckId))
      .map(examClone)
      .sort((a, b) => a.startedAt - b.startedAt);
    examSettings.activeDeckId = incoming.activeDeckId && deckIds.has(incoming.activeDeckId)
      ? incoming.activeDeckId
      : (examDecks[0] ? examDecks[0].id : null);
    examSettings.seeded = true;
    saveExamSettings();
    examUi.learning = null;
    examUi.examActiveId = null;
    examUi.resultAttemptId = null;
    stopExamTicker();
    sanitizeExamState();
    await examIdbReplaceAll({
      decks: examDecks,
      progress: Array.from(examProgress.values()),
      attempts: examAttempts
    });
    afterExamDataChanged();
    return { applied: true, mode: 'replace', decks: examDecks.length, attempts: examAttempts.length };
  }

  const incomingDecks = incoming.decks || [];
  const incomingProgressMap = new Map((incoming.progress || []).map(item => [item.deckId, item]));
  let added = 0;
  let updated = 0;
  for (const incomingDeck of incomingDecks) {
    const deck = examClone(incomingDeck);
    const index = examDecks.findIndex(item => item.id === deck.id);
    const incomingProgress = incomingProgressMap.get(deck.id) || null;
    const incomingUpdated = incomingProgress ? (incomingProgress.updatedAt || 0) : 0;
    if (index < 0) {
      examDecks.push(deck);
      examProgress.set(deck.id, incomingProgress ? examClone(incomingProgress) : { deckId: deck.id, cards: {}, updatedAt: incomingUpdated });
      added += 1;
      continue;
    }
    const localProgress = examProgress.get(deck.id) || null;
    const localUpdated = localProgress ? (localProgress.updatedAt || 0) : 0;
    const differs = JSON.stringify(examDecks[index]) !== JSON.stringify(deck);
    const shouldUseIncoming = incomingUpdated > localUpdated
      || (incomingUpdated === localUpdated && differs && localUpdated === 0);
    if (shouldUseIncoming) {
      examDecks[index] = deck;
      updated += 1;
    }
  }

  for (const deck of examDecks) {
    const local = ensureExamProgress(deck.id);
    const incomingProgress = incomingProgressMap.get(deck.id);
    if (!incomingProgress) continue;
    const cardIds = new Set(deck.cards.map(card => card.id));
    for (const [cardIdRaw, entryRaw] of Object.entries(incomingProgress.cards || {})) {
      if (!cardIds.has(cardIdRaw)) continue;
      const entry = normalizeExamProgressEntry(entryRaw);
      if (!entry) continue;
      const current = local.cards[cardIdRaw];
      if (!current || entry.updatedAt > (current.updatedAt || 0)) {
        local.cards[cardIdRaw] = entry;
      }
    }
    local.updatedAt = Math.max(local.updatedAt || 0, incomingProgress.updatedAt || 0);
  }

  const existingAttempts = new Map(examAttempts.map(attempt => [attempt.id, attempt]));
  const deckIds = new Set(examDecks.map(deck => deck.id));
  let attemptsAdded = 0;
  let attemptsUpdated = 0;
  for (const rawAttempt of incoming.attempts || []) {
    const incomingAttempt = normalizeExamAttempt(rawAttempt);
    if (!incomingAttempt || !deckIds.has(incomingAttempt.deckId)) continue;
    const local = existingAttempts.get(incomingAttempt.id);
    if (!local) {
      examAttempts.push(incomingAttempt);
      existingAttempts.set(incomingAttempt.id, incomingAttempt);
      attemptsAdded += 1;
      continue;
    }
    const rank = item => (item.status === 'finished' ? 2 : 1);
    let winner = local;
    if (rank(incomingAttempt) > rank(local)) winner = incomingAttempt;
    else if (rank(incomingAttempt) === rank(local)
      && (incomingAttempt.updatedAt || incomingAttempt.finishedAt || 0) > (local.updatedAt || local.finishedAt || 0)) {
      winner = incomingAttempt;
    }
    if (winner === incomingAttempt) {
      const listIndex = examAttempts.indexOf(local);
      if (listIndex >= 0) examAttempts[listIndex] = incomingAttempt;
      existingAttempts.set(incomingAttempt.id, incomingAttempt);
      attemptsUpdated += 1;
    }
  }
  examAttempts.sort((a, b) => a.startedAt - b.startedAt);

  if (!examSettings.activeDeckId || !examDecks.some(deck => deck.id === examSettings.activeDeckId)) {
    const incomingActive = incoming.activeDeckId && examDecks.some(deck => deck.id === incoming.activeDeckId)
      ? incoming.activeDeckId
      : null;
    examSettings.activeDeckId = incomingActive || (examDecks[0] ? examDecks[0].id : null);
  }
  if (examUi.learning && examUi.learning.deckId !== examSettings.activeDeckId) examUi.learning = null;
  examSettings.seeded = true;
  saveExamSettings();
  sanitizeExamState();
  if (examUi.examActiveId && !examAttempts.some(attempt => attempt.id === examUi.examActiveId && attempt.status === 'in_progress')) {
    examUi.examActiveId = null;
    stopExamTicker();
  }
  await examIdbReplaceAll({
    decks: examDecks,
    progress: Array.from(examProgress.values()),
    attempts: examAttempts
  });
  afterExamDataChanged();
  return {
    applied: true,
    mode: 'merge',
    decks: examDecks.length,
    added,
    updated,
    attemptsAdded,
    attemptsUpdated
  };
}

/* ===== Контракт модуля ===== */
function examModuleBadge() {
  const deck = getActiveExamDeck();
  if (!deck) return 'Нет колоды';
  return `${deck.title} · ${examTaskCount(deck.cards.length)}`;
}

PG.registerModule({
  id: 'exams',
  title: 'Экзамены',
  icon: '?',
  tabs: [
    { id: 'training', label: 'Тренировка', icon: '▣' },
    { id: 'decks', label: 'Колоды', icon: '☰' },
    { id: 'stats', label: 'Статистика', icon: '≋' }
  ],
  getBadge() {
    return examModuleBadge();
  },
  hasData() {
    return examDecks.length > 0;
  },
  refresh() {
    renderAllExams();
    if (typeof PG.refreshBadges === 'function') PG.refreshBadges();
  },
  getBackupData() {
    const progressList = examDecks.map(deck => {
      const progress = examProgress.get(deck.id);
      return progress ? examClone(progress) : { deckId: deck.id, cards: {}, updatedAt: 0 };
    });
    return {
      version: 1,
      activeDeckId: examSettings.activeDeckId || null,
      decks: examDecks.map(examClone),
      progress: progressList,
      attempts: examAttempts.map(examClone)
    };
  },
  applyBackup(data, mode = 'merge') {
    return applyExamsBackup(data, mode);
  },
  onShow(tabId) {
    if (tabId === 'training') {
      examUi.examActiveId = null;
      examUi.resultAttemptId = null;
      stopExamTicker();
      const deck = getActiveExamDeck();
      if (deck) {
        const pending = getInProgressAttempt(deck.id);
        if (pending && Date.now() >= pending.endAt) finishExamAttempt(pending, true);
      }
      renderAllExams();
    } else {
      if (tabId === 'decks') renderExamDecks();
      else if (tabId === 'stats') renderExamStats();
      if (tabId !== 'training') stopExamTicker();
    }
  }
});
