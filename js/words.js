'use strict';

/* Poglyad · Модуль «Слова»: SRS, тренировка, аудио, список и редактор карточек */

/* ===== Аудио и озвучивание ===== */
function hasCustomAudio(cardOrId) {
  const id = cardOrId && typeof cardOrId === 'object' ? cardOrId.id : cardOrId;
  return id !== null && id !== undefined && audioCardIds.has(String(id));
}

function canUseAnyAudio() {
  return speechSupported || audioCardIds.size > 0;
}

function canPlayCard(card) {
  return !!card && (speechSupported || hasCustomAudio(card));
}

function preloadAudioForCard(card) {
  if (!card || !hasCustomAudio(card)) return;
  const key = String(card.id);
  if (audioRecordCache.has(key)) return;
  getAudioRecord(key).catch(() => {});
}

function pickEnglishVoice(voices) {
  let best = null;
  let bestScore = -Infinity;
  for (const voice of Array.isArray(voices) ? voices : []) {
    if (!voice) continue;
    const lang = String(voice.lang || '').replace('_', '-').toLowerCase();
    if (!lang.startsWith('en')) continue;
    const name = String(voice.name || '');
    let score = 0;
    if (lang === 'en-us' || lang === 'en-gb') score += 30;
    else score += 10;
    if (voice.localService) score += 12;
    if (voice.default) score += 4;
    if (/google (us|uk) english/i.test(name)) score += 18;
    if (/(samantha|daniel|karen|moira|tessa|alex|serena)/i.test(name)) score += 16;
    if (/microsoft/i.test(name) && /(aria|jenny|guy|zira|david|mark|hazel|sarah|natural)/i.test(name)) score += 14;
    if (/enhanced|premium|natural/i.test(name)) score += 8;
    if (score > bestScore) {
      bestScore = score;
      best = voice;
    }
  }
  return best;
}

function refreshSpeechVoices() {
  if (!speechSupported) return;
  try {
    speechVoices = window.speechSynthesis.getVoices() || [];
  } catch {
    speechVoices = [];
  }
  preferredVoice = pickEnglishVoice(speechVoices);
}

function stopSpeaking() {
  if (!speechSupported) return;
  try {
    window.speechSynthesis.cancel();
  } catch { /* ignore */ }
}

function speakWord(text) {
  const value = String(text == null ? '' : text).trim();
  if (!value || !speechSupported) return false;
  try {
    const synth = window.speechSynthesis;
    synth.cancel();
    if (!preferredVoice) refreshSpeechVoices();
    if (synth.paused) synth.resume();
    const utterance = new SpeechSynthesisUtterance(value);
    if (preferredVoice) {
      utterance.voice = preferredVoice;
      utterance.lang = preferredVoice.lang || 'en-US';
    } else {
      utterance.lang = 'en-US';
    }
    utterance.rate = SPEECH_RATE;
    utterance.pitch = 1;
    utterance.volume = 1;
    synth.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

function updateAudioPreviewButton() {
  const button = $('#audioPreviewBtn');
  if (!button) return;
  button.textContent = audioPreviewPlaying ? '■ Остановить' : '▶ Прослушать';
}

function stopAudioElement() {
  const cleanup = currentAudioCleanup;
  currentAudioCleanup = null;
  if (cleanup) {
    cleanup();
    return;
  }
  if (currentAudioEl) {
    try {
      currentAudioEl.pause();
      currentAudioEl.removeAttribute('src');
    } catch { /* ignore */ }
    currentAudioEl = null;
  }
  if (currentAudioUrl) {
    try { URL.revokeObjectURL(currentAudioUrl); } catch { /* ignore */ }
    currentAudioUrl = null;
  }
  if (audioPreviewPlaying) {
    audioPreviewPlaying = false;
    updateAudioPreviewButton();
  }
}

function stopPlayback() {
  playToken += 1;
  stopSpeaking();
  stopAudioElement();
}

function playBlobRange(blob, startMs, endMs, token, isPreview = false) {
  return new Promise(resolve => {
    if (!blob || token !== playToken) {
      resolve(false);
      return;
    }
    let startResolved = false;
    let finished = false;
    let el = null;
    let url = null;
    let checkTimer = null;
    let endTimer = null;
    const resolveStart = value => {
      if (!startResolved) {
        startResolved = true;
        resolve(value);
      }
    };
    const cleanup = () => {
      if (finished) {
        resolveStart(false);
        return;
      }
      finished = true;
      if (checkTimer) clearInterval(checkTimer);
      if (endTimer) clearTimeout(endTimer);
      if (el) {
        el.onended = null;
        el.onerror = null;
        try {
          el.pause();
          el.removeAttribute('src');
          el.load();
        } catch { /* ignore */ }
      }
      if (currentAudioEl === el) currentAudioEl = null;
      if (currentAudioUrl === url) currentAudioUrl = null;
      if (currentAudioCleanup === cleanup) currentAudioCleanup = null;
      if (url) {
        try { URL.revokeObjectURL(url); } catch { /* ignore */ }
      }
      audioPreviewPlaying = false;
      updateAudioPreviewButton();
      resolveStart(false);
    };
    try {
      url = URL.createObjectURL(blob);
      el = new Audio();
      el.preload = 'auto';
      el.src = url;
      currentAudioEl = el;
      currentAudioUrl = url;
      currentAudioCleanup = cleanup;
      const startSec = Math.max(0, (Number(startMs) || 0) / 1000);
      const endSec = Math.max(0, (Number(endMs) || 0) / 1000);
      const applyStart = () => {
        if (startSec <= 0) return;
        try {
          if (!Number.isFinite(el.duration) || startSec < el.duration) el.currentTime = startSec;
        } catch { /* ignore */ }
      };
      el.addEventListener('loadedmetadata', applyStart);
      el.addEventListener('ended', cleanup);
      el.addEventListener('error', cleanup);
      if (isPreview) {
        audioPreviewPlaying = true;
        updateAudioPreviewButton();
      }
      checkTimer = setInterval(() => {
        if (token !== playToken) {
          cleanup();
          return;
        }
        if (endSec > 0 && el.currentTime >= endSec - 0.03) cleanup();
      }, 80);
      const playPromise = el.play();
      if (!playPromise || typeof playPromise.then !== 'function') {
        applyStart();
        resolveStart(true);
        return;
      }
      playPromise.then(() => {
        if (token !== playToken || finished) {
          cleanup();
          return;
        }
        applyStart();
        resolveStart(true);
        if (endSec > 0) {
          const durationMs = Math.max(100, (endSec - startSec) * 1000);
          endTimer = window.setTimeout(() => {
            if (!finished && token === playToken) cleanup();
          }, durationMs + 150);
        }
      }).catch(() => cleanup());
    } catch {
      cleanup();
    }
  });
}

async function playCardAudio(card) {
  if (!card) return false;
  stopPlayback();
  const token = playToken;
  if (hasCustomAudio(card)) {
    try {
      const key = String(card.id);
      const cached = audioRecordCache.get(key);
      if (cached && cached.blob) {
        const played = await playBlobRange(cached.blob, cached.startMs || 0, cached.endMs || 0, token, false);
        if (played) return true;
        if (token !== playToken) return false;
      } else {
        const record = await getAudioRecord(key);
        if (token !== playToken) return false;
        if (record && record.blob) {
          const played = await playBlobRange(record.blob, record.startMs || 0, record.endMs || 0, token, false);
          if (played) return true;
          if (token !== playToken) return false;
        }
      }
    } catch { /* если аудио не проигралось, пробуем синтез речи */ }
  }
  if (token !== playToken) return false;
  return speechSupported ? speakWord(card.front) : false;
}

function isListeningMode() {
  return canUseAnyAudio() && meta.trainingMode === 'listening';
}

function handlePlaybackUnlock(event) {
  if (playbackUnlocked) return;
  playbackUnlocked = true;
  if (!speechSupported && !audioCardIds.size) return;
  if (speechSupported) refreshSpeechVoices();

  const target = event && event.target instanceof Element ? event.target : null;
  const onControl = target ? !!target.closest('button, a, .tabbar') : false;
  const inCard = target ? !!target.closest('#card') : false;
  if (!onControl && current && !autoSpokenForCard) {
    if (isListeningMode() && !listeningChecked) {
      autoSpokenForCard = true;
      playCardAudio(current);
      return;
    }
    if (!isListeningMode() && meta.autoSpeak && !isFlipped && !inCard) {
      autoSpokenForCard = true;
      playCardAudio(current);
      return;
    }
  }

  // На iOS Safari и Android Chrome первый вызов воспроизведения должен прозвучать из жеста пользователя.
  if (speechSupported) {
    try {
      const warm = new SpeechSynthesisUtterance(' ');
      warm.lang = preferredVoice && preferredVoice.lang ? preferredVoice.lang : 'en-US';
      warm.volume = 0;
      warm.rate = 2;
      window.speechSynthesis.speak(warm);
    } catch { /* ignore */ }
  }
}

/* ===== Статистика ===== */
function dueTotal() {
  const end = endOfToday();
  return cards.filter(card => card.nextReviewDate <= end).length;
}
function newTotal() { return cards.filter(card => !card.lastReviewedAt).length; }
function learnedTotal() { return cards.filter(isLearned).length; }
function isDifficult(card) {
  return (card.easeFactor || 2.5) < DIFFICULT_EF
    || ((card.lapses || 0) >= 2 && (card.repetition || 0) < 5);
}
function difficultTotal() { return cards.filter(isDifficult).length; }

function updateStats() {
  const due = dueTotal();
  const fresh = newTotal();
  const learned = learnedTotal();
  const difficult = difficultTotal();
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
    countNew: fresh,
    countDifficult: difficult,
    studyDifficultCount: difficult
  };
  Object.entries(values).forEach(([id, value]) => {
    const el = document.getElementById(id);
    if (el) el.textContent = String(value);
  });
  const difficultBtn = $('#difficultStudyBtn');
  if (difficultBtn) difficultBtn.hidden = difficult === 0;
  updateStudyModeUI();
  const headerMeta = $('#headerMeta');
  if (headerMeta) {
    headerMeta.textContent = cards.length
      ? `${due ? `${due} к повторению` : 'Всё повторено'} · ${wordCount(cards.length)}`
      : 'Офлайн-тренажёр';
  }
}

/* ===== Серии и активность ===== */
function activeDateSet() {
  const active = new Set();
  for (const [date, record] of activity) {
    if ((record.total || 0) > 0) active.add(date);
  }
  return active;
}
function computeStreak() {
  const active = activeDateSet();
  const today = localDateStamp();
  let cursor = active.has(today) ? today : shiftDateKey(today, -1);
  let current = 0;
  while (active.has(cursor)) {
    current += 1;
    cursor = shiftDateKey(cursor, -1);
  }

  const sorted = [...active].sort();
  let best = 0;
  let run = 0;
  let previous = '';
  for (const date of sorted) {
    if (previous && shiftDateKey(previous, 1) === date) run += 1;
    else run = 1;
    if (run > best) best = run;
    previous = date;
  }

  return { current, best, activeDays: active.size, todayActive: active.has(today) };
}
function renderStreak() {
  const stats = computeStreak();
  const currentEl = $('#streakCurrent');
  const bestEl = $('#streakBest');
  const daysEl = $('#streakDays');
  const hint = $('#streakHint');
  const badge = $('#streakBadge');

  if (currentEl) currentEl.textContent = String(stats.current);
  if (bestEl) bestEl.textContent = String(stats.best);
  if (daysEl) daysEl.textContent = String(stats.activeDays);

  if (badge) {
    badge.hidden = stats.current === 0;
    badge.textContent = stats.current ? `🔥 ${stats.current}` : '';
    badge.title = stats.current ? `Текущая серия: ${dayCount(stats.current)}` : '';
    badge.setAttribute('aria-label', stats.current ? `Текущая серия: ${dayCount(stats.current)}` : '');
  }

  if (hint) {
    if (stats.todayActive) hint.textContent = 'Сегодня уже занимались — серия продолжается.';
    else if (stats.current > 0) hint.textContent = 'Позанимайтесь сегодня, чтобы продлить серию.';
    else hint.textContent = 'Одно повторение сегодня — и серия начнётся.';
  }

  renderCalendar();
}

/* ===== Календарь активности ===== */
function activityLevel(total) {
  return total <= 0 ? 0 : total < 5 ? 1 : total < 10 ? 2 : total < 20 ? 3 : 4;
}
function activityLabel(record) {
  if (!record || !record.total) return 'нет активности';
  const parts = [`${record.total} ${plural(record.total, 'повторение', 'повторения', 'повторений')}`];
  if (record.learnedCount) parts.push(`выучено ${record.learnedCount}`);
  return parts.join(', ');
}
function currentMonthIndex() {
  const now = new Date();
  return now.getFullYear() * 12 + now.getMonth();
}
function lastActiveDayOfMonth(year, month) {
  for (let day = daysInMonth(year, month); day >= 1; day -= 1) {
    const key = monthKey(year, month, day);
    const record = activity.get(key);
    if (record && record.total > 0) return key;
  }
  return '';
}
function chooseDefaultDay() {
  const now = new Date();
  if (calendarYear === now.getFullYear() && calendarMonth === now.getMonth()) {
    selectedDate = localDateStamp(now);
    return;
  }
  selectedDate = lastActiveDayOfMonth(calendarYear, calendarMonth) || monthKey(calendarYear, calendarMonth, 1);
}
function syncCalendarState() {
  const now = new Date();
  const todayKey = localDateStamp(now);
  const viewIndex = calendarYear * 12 + calendarMonth;
  if (viewIndex > currentMonthIndex()) {
    calendarYear = now.getFullYear();
    calendarMonth = now.getMonth();
    selectedDate = todayKey;
    return;
  }
  const selected = dateKeyToLocalDate(selectedDate);
  if (selected.getFullYear() * 12 + selected.getMonth() !== viewIndex) {
    chooseDefaultDay();
    return;
  }
  if (selectedDate > todayKey) selectedDate = todayKey;
}
function refreshDayState() {
  const todayKey = localDateStamp();
  if (todayKey === knownToday) return false;
  const now = new Date();
  knownToday = todayKey;
  calendarYear = now.getFullYear();
  calendarMonth = now.getMonth();
  selectedDate = todayKey;
  sportCalendarYear = now.getFullYear();
  sportCalendarMonth = now.getMonth();
  sportSelectedDate = todayKey;
  if (plankTimerRunning) stopPlankTimer(true);
  return true;
}
function shiftMonth(delta) {
  const targetIndex = calendarYear * 12 + calendarMonth + delta;
  if (targetIndex > currentMonthIndex()) return;
  calendarYear = Math.floor(targetIndex / 12);
  calendarMonth = ((targetIndex % 12) + 12) % 12;
  chooseDefaultDay();
  renderCalendar();
}
function renderCalendar() {
  syncCalendarState();
  const todayKey = localDateStamp();
  const atCurrentMonth = calendarYear * 12 + calendarMonth >= currentMonthIndex();

  const title = $('#calTitle');
  const nextBtn = $('#calNext');
  if (title) title.textContent = `${MONTHS_NOM[calendarMonth]} ${calendarYear}`;
  if (nextBtn) {
    nextBtn.disabled = atCurrentMonth;
    nextBtn.setAttribute('aria-disabled', String(atCurrentMonth));
  }

  const grid = $('#calGrid');
  if (grid) {
    const first = new Date(calendarYear, calendarMonth, 1, 12);
    const offset = (first.getDay() + 6) % 7;
    const totalDays = daysInMonth(calendarYear, calendarMonth);
    const cells = [];

    for (let i = 0; i < offset; i += 1) {
      const blank = document.createElement('span');
      blank.className = 'cal-day blank';
      blank.setAttribute('aria-hidden', 'true');
      cells.push(blank);
    }

    for (let day = 1; day <= totalDays; day += 1) {
      const key = monthKey(calendarYear, calendarMonth, day);
      const record = activity.get(key);
      const total = record ? record.total : 0;
      const future = key > todayKey;
      const selected = key === selectedDate;

      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = `cal-day level-${activityLevel(total)}`;
      cell.dataset.date = key;
      cell.textContent = String(day);
      cell.setAttribute('aria-pressed', String(selected));
      if (future) {
        cell.disabled = true;
        cell.classList.add('future');
        cell.setAttribute('aria-label', `${capitalize(formatLongDateKey(key))}, будущий день`);
      } else {
        const label = `${capitalize(formatLongDateKey(key))}: ${activityLabel(record)}`;
        cell.title = label;
        cell.setAttribute('aria-label', label);
      }
      if (key === todayKey) cell.classList.add('today');
      if (selected) cell.classList.add('selected');
      cells.push(cell);
    }

    const tail = (7 - ((offset + totalDays) % 7)) % 7;
    for (let i = 0; i < tail; i += 1) {
      const blank = document.createElement('span');
      blank.className = 'cal-day blank';
      blank.setAttribute('aria-hidden', 'true');
      cells.push(blank);
    }
    grid.replaceChildren(...cells);
  }

  renderPeriodStats();
}
function periodKeys() {
  if (statsPeriod === 'week') {
    const date = dateKeyToLocalDate(selectedDate);
    const mondayOffset = (date.getDay() + 6) % 7;
    const mondayKey = shiftDateKey(selectedDate, -mondayOffset);
    return Array.from({ length: 7 }, (_, index) => shiftDateKey(mondayKey, index));
  }
  if (statsPeriod === 'month') {
    const totalDays = daysInMonth(calendarYear, calendarMonth);
    return Array.from({ length: totalDays }, (_, index) => monthKey(calendarYear, calendarMonth, index + 1));
  }
  return [selectedDate];
}
function sumActivity(keys) {
  const sums = { learned: 0, total: 0, again: 0, hard: 0, good: 0, easy: 0, newCards: 0, activeDays: 0 };
  for (const key of keys) {
    const record = activity.get(key);
    if (!record) continue;
    sums.learned += record.learnedCount || 0;
    sums.total += record.total || 0;
    sums.again += record.again || 0;
    sums.hard += record.hard || 0;
    sums.good += record.good || 0;
    sums.easy += record.easy || 0;
    sums.newCards += record.newCards || 0;
    if ((record.total || 0) > 0) sums.activeDays += 1;
  }
  return sums;
}
function renderPeriodStats() {
  const host = $('#periodStats');
  if (!host) return;

  $$('#statsPeriod [data-period]').forEach(button => {
    const active = button.dataset.period === statsPeriod;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });

  const keys = periodKeys();
  const sums = sumActivity(keys);
  let title = '';
  let detail = '';

  if (statsPeriod === 'week') {
    const start = formatDate(dateKeyToLocalDate(keys[0]).getTime());
    const end = formatDate(dateKeyToLocalDate(keys[6]).getTime());
    title = `Неделя: ${start} – ${end}`;
    detail = `Активных дней: ${sums.activeDays} из 7`;
  } else if (statsPeriod === 'month') {
    title = `${MONTHS_NOM[calendarMonth]} ${calendarYear}`;
    detail = `Активных дней: ${sums.activeDays} из ${keys.length}`;
  } else {
    title = capitalize(formatLongDateKey(selectedDate));
    detail = `Новых слов: ${sums.newCards}`;
  }
  const breakdown = `Снова ${sums.again} · Трудно ${sums.hard} · Хорошо ${sums.good} · Легко ${sums.easy}`;

  const head = document.createElement('div');
  head.className = 'period-head';
  const titleEl = document.createElement('strong');
  titleEl.textContent = title;
  head.appendChild(titleEl);

  const grid = document.createElement('div');
  grid.className = 'period-grid';

  const learnedCell = document.createElement('div');
  const learnedLabel = document.createElement('span');
  learnedLabel.textContent = 'Выучено слов';
  const learnedValue = document.createElement('strong');
  learnedValue.id = 'periodLearned';
  learnedValue.textContent = String(sums.learned);
  learnedCell.append(learnedLabel, learnedValue);

  const totalCell = document.createElement('div');
  const totalLabel = document.createElement('span');
  totalLabel.textContent = 'Всего повторений';
  const totalValue = document.createElement('strong');
  totalValue.id = 'periodTotal';
  totalValue.textContent = String(sums.total);
  totalCell.append(totalLabel, totalValue);

  grid.append(learnedCell, totalCell);

  const detailEl = document.createElement('p');
  detailEl.className = 'period-detail muted small-text';
  detailEl.textContent = `${detail} · ${breakdown}`;

  host.replaceChildren(head, grid, detailEl);
}

/* ===== Интервальное повторение (SM-2) ===== */
function applyRating(card, rating) {
  const now = Date.now();
  const beforeInterval = Math.max(0, card.interval || 0);
  let interval = beforeInterval;
  let repetition = Math.max(0, card.repetition || 0);
  let easeFactor = card.easeFactor || 2.5;
  let requeue = false;

  if (rating === 'again') {
    card.lapses = (card.lapses || 0) + 1;
    repetition = 0;
    interval = 0;
    easeFactor = clamp(easeFactor - 0.2, 1.3, 2.8);
    card.nextReviewDate = now + 10 * MINUTE;
    requeue = true;
  } else if (rating === 'hard') {
    easeFactor = clamp(easeFactor - 0.15, 1.3, 2.8);
    repetition += 1;
    interval = beforeInterval <= 1
      ? 1
      : Math.min(HARD_INTERVAL_CAP, Math.max(1, Math.round(beforeInterval * 0.7)));
    card.nextReviewDate = now + interval * DAY;
  } else if (rating === 'easy') {
    if (repetition === 0) interval = 4;
    else if (repetition === 1) interval = 10;
    else interval = Math.min(3650, Math.max(1, Math.round(beforeInterval * easeFactor * 1.3)));
    repetition += 1;
    easeFactor = clamp(easeFactor + 0.1, 1.3, 2.8);
    card.nextReviewDate = now + interval * DAY;
  } else {
    if (repetition === 0) interval = 1;
    else if (repetition === 1) interval = 6;
    else interval = Math.min(3650, Math.max(1, Math.round(beforeInterval * easeFactor)));
    repetition += 1;
    card.nextReviewDate = now + interval * DAY;
  }

  card.interval = interval;
  card.repetition = repetition;
  card.easeFactor = Math.round(easeFactor * 100) / 100;
  card.lastReviewedAt = now;
  card.updatedAt = now;
  card.lastRating = rating;
  if (!card.firstReviewedAt) card.firstReviewedAt = now;
  return { interval, requeue };
}

/* ===== Тренировка ===== */
function updateStudyModeUI() {
  const bar = $('#studyModeBar');
  const label = $('#studyModeLabel');
  if (bar) bar.hidden = studyMode !== 'difficult';
  if (label) label.textContent = `сложные слова · ${difficultTotal()}`;
}

function updateTrainingModeUI() {
  const audioReady = canUseAnyAudio();
  if (!audioReady && meta.trainingMode === 'listening') {
    meta.trainingMode = 'normal';
    saveMeta();
  }
  $$('[data-training-mode]').forEach(button => {
    const mode = button.dataset.trainingMode;
    const active = meta.trainingMode === mode;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
    if (mode === 'listening') {
      button.disabled = !audioReady;
      button.setAttribute('aria-disabled', String(!audioReady));
      button.title = audioReady ? '' : 'Озвучивание недоступно в этом браузере';
    }
  });

  const studySwitch = $('#trainingModeSwitch');
  if (studySwitch) studySwitch.hidden = !audioReady;

  const toggle = $('#autoSpeakToggle');
  if (toggle) {
    toggle.checked = !!meta.autoSpeak && audioReady;
    toggle.disabled = !audioReady;
  }
  const autoSpeakRow = $('#autoSpeakRow');
  if (autoSpeakRow) autoSpeakRow.hidden = !audioReady;
  const unsupportedHint = $('#speechUnsupportedHint');
  if (unsupportedHint) unsupportedHint.hidden = audioReady;
  const listeningHint = $('#listeningHint');
  if (listeningHint) listeningHint.hidden = !audioReady;

  const frontSpeak = $('#speakFrontBtn');
  const backSpeak = $('#speakBackBtn');
  const playable = canPlayCard(current);
  if (frontSpeak) frontSpeak.hidden = !playable || isListeningMode();
  if (backSpeak) backSpeak.hidden = !playable;
}

function setTrainingMode(mode) {
  const next = (mode === 'listening' && canUseAnyAudio()) ? 'listening' : 'normal';
  if (meta.trainingMode === next) {
    updateTrainingModeUI();
    return;
  }
  meta.trainingMode = next;
  saveMeta();
  stopPlayback();
  updateTrainingModeUI();
  if (!$('#view-study').hidden) startStudy(studyMode);
}

function setAutoSpeak(enabled) {
  const next = !!enabled && canUseAnyAudio();
  meta.autoSpeak = next;
  saveMeta();
  if (!next) stopPlayback();
  updateTrainingModeUI();
}

function startStudy(mode = 'due') {
  studyMode = mode === 'difficult' ? 'difficult' : 'due';
  const end = endOfToday();
  if (studyMode === 'difficult') {
    queue = cards
      .filter(isDifficult)
      .sort((a, b) => (a.easeFactor || 2.5) - (b.easeFactor || 2.5)
        || (b.lapses || 0) - (a.lapses || 0)
        || a.nextReviewDate - b.nextReviewDate);
  } else {
    queue = cards
      .filter(card => card.nextReviewDate <= end)
      .sort((a, b) => a.nextReviewDate - b.nextReviewDate || a.createdAt - b.createdAt);
  }
  current = null;
  isFlipped = false;
  sessionRated = 0;
  updateStudyModeUI();
  nextCard();
}

function cardAriaLabel(card, flipped, listening = isListeningMode()) {
  if (listening) {
    if (!flipped) return 'Аудирование · Прослушайте слово и введите его написание';
    const parts = [`Слово: ${card.front}`];
    if (card.transcription) parts.push(card.transcription);
    parts.push(`Перевод: ${card.back}`);
    if (card.example) parts.push(`Пример: ${card.example}`);
    parts.push('Оцените, насколько хорошо помните слово');
    return parts.join(' · ');
  }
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

function updateFaceAria(flipped) {
  const front = $('#card .front');
  const back = $('#card .back');
  if (front) front.setAttribute('aria-hidden', String(!!flipped));
  if (back) back.setAttribute('aria-hidden', String(!flipped));
}

function nextCard() {
  stopPlayback();
  current = queue.shift() || null;
  isFlipped = false;
  listeningChecked = false;
  listeningCorrect = false;
  autoSpokenForCard = false;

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
    if (title) {
      if (!cards.length) title.textContent = 'Пока пусто';
      else if (studyMode === 'difficult') title.textContent = 'Сложных слов нет';
      else title.textContent = 'На сегодня всё';
    }
    if (text) {
      if (!cards.length) text.textContent = 'Добавьте первое английское слово — и начнём тренировку.';
      else if (studyMode === 'difficult') text.textContent = 'Отличная работа! Слова с низким ease factor или частыми ошибками появятся здесь.';
      else text.textContent = 'Повторений больше нет. Добавьте новые слова или возвращайтесь позже.';
    }
    return;
  }

  const listening = isListeningMode();
  area.hidden = false;
  empty.hidden = true;
  answers.hidden = true;
  card.classList.remove('flipped');
  card.classList.toggle('listening', listening);
  card.setAttribute('aria-label', cardAriaLabel(current, false, listening));
  updateFaceAria(false);

  const frontWord = $('#frontWord');
  const frontTranscription = $('#frontTranscription');
  const frontHint = $('#frontHint');
  const listenFront = $('#listenFront');
  const listenInput = $('#listenInput');
  const listenHint = $('#listenHint');
  const backFrontWord = $('#backFrontWord');
  const backTranscription = $('#backTranscription');
  const listenResult = $('#listenResult');

  if (frontWord) {
    frontWord.textContent = current.front;
    frontWord.hidden = listening;
  }
  if (frontTranscription) {
    frontTranscription.textContent = current.transcription;
    frontTranscription.hidden = listening || !current.transcription;
  }
  if (frontHint) frontHint.hidden = listening;
  if (listenFront) listenFront.hidden = !listening;
  if (listenInput) {
    listenInput.value = '';
    listenInput.classList.remove('invalid');
  }
  if (listenHint) {
    listenHint.textContent = listening && !canPlayCard(current)
      ? 'У этой карточки нет своего аудио, а синтез речи недоступен в браузере'
      : '';
    listenHint.classList.remove('error');
  }
  if (backFrontWord) {
    backFrontWord.textContent = current.front;
    backFrontWord.hidden = true;
  }
  if (backTranscription) {
    backTranscription.textContent = current.transcription;
    backTranscription.hidden = true;
  }
  if (listenResult) {
    listenResult.textContent = '';
    listenResult.className = 'listen-result';
    listenResult.hidden = true;
  }

  const backWord = $('#backWord');
  if (backWord) backWord.textContent = current.back;
  const example = $('#backExample');
  if (example) {
    example.textContent = current.example;
    example.hidden = !current.example;
  }

  const frontFace = card.querySelector('.front');
  const backFace = card.querySelector('.back');
  if (frontFace) frontFace.scrollTop = 0;
  if (backFace) backFace.scrollTop = 0;

  preloadAudioForCard(current);
  updateTrainingModeUI();
  counter.textContent = `Осталось: ${queue.length + 1}${sessionRated ? ` · оценено: ${sessionRated}` : ''}`;

  if (canPlayCard(current)) {
    if (listening) {
      if (playbackUnlocked) {
        autoSpokenForCard = true;
        playCardAudio(current);
      }
    } else if (meta.autoSpeak && playbackUnlocked) {
      autoSpokenForCard = true;
      playCardAudio(current);
    }
  }
}

function flipCard() {
  if (!current) return;
  if (isListeningMode()) return;
  isFlipped = !isFlipped;
  const card = $('#card');
  card.classList.toggle('flipped', isFlipped);
  card.setAttribute('aria-label', cardAriaLabel(current, isFlipped, false));
  $('#answers').hidden = !isFlipped;
  updateFaceAria(isFlipped);
  if (isFlipped && meta.autoSpeak && canPlayCard(current)) {
    autoSpokenForCard = true;
    playCardAudio(current);
  }
}

function checkListeningAnswer() {
  if (!current || !isListeningMode() || listeningChecked) return;
  const input = $('#listenInput');
  const hint = $('#listenHint');
  const raw = input ? input.value : '';
  const answer = raw.trim().toLowerCase();
  if (!answer) {
    if (hint) {
      hint.textContent = 'Введите слово, которое услышали';
      hint.classList.add('error');
    }
    if (input) {
      input.classList.add('invalid');
      input.focus();
    }
    return;
  }

  listeningChecked = true;
  listeningCorrect = answer === current.front.trim().toLowerCase();
  isFlipped = true;

  const card = $('#card');
  if (card) {
    card.classList.add('flipped');
    card.setAttribute('aria-label', cardAriaLabel(current, true, true));
  }
  updateFaceAria(true);
  const answers = $('#answers');
  if (answers) answers.hidden = false;

  const backFrontWord = $('#backFrontWord');
  if (backFrontWord) {
    backFrontWord.textContent = current.front;
    backFrontWord.hidden = false;
  }
  const backTranscription = $('#backTranscription');
  if (backTranscription) {
    backTranscription.textContent = current.transcription;
    backTranscription.hidden = !current.transcription;
  }
  const result = $('#listenResult');
  if (result) {
    result.className = `listen-result ${listeningCorrect ? 'correct' : 'wrong'}`;
    result.textContent = listeningCorrect
      ? '✓ Верно'
      : `✗ Неверно · Введено: «${raw.trim()}»`;
    result.hidden = false;
  }
  if (hint) {
    hint.textContent = '';
    hint.classList.remove('error');
  }
  if (input) input.blur();
}

function rateCard(rating) {
  if (!current || !isFlipped || !RATING_LABELS[rating]) return;
  const card = cards.find(item => String(item.id) === String(current.id));
  if (!card) {
    nextCard();
    return;
  }

  const wasNew = !card.lastReviewedAt;
  const wasLearned = isLearned(card);
  const result = applyRating(card, rating);
  const nowLearned = isLearned(card);
  const becameLearned = nowLearned && !wasLearned;

  if (becameLearned) {
    card.learnedAt = card.updatedAt || Date.now();
  } else if (!nowLearned) {
    card.learnedAt = 0;
  } else if (!card.learnedAt) {
    card.learnedAt = card.lastReviewedAt || card.updatedAt || Date.now();
  }

  saveCards();
  recordActivity(rating, wasNew, becameLearned);
  sessionRated += 1;

  if (result.requeue) {
    const insertAt = Math.min(3, queue.length);
    queue.splice(insertAt, 0, card);
    toast(insertAt > 0
      ? 'Снова · вернём слово через несколько карточек'
      : 'Снова · повторим ещё раз', 'warn', 2200);
  } else {
    const prefix = becameLearned ? 'Выучено! ' : `${RATING_LABELS[rating]} · `;
    toast(`${prefix}следующее повторение через ${intervalLabel(result.interval)}`, 'success', 2200);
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
  if (activeFilter === 'difficult') return isDifficult(card);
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
  meta.append(chip);
  if (isDifficult(card)) {
    const difficultChip = document.createElement('span');
    difficultChip.className = 'chip difficult';
    difficultChip.textContent = 'Сложное';
    meta.appendChild(difficultChip);
  }
  if (hasCustomAudio(card)) {
    const audioChip = document.createElement('span');
    audioChip.className = 'chip audio';
    audioChip.textContent = 'Своё аудио';
    audioChip.title = 'У карточки есть записанное или загруженное аудио';
    meta.appendChild(audioChip);
  }
  meta.append(schedule);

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

/* ===== Создание и редактирование ===== */
function refreshCurrentCardText() {
  if (!current) return;
  $('#frontWord').textContent = current.front;
  const transcription = $('#frontTranscription');
  transcription.textContent = current.transcription;
  transcription.hidden = isListeningMode() || !current.transcription;
  $('#backWord').textContent = current.back;
  const example = $('#backExample');
  example.textContent = current.example;
  example.hidden = !current.example;
  const backFrontWord = $('#backFrontWord');
  if (backFrontWord) backFrontWord.textContent = current.front;
  const backTranscription = $('#backTranscription');
  if (backTranscription) {
    backTranscription.textContent = current.transcription;
    if (!backTranscription.hidden) backTranscription.hidden = !current.transcription;
  }
  $('#card').setAttribute('aria-label', cardAriaLabel(current, isFlipped));
}

function formatAudioSeconds(seconds) {
  return `${Math.max(0, Number(seconds) || 0).toFixed(1).replace('.', ',')} с`;
}
function formatFileSize(bytes) {
  const value = Math.max(0, Number(bytes) || 0);
  if (value < 1024) return `${value} Б`;
  return `${(value / 1024).toFixed(0)} КБ`;
}
function setAudioError(message) {
  const el = $('#audioError');
  if (el) el.textContent = message || '';
}
function canRecordAudio() {
  return !!(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function'
    && typeof MediaRecorder !== 'undefined');
}
function chooseAudioRecorderMime() {
  if (typeof MediaRecorder === 'undefined') return '';
  if (typeof MediaRecorder.isTypeSupported !== 'function') return '';
  for (const mime of AUDIO_MIME_TYPES) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch { /* ignore */ }
  }
  return '';
}
function mediaErrorMessage(error) {
  const name = error && error.name ? error.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Нет доступа к микрофону. Разрешите запись в настройках браузера.';
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return 'Микрофон не найден.';
  if (name === 'NotReadableError') return 'Микрофон занят другим приложением.';
  return 'Не удалось начать запись с микрофона.';
}
function getBlobDuration(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const audio = new Audio();
    let done = false;
    const finish = (ok, value) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      audio.onloadedmetadata = null;
      audio.onerror = null;
      try {
        audio.removeAttribute('src');
        audio.load();
      } catch { /* ignore */ }
      try { URL.revokeObjectURL(url); } catch { /* ignore */ }
      if (ok) resolve(value);
      else reject(value || new Error('duration'));
    };
    const timer = window.setTimeout(() => finish(false), 5000);
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => {
      const duration = Number(audio.duration);
      if (Number.isFinite(duration) && duration > 0) finish(true, duration);
      else finish(false);
    };
    audio.onerror = () => finish(false);
    audio.src = url;
  });
}
function populateAudioTrimInputs() {
  const wrap = $('#audioTrim');
  const start = $('#audioTrimStart');
  const end = $('#audioTrimEnd');
  if (!wrap || !start || !end) return;
  if (!audioDraft || !(audioDraft.duration > AUDIO_MIN_TRIM)) {
    wrap.hidden = true;
    return;
  }
  wrap.hidden = false;
  const duration = audioDraft.duration;
  start.min = '0';
  start.max = String(Math.max(0, duration - AUDIO_MIN_TRIM).toFixed(1));
  start.value = ((audioDraft.startMs || 0) / 1000).toFixed(1);
  end.min = String(AUDIO_MIN_TRIM.toFixed(1));
  end.max = duration.toFixed(1);
  end.value = ((audioDraft.endMs || duration * 1000) / 1000).toFixed(1);
}
function renderAudioDialogUI() {
  const recordBtn = $('#audioRecordBtn');
  const stopBtn = $('#audioStopBtn');
  const previewBtn = $('#audioPreviewBtn');
  const deleteBtn = $('#audioDeleteBtn');
  const uploadLabel = $('#audioUploadLabel');
  const fileInput = $('#audioFileInput');
  const status = $('#audioStatus');
  const meta = $('#audioMeta');
  const trim = $('#audioTrim');
  const recordingActive = !!(audioRecorder && audioRecorder.state !== 'inactive');
  const busy = audioDialogLoading || audioRecordingPending;
  const hasAudio = !!audioDraft && !audioDraftRemoved;
  const recordAvailable = canRecordAudio();

  if (recordBtn) {
    recordBtn.hidden = !recordAvailable || recordingActive || audioRecordingPending;
    recordBtn.disabled = busy || recordingActive;
    recordBtn.textContent = hasAudio ? '● Перезаписать' : '● Записать';
  }
  if (stopBtn) stopBtn.hidden = !recordingActive;
  if (previewBtn) {
    previewBtn.hidden = busy || recordingActive || !hasAudio;
    previewBtn.disabled = busy || recordingActive;
    previewBtn.textContent = audioPreviewPlaying ? '■ Остановить' : '▶ Прослушать';
  }
  if (deleteBtn) {
    deleteBtn.hidden = busy || recordingActive || !hasAudio;
    deleteBtn.disabled = busy || recordingActive;
  }
  if (uploadLabel) uploadLabel.classList.toggle('disabled', busy || recordingActive);
  if (fileInput) fileInput.disabled = busy || recordingActive;

  if (status) {
    if (audioDialogLoading) status.textContent = 'Загрузка…';
    else if (audioRecordingPending) status.textContent = 'Запрос микрофона…';
    else if (recordingActive) status.textContent = 'Идёт запись…';
    else if (hasAudio) status.textContent = 'Своё аудио';
    else status.textContent = speechSupported ? 'Синтез речи' : 'Нет аудио';
  }
  if (meta) {
    if (audioRecordingPending) {
      meta.textContent = 'Разрешите доступ к микрофону в браузере.';
    } else if (recordingActive) {
      const elapsed = Math.min(AUDIO_MAX_SECONDS, Math.max(0, (Date.now() - audioRecorderStartedAt) / 1000));
      meta.textContent = `Запись… ${elapsed.toFixed(1).replace('.', ',')} / ${AUDIO_MAX_SECONDS} с`;
    } else if (hasAudio) {
      const duration = audioDraft.duration || 0;
      const start = (audioDraft.startMs || 0) / 1000;
      const end = (audioDraft.endMs || duration * 1000) / 1000;
      let text = `Длительность: ${formatAudioSeconds(duration)} · ${formatFileSize(audioDraft.blob.size)}`;
      if (start > 0.05 || end < duration - 0.05) text += ` · фрагмент ${start.toFixed(1).replace('.', ',')}–${end.toFixed(1).replace('.', ',')} с`;
      text += `. Лимит: ${AUDIO_MAX_SECONDS} с / 2 МБ.`;
      meta.textContent = text;
    } else {
      meta.textContent = speechSupported
        ? `Можно записать с микрофона или загрузить файл до ${AUDIO_MAX_SECONDS} с и 2 МБ. Без своего аудио используется синтез речи.`
        : `Можно записать с микрофона или загрузить файл до ${AUDIO_MAX_SECONDS} с и 2 МБ.`;
      if (!recordAvailable) meta.textContent += ' Запись с микрофона в этом браузере недоступна.';
    }
  }
  if (trim) trim.hidden = busy || recordingActive || !hasAudio || !(audioDraft.duration > AUDIO_MIN_TRIM);
}

function cleanupRecorderState() {
  if (audioRecorderTick) {
    clearInterval(audioRecorderTick);
    audioRecorderTick = null;
  }
  if (audioRecorderAutoStop) {
    clearTimeout(audioRecorderAutoStop);
    audioRecorderAutoStop = null;
  }
  if (audioRecorderStream) {
    try { audioRecorderStream.getTracks().forEach(track => track.stop()); } catch { /* ignore */ }
    audioRecorderStream = null;
  }
  audioRecorder = null;
  audioRecorderChunks = [];
  audioRecorderStartedAt = 0;
  audioRecordingPending = false;
}
function abortAudioRecorder() {
  const recorder = audioRecorder;
  if (recorder) {
    try {
      if (recorder.state !== 'inactive') recorder.stop();
    } catch { /* ignore */ }
  }
  cleanupRecorderState();
}
function stopAudioRecording() {
  if (!audioRecorder) return;
  if (audioRecorderAutoStop) {
    clearTimeout(audioRecorderAutoStop);
    audioRecorderAutoStop = null;
  }
  try {
    if (audioRecorder.state !== 'inactive') audioRecorder.stop();
  } catch { /* ignore */ }
}
function updateAudioRecordingUI() {
  if (!audioRecorder) return;
  renderAudioDialogUI();
}
async function startAudioRecording() {
  if (audioDialogLoading || audioRecordingPending || (audioRecorder && audioRecorder.state !== 'inactive')) return;
  if (!canRecordAudio()) {
    setAudioError('Запись с микрофона недоступна в этом браузере');
    renderAudioDialogUI();
    return;
  }
  setAudioError('');
  stopPlayback();
  const token = audioDialogToken;
  audioRecordingPending = true;
  renderAudioDialogUI();
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (error) {
    if (token === audioDialogToken) {
      audioRecordingPending = false;
      setAudioError(mediaErrorMessage(error));
      renderAudioDialogUI();
    }
    return;
  }
  if (token !== audioDialogToken) {
    try { stream.getTracks().forEach(track => track.stop()); } catch { /* ignore */ }
    return;
  }
  audioRecordingPending = false;
  try {
    const mime = chooseAudioRecorderMime();
    const recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
    audioRecorderStream = stream;
    audioRecorder = recorder;
    audioRecorderChunks = [];
    audioRecorderStartedAt = Date.now();
    recorder.addEventListener('dataavailable', event => {
      if (event.data && event.data.size) audioRecorderChunks.push(event.data);
    });
    recorder.addEventListener('error', () => {
      setAudioError('Ошибка записи с микрофона');
      stopAudioRecording();
    });
    recorder.addEventListener('stop', () => {
      const elapsed = Math.round(Math.min(AUDIO_MAX_SECONDS, Math.max(0, (Date.now() - audioRecorderStartedAt) / 1000)) * 100) / 100;
      const chunks = audioRecorderChunks.slice();
      const type = recorder.mimeType || mime || 'audio/webm';
      cleanupRecorderState();
      if (token !== audioDialogToken) return;
      setAudioError('');
      const blob = new Blob(chunks, { type });
      if (!blob.size) {
        setAudioError('Не удалось сохранить запись — попробуйте ещё раз');
        renderAudioDialogUI();
        return;
      }
      if (blob.size > AUDIO_MAX_BYTES) {
        setAudioError('Запись получилась больше 2 МБ — попробуйте короче');
        renderAudioDialogUI();
        return;
      }
      if (elapsed < 0.2) {
        setAudioError('Слишком короткая запись');
        renderAudioDialogUI();
        return;
      }
      audioDraft = {
        blob,
        mime: blob.type || 'audio/webm',
        duration: elapsed,
        startMs: 0,
        endMs: Math.round(elapsed * 1000),
        source: 'record',
        fileName: '',
        updatedAt: Date.now()
      };
      audioDraftDirty = true;
      audioDraftRemoved = false;
      audioPreviewPlaying = false;
      populateAudioTrimInputs();
      renderAudioDialogUI();
    });
    recorder.start();
    audioRecorderTick = setInterval(updateAudioRecordingUI, 150);
    audioRecorderAutoStop = setTimeout(() => stopAudioRecording(), AUDIO_MAX_SECONDS * 1000);
    renderAudioDialogUI();
  } catch (error) {
    cleanupRecorderState();
    try { stream.getTracks().forEach(track => track.stop()); } catch { /* ignore */ }
    if (token === audioDialogToken) {
      setAudioError('Не удалось начать запись с микрофона');
      renderAudioDialogUI();
    }
  }
}
async function handleAudioFileSelected(file) {
  if (!file) return;
  setAudioError('');
  stopPlayback();
  const looksAudio = (file.type && file.type.startsWith('audio/'))
    || /\.(mp3|wav|m4a|aac|ogg|oga|opus|webm|flac|mp4)$/i.test(file.name || '');
  if (!looksAudio) {
    setAudioError('Выберите аудиофайл');
    return;
  }
  if (!file.size) {
    setAudioError('Файл пустой');
    return;
  }
  if (file.size > AUDIO_MAX_BYTES) {
    setAudioError('Файл больше 2 МБ — выберите более короткий фрагмент');
    return;
  }
  const token = audioDialogToken;
  audioDialogLoading = true;
  renderAudioDialogUI();
  let duration;
  try {
    duration = await getBlobDuration(file);
  } catch {
    if (token !== audioDialogToken) return;
    audioDialogLoading = false;
    setAudioError('Не удалось прочитать аудиофайл');
    renderAudioDialogUI();
    return;
  }
  if (token !== audioDialogToken) return;
  audioDialogLoading = false;
  if (!Number.isFinite(duration) || duration <= 0.05) {
    setAudioError('Не удалось определить длительность аудио');
    renderAudioDialogUI();
    return;
  }
  if (duration > AUDIO_MAX_SECONDS + 0.05) {
    setAudioError(`Файл длится ${formatAudioSeconds(duration)} — максимум ${AUDIO_MAX_SECONDS} с. Выберите фрагмент короче.`);
    renderAudioDialogUI();
    return;
  }
  const rounded = Math.round(duration * 100) / 100;
  audioDraft = {
    blob: file,
    mime: file.type || 'audio/mpeg',
    duration: rounded,
    startMs: 0,
    endMs: Math.round(rounded * 1000),
    source: 'file',
    fileName: file.name || '',
    updatedAt: Date.now()
  };
  audioDraftDirty = true;
  audioDraftRemoved = false;
  audioPreviewPlaying = false;
  populateAudioTrimInputs();
  renderAudioDialogUI();
}
function updateAudioTrimFromInputs() {
  if (!audioDraft) return;
  const startInput = $('#audioTrimStart');
  const endInput = $('#audioTrimEnd');
  if (!startInput || !endInput) return;
  const duration = Math.max(0.1, audioDraft.duration || 0);
  let start = Number(startInput.value);
  let end = Number(endInput.value);
  if (!Number.isFinite(start)) start = 0;
  if (!Number.isFinite(end)) end = duration;
  start = clamp(start, 0, Math.max(0, duration - AUDIO_MIN_TRIM));
  end = clamp(end, start + AUDIO_MIN_TRIM, duration);
  const startMs = Math.round(start * 1000);
  const endMs = Math.round(end * 1000);
  startInput.value = start.toFixed(1);
  endInput.value = end.toFixed(1);
  if (startMs === Math.round(asNumber(audioDraft.startMs)) && endMs === Math.round(asNumber(audioDraft.endMs))) return;
  audioDraft.startMs = startMs;
  audioDraft.endMs = endMs;
  audioDraftDirty = true;
  audioDraftRemoved = false;
  setAudioError('');
  if (audioPreviewPlaying) stopPlayback();
  renderAudioDialogUI();
}
async function previewAudioDraft() {
  if (!audioDraft) return;
  if (audioPreviewPlaying) {
    stopPlayback();
    renderAudioDialogUI();
    return;
  }
  setAudioError('');
  stopPlayback();
  const token = playToken;
  const started = await playBlobRange(audioDraft.blob, audioDraft.startMs || 0, audioDraft.endMs || 0, token, true);
  if (!started && token === playToken) setAudioError('Не удалось воспроизвести аудио');
  renderAudioDialogUI();
}
function deleteAudioDraft() {
  if (!audioDraft && !audioOriginalRecord) return;
  stopPlayback();
  audioDraft = null;
  audioPreviewPlaying = false;
  if (audioOriginalRecord) {
    audioDraftDirty = true;
    audioDraftRemoved = true;
  } else {
    audioDraftDirty = false;
    audioDraftRemoved = false;
  }
  setAudioError('');
  const trim = $('#audioTrim');
  if (trim) trim.hidden = true;
  renderAudioDialogUI();
}
function cleanupAudioDialog() {
  audioDialogToken += 1;
  stopPlayback();
  abortAudioRecorder();
  audioDraft = null;
  audioDraftDirty = false;
  audioDraftRemoved = false;
  audioOriginalRecord = null;
  audioDialogLoading = false;
  audioPreviewPlaying = false;
  audioRecordingPending = false;
  setAudioError('');
  const fileInput = $('#audioFileInput');
  if (fileInput) fileInput.value = '';
  const trim = $('#audioTrim');
  if (trim) trim.hidden = true;
}
async function deleteAudioForCard(cardId) {
  stopPlayback();
  try {
    await deleteAudioRecord(String(cardId));
  } catch (error) {
    console.warn('Не удалось удалить аудио карточки:', error);
    toast('Не удалось удалить аудио карточки', 'error', 3500);
    return;
  }
  if (current && String(current.id) === String(cardId)) updateTrainingModeUI();
}

async function openWordDialog(card = null) {
  const dialog = $('#wordDialog');
  if (!dialog) return;
  cleanupAudioDialog();
  stopPlayback();
  const token = audioDialogToken;
  editingId = card ? String(card.id) : null;
  newCardId = card ? null : uid();
  $('#wordDialogTitle').textContent = card ? 'Редактировать карточку' : 'Новая карточка';
  $('#fFront').value = card ? card.front : '';
  $('#fBack').value = card ? card.back : '';
  $('#fTranscription').value = card ? card.transcription : '';
  $('#fExample').value = card ? card.example : '';
  $('#wordFormError').textContent = '';
  if (dialog.open) dialog.close();
  dialog.showModal();
  window.setTimeout(() => $('#fFront')?.focus(), 60);
  if (!card) {
    populateAudioTrimInputs();
    renderAudioDialogUI();
    return;
  }

  audioDialogLoading = true;
  renderAudioDialogUI();
  try {
    const record = await getAudioRecord(editingId);
    if (token !== audioDialogToken) return;
    audioOriginalRecord = record || null;
    if (record && record.blob) {
      const duration = Math.max(0.1, asNumber(record.duration) || 0);
      audioDraft = {
        blob: record.blob,
        mime: record.mime || record.blob.type || 'audio/webm',
        duration,
        startMs: clamp(asNumber(record.startMs), 0, Math.max(0, duration * 1000 - 100)),
        endMs: clamp(asNumber(record.endMs) || duration * 1000, 100, duration * 1000),
        source: record.source === 'record' ? 'record' : 'file',
        fileName: record.fileName || '',
        updatedAt: asNumber(record.updatedAt)
      };
      if (audioDraft.endMs <= audioDraft.startMs) {
        audioDraft.startMs = 0;
        audioDraft.endMs = Math.round(duration * 1000);
      }
    }
  } catch {
    if (token === audioDialogToken) setAudioError('Не удалось загрузить сохранённое аудио');
  }
  if (token !== audioDialogToken) return;
  audioDialogLoading = false;
  populateAudioTrimInputs();
  renderAudioDialogUI();
}

async function saveWordFromForm() {
  if (savingWord) return;
  savingWord = true;
  try {
    const front = $('#fFront').value.trim().replace(/\s+/g, ' ');
    const back = $('#fBack').value.trim().replace(/\s+/g, ' ');
    const transcription = $('#fTranscription').value.trim();
    const example = $('#fExample').value.trim();
    const error = $('#wordFormError');

    if (audioDialogLoading) {
      error.textContent = 'Дождитесь загрузки аудио';
      return;
    }
    if (audioRecordingPending || (audioRecorder && audioRecorder.state !== 'inactive')) {
      error.textContent = 'Остановите запись перед сохранением';
      return;
    }
    if (!front || !back) {
      error.textContent = 'Заполните слово и перевод';
      return;
    }

    const targetId = editingId || newCardId || uid();
    let audioChanged = false;
    if (audioDraftDirty || audioDraftRemoved) {
      try {
        if (audioDraftRemoved || !audioDraft) {
          await deleteAudioRecord(targetId);
        } else {
          const duration = Math.max(0.1, asNumber(audioDraft.duration));
          let startMs = clamp(asNumber(audioDraft.startMs), 0, Math.max(0, duration * 1000 - 100));
          let endMs = asNumber(audioDraft.endMs) || duration * 1000;
          if (endMs <= startMs) endMs = duration * 1000;
          endMs = clamp(endMs, startMs + 100, duration * 1000);
          await putAudioRecord({
            cardId: String(targetId),
            blob: audioDraft.blob,
            mime: audioDraft.mime || audioDraft.blob.type || 'audio/webm',
            size: audioDraft.blob.size,
            duration,
            startMs: Math.round(startMs),
            endMs: Math.round(endMs),
            source: audioDraft.source === 'record' ? 'record' : 'file',
            fileName: audioDraft.fileName || '',
            updatedAt: Date.now()
          });
        }
        audioChanged = true;
      } catch (audioError) {
        console.warn('Не удалось сохранить аудио:', audioError);
        setAudioError('Не удалось сохранить аудио на устройстве');
        return;
      }
      audioDraftDirty = false;
      audioDraftRemoved = false;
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
        id: targetId,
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
        lastReviewedAt: 0,
        firstReviewedAt: 0,
        lapses: 0,
        lastRating: '',
        learnedAt: 0
      };
      cards.push(card);
      saveCards();
      toast(`Добавлено: ${front}`, 'success');
      if (!$('#view-study').hidden) {
        if (!current) startStudy(studyMode);
        else queue.push(card);
      }
    }

    $('#wordDialog').close();
    updateAll();
    if (current && String(current.id) === String(targetId)) {
      if (audioChanged) preloadAudioForCard(current);
      updateTrainingModeUI();
    }
  } finally {
    savingWord = false;
  }
}

/* ===== Удаление карточки ===== */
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
      if (hasCustomAudio(card.id)) deleteAudioForCard(card.id);
      updateAll();
      toast('Карточка удалена', 'success');
    },
    true
  );
}

/* ===== Контракт модуля «Слова» ===== */
function backupSettingsSnapshot() {
  return {
    theme: meta.theme,
    autoSpeak: meta.autoSpeak === true,
    trainingMode: meta.trainingMode === 'listening' ? 'listening' : 'normal'
  };
}

PG.registerModule({
  id: 'words',
  title: 'Слова',
  icon: 'Aa',
  tabs: [
    { id: 'study', label: 'Учить', icon: '▣' },
    { id: 'cards', label: 'Слова', icon: '☰' },
    { id: 'add', label: 'Добавить', icon: '＋', action: 'add' },
    { id: 'settings', label: 'Настройки', icon: '⚙' }
  ],
  getCount() { return cards.length; },
  hasData() { return cards.length > 0; },
  getBadge() {
    const due = dueTotal();
    return due > 0 ? `${due} к повторению` : 'Всё повторено';
  },
  refresh() {
    updateStats();
    const listView = $('#view-cards');
    if (listView && !listView.hidden) renderList();
    renderStreak();
    updateTrainingModeUI();
  },
  getBackupData(options = {}) {
    const vocabulary = {
      learnedCriterion: {
        minIntervalDays: LEARNED_MIN_INTERVAL,
        minRepetition: LEARNED_MIN_REPETITION
      },
      cards: cards.map(card => ({ ...card })),
      activityLog: activityList()
    };
    if (Array.isArray(options.audioManifest)) vocabulary.audio = options.audioManifest;
    return {
      count: cards.length,
      settings: backupSettingsSnapshot(),
      data: vocabulary
    };
  },
  applyBackup(data, mode = 'merge') {
    if (mode === 'replace') {
      cards = data.cards.map(card => ({ ...card }));
      saveCards();
      if (data.activity.length || data.hasActivityDomain) {
        replaceActivityRecords(data.activity);
        backfillLearnedCounts(new Set(data.missingLearnedDates || []));
        persistActivityRecords(activityList(), { replace: true });
      }
      return { added: 0, updated: 0 };
    }
    const result = mergeCardLists(cards, data.cards);
    cards = result.cards;
    saveCards();
    if (data.activity.length) {
      const merged = mergeActivityRecords(data.activity, new Set(data.missingLearnedDates || []));
      backfillLearnedCounts(merged.backfillDates);
      persistActivityRecords(activityList(), { replace: true });
    }
    return result;
  }
});
