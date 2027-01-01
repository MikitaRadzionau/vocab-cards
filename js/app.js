'use strict';

/* Poglyad · Точка входа: состояние, обработчики событий, запуск */

/* ===== Состояние ===== */
let cards = [];
let meta = { ...DEFAULT_META };
let queue = [];
let current = null;
let isFlipped = false;
let sessionRated = 0;
let speechVoices = [];
let preferredVoice = null;
let playbackUnlocked = false;
let autoSpokenForCard = false;
let listeningChecked = false;
let listeningCorrect = false;
let audioCardIds = new Set();
let mediaDb = null;
let mediaDbPromise = null;
let audioDraft = null;
let audioDraftDirty = false;
let audioDraftRemoved = false;
let audioDialogToken = 0;
let audioDialogLoading = false;
let audioRecordingPending = false;
let audioOriginalRecord = null;
let audioRecorder = null;
let audioRecorderStream = null;
let audioRecorderChunks = [];
let audioRecorderStartedAt = 0;
let audioRecorderTick = null;
let audioRecorderAutoStop = null;
let audioPreviewPlaying = false;
let currentAudioEl = null;
let currentAudioUrl = null;
let currentAudioCleanup = null;
let playToken = 0;
const audioRecordCache = new Map();
let editingId = null;
let newCardId = null;
let pendingImport = null;
let confirmAction = null;
let activeFilter = 'all';
let deferredInstallPrompt = null;
let activity = new Map();
let activityDb = null;
let activityDbPromise = null;
let activityWriteErrorShown = false;
let studyMode = 'due';
const todayDate = new Date();
let knownToday = localDateStamp(todayDate);
let calendarYear = todayDate.getFullYear();
let calendarMonth = todayDate.getMonth();
let selectedDate = localDateStamp(todayDate);
let statsPeriod = 'day';
let sport = createDefaultSportData();
let moreTab = 'words';
let sportCalendarYear = todayDate.getFullYear();
let sportCalendarMonth = todayDate.getMonth();
let sportSelectedDate = localDateStamp(todayDate);
let sportMoveContext = null;
let plankTimerRunning = false;
let plankTimerRemaining = PLANK_SECONDS;
let plankTimerEndsAt = 0;
let plankTimerInterval = null;
let plankAudioContext = null;
let scheduleDraft = null;
let scheduleEditorBuilt = false;
let scheduleEditorDirty = false;
let lastAppBadgeCount = -1;
let savingWord = false;
let health = createDefaultHealthData();
let weightPeriod = 'month';
let weightShowAll = false;
let editingWeightId = null;
let weightSelectedPointId = null;
let weightResizeTimer = null;
let weightFormToday = '';

/* ===== Обработчики событий ===== */
function bindEvents() {
  $('#tabbar')?.addEventListener('click', event => {
    const button = event.target instanceof Element ? event.target.closest('[data-tab]') : null;
    if (!button) return;
    showTab(button.dataset.tab);
  });
  $('#hubBackBtn')?.addEventListener('click', () => PG.goHub());
  window.addEventListener('popstate', () => PG.handlePopState());

  document.addEventListener('click', event => {
    if (!(event.target instanceof Element)) return;
    const openModuleBtn = event.target.closest('[data-open-module]');
    if (openModuleBtn) {
      event.preventDefault();
      PG.openModule(openModuleBtn.dataset.openModule);
      return;
    }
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
  $('#speakFrontBtn')?.addEventListener('click', event => {
    event.stopPropagation();
    if (current) playCardAudio(current);
  });
  $('#speakBackBtn')?.addEventListener('click', event => {
    event.stopPropagation();
    if (current) playCardAudio(current);
  });
  $('#listenFront')?.addEventListener('click', event => event.stopPropagation());
  $('#listenPlayBtn')?.addEventListener('click', event => {
    event.stopPropagation();
    if (!current) return;
    autoSpokenForCard = true;
    playCardAudio(current);
  });
  $('#listenFront')?.addEventListener('submit', event => {
    event.preventDefault();
    checkListeningAnswer();
  });
  $('#listenInput')?.addEventListener('input', () => {
    const input = $('#listenInput');
    if (input) input.classList.remove('invalid');
    const hint = $('#listenHint');
    if (hint) {
      hint.textContent = '';
      hint.classList.remove('error');
    }
  });
  $$('[data-training-mode]').forEach(button => {
    button.addEventListener('click', () => setTrainingMode(button.dataset.trainingMode));
  });
  $('#autoSpeakToggle')?.addEventListener('change', event => {
    setAutoSpeak(event.target.checked);
  });

  const unlockOptions = { capture: true, passive: true };
  document.addEventListener('pointerdown', handlePlaybackUnlock, unlockOptions);
  document.addEventListener('touchstart', handlePlaybackUnlock, unlockOptions);
  document.addEventListener('keydown', handlePlaybackUnlock, unlockOptions);
  document.addEventListener('click', handlePlaybackUnlock, unlockOptions);
  if (speechSupported) {
    refreshSpeechVoices();
    try {
      window.speechSynthesis.addEventListener('voiceschanged', refreshSpeechVoices);
    } catch {
      window.speechSynthesis.onvoiceschanged = refreshSpeechVoices;
    }
  }

  $('#difficultStudyBtn')?.addEventListener('click', () => showTab('study', { mode: 'difficult' }));
  $('#studyModeReset')?.addEventListener('click', () => startStudy('due'));

  $('#calPrev')?.addEventListener('click', () => shiftMonth(-1));
  $('#calNext')?.addEventListener('click', () => shiftMonth(1));
  $('#calGrid')?.addEventListener('click', event => {
    const button = event.target && typeof event.target.closest === 'function'
      ? event.target.closest('[data-date]')
      : null;
    if (!button || button.disabled) return;
    const key = button.dataset.date;
    if (!isValidDateKey(key) || key > localDateStamp()) return;
    selectedDate = key;
    renderCalendar();
  });
  $$('#statsPeriod [data-period]').forEach(button => {
    button.addEventListener('click', () => {
      const period = button.dataset.period;
      if (!['day', 'week', 'month'].includes(period)) return;
      statsPeriod = period;
      renderPeriodStats();
    });
  });

  document.addEventListener('keydown', event => {
    if (event.defaultPrevented) return;
    if (event.target instanceof Element && event.target.closest('input, textarea, select, button, a, [contenteditable="true"]')) return;
    if (PG.currentModule !== 'words' || PG.currentView !== 'study' || $('#view-study').hidden || $$('dialog[open]').length) return;

    if (event.code === 'Space' || event.key === 'Enter') {
      event.preventDefault();
      flipCard();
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

  $('#exportZipBtn')?.addEventListener('click', exportFullBackup);
  $('#importZipBtn')?.addEventListener('click', () => $('#importZipInput')?.click());
  $('#importZipInput')?.addEventListener('change', async event => {
    const input = event.target;
    const file = input.files && input.files[0];
    input.value = '';
    if (file) await handleImportZipFile(file);
  });

  /* Аудио в форме карточки */
  $('#audioRecordBtn')?.addEventListener('click', () => { startAudioRecording(); });
  $('#audioStopBtn')?.addEventListener('click', () => { stopAudioRecording(); });
  $('#audioPreviewBtn')?.addEventListener('click', () => { previewAudioDraft(); });
  $('#audioDeleteBtn')?.addEventListener('click', () => { deleteAudioDraft(); });
  $('#audioFileInput')?.addEventListener('change', async event => {
    const input = event.target;
    const file = input.files && input.files[0];
    input.value = '';
    if (file) await handleAudioFileSelected(file);
  });
  $('#audioTrimStart')?.addEventListener('change', updateAudioTrimFromInputs);
  $('#audioTrimEnd')?.addEventListener('change', updateAudioTrimFromInputs);
  $('#wordDialog')?.addEventListener('close', () => {
    const dialog = $('#wordDialog');
    if (dialog && dialog.open) return;
    cleanupAudioDialog();
    editingId = null;
    newCardId = null;
  });

  /* Вес и замеры */
  $('#weightPeriods')?.addEventListener('click', event => {
    const button = event.target instanceof Element ? event.target.closest('[data-weight-period]') : null;
    if (!button) return;
    const period = button.dataset.weightPeriod;
    if (!Object.prototype.hasOwnProperty.call(WEIGHT_PERIOD_LABELS, period) || weightPeriod === period) return;
    weightPeriod = period;
    renderWeight();
  });
  $('#weightChart')?.addEventListener('click', event => {
    const point = event.target instanceof Element ? event.target.closest('[data-weight-point]') : null;
    if (!point) return;
    selectWeightPoint(point.getAttribute('data-weight-point'));
  });
  $('#weightChart')?.addEventListener('keydown', event => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const point = event.target instanceof Element ? event.target.closest('[data-weight-point]') : null;
    if (!point) return;
    event.preventDefault();
    selectWeightPoint(point.getAttribute('data-weight-point'));
  });
  $('#weightForm')?.addEventListener('submit', event => {
    event.preventDefault();
    saveWeightFromForm();
  });
  $('#weightForm')?.addEventListener('input', event => {
    const error = $('#weightFormError');
    if (error) error.textContent = '';
    if (event.target && event.target.id === 'weightDateInput') updateWeightFormHint();
  });
  $('#weightDateInput')?.addEventListener('change', updateWeightFormHint);
  $('#weightCancelEdit')?.addEventListener('click', () => {
    resetWeightForm();
    renderWeight();
  });
  $('#weightShowAll')?.addEventListener('click', () => {
    weightShowAll = !weightShowAll;
    renderWeightList();
  });
  $$('#weightMode [data-weight-mode]').forEach(button => {
    button.addEventListener('click', () => setWeightCheckpointMode(button.dataset.weightMode));
  });
  $('#weightWeekday')?.addEventListener('change', event => {
    setWeightCheckpointDay(event.target.value);
  });
  $('#weightTargetInput')?.addEventListener('change', applyWeightTargetFromInput);
  $('#weightTargetInput')?.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      applyWeightTargetFromInput();
    }
  });
  window.addEventListener('resize', () => {
    if (weightResizeTimer) clearTimeout(weightResizeTimer);
    weightResizeTimer = setTimeout(() => {
      weightResizeTimer = null;
      if (PG.currentModule === 'sport' && PG.currentView === 'stats') renderWeightChart();
    }, 120);
  });

  /* Спорт и привычки */
  $('#sportTodayNote')?.addEventListener('input', event => setSportNote(localDateStamp(), event.target.value));
  $('#sportTodayStretch')?.addEventListener('change', event => setSportHabit(localDateStamp(), 'stretch', event.target.checked));
  $('#sportTodayPlank')?.addEventListener('change', event => setSportHabit(localDateStamp(), 'plank', event.target.checked));
  $('#plankTimerToggle')?.addEventListener('click', togglePlankTimer);
  $('#plankTimerReset')?.addEventListener('click', resetPlankTimer);
  $('#sportCalPrev')?.addEventListener('click', () => shiftSportMonth(-1));
  $('#sportCalNext')?.addEventListener('click', () => shiftSportMonth(1));
  $('#sportCalGrid')?.addEventListener('click', event => {
    const cell = event.target instanceof Element ? event.target.closest('[data-sport-date]') : null;
    if (!cell) return;
    selectSportDate(cell.dataset.sportDate);
  });
  $('#sportScheduleSave')?.addEventListener('click', saveScheduleFromEditor);
  $('#plankReminderTime')?.addEventListener('change', event => {
    const value = normalizeSportTime(event.target.value, '');
    if (!value) {
      event.target.value = sport.plankTime || DEFAULT_PLANK_TIME;
      return;
    }
    sport.plankTime = value;
    saveSport();
    event.target.value = value;
    toast(`Время напоминания о планке: ${value}`, 'success', 2400);
  });
  $('#exportWorkoutIcsBtn')?.addEventListener('click', exportWorkoutIcs);
  $('#exportPlankIcsBtn')?.addEventListener('click', exportPlankIcs);
  $('#sportMoveConfirm')?.addEventListener('click', confirmSportMove);
  $('#sportMoveCancel')?.addEventListener('click', closeSportMoveDialog);
  $('#sportMoveClose')?.addEventListener('click', closeSportMoveDialog);
  $('#sportMoveDate')?.addEventListener('change', () => {
    const error = $('#sportMoveError');
    if (error) error.textContent = '';
  });
  $('#sportMoveDialog')?.addEventListener('close', () => { sportMoveContext = null; });

  ['wordDialog', 'confirmDialog', 'importDialog', 'sportMoveDialog'].forEach(id => {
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
    if (document.hidden) {
      stopPlayback();
      return;
    }
    const dayChanged = refreshDayState();
    if (plankTimerRunning) plankTimerTick();
    updateStats();
    renderSettings();
    updateBackupBanner();
    renderStreak();
    renderSport();
    if (PG.currentModule === 'words' && PG.currentView === 'study' && !$('#view-study').hidden && (dayChanged || !current) && $$('dialog[open]').length === 0) startStudy(studyMode);
  });
}

/* ===== Запуск ===== */
async function init() {
  await loadAudioIndex();
  loadData();
  loadSport();
  loadHealth();
  await loadActivity();
  if (typeof loadExams === 'function') await loadExams();
  bindEvents();
  if (typeof initExamsEvents === 'function') initExamsEvents();
  applyTheme();
  updateStats();
  renderSettings();
  updateBackupBanner();
  renderStreak();
  renderSport();
  registerServiceWorker();
  if (typeof PG.startRouter === 'function') PG.startRouter();
}

init();
