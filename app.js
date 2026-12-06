/* MAT English-Version Exam Simulator — Core Application Logic (Full, Subject & Chapter Modes) */
(() => {
  'use strict';

  const APP_CONFIG = {
    dataBaseUrl: './data', // Works locally and on GitHub Pages automatically
    githubRepo: 'mahathirhossainoffice/for-dola',
  };

  // Locked Personal Candidate Constants (1st-Timer, SSC 5.00, HSC 4.67)
  const CANDIDATE = {
    sscGpa: 5.0,
    hscGpa: 4.67,
    sscMarks: 75.0,
    hscMarks: 116.75,
    baseGpaScore: 191.75,
    penalty: 0.0,
    passRatio: 0.4,       // 40% pass mark (40.00 / 100)
    secondsPerQuestion: 36, // Official DGME MAT pace: 60 mins / 100 Qs = 36s per Q
  };

  const SUBJECT_QUOTAS = {
    biology: 30,
    chemistry: 25,
    physics: 20,
    english: 15,
    gk: 10,
  };

  const SUBJECT_LABELS = {
    biology: 'Biology',
    chemistry: 'Chemistry',
    physics: 'Physics',
    english: 'English',
    gk: 'General Knowledge',
  };

  const SUBJECT_KEYS = ['biology', 'chemistry', 'physics', 'english', 'gk'];
  const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

  const STORAGE_KEYS = {
    seenIds: 'mat_seen_ids_v1',
    activeExam: 'mat_active_exam_v1',
    history: 'mat_exam_history_v1',
  };

  // Application State
  const state = {
    manifest: null,
    bank: {
      biology: [],
      chemistry: [],
      physics: [],
      english: [],
      gk: [],
    },
    selectedMode: 'full', // 'full' | 'subject' | 'chapter'
    subjectModeSubject: 'biology',
    subjectModeCount: 50,
    chapterModeSubject: 'biology',
    chapterModeSelected: new Set(),
    chapterModeCount: '25',
    activeExam: null,
    timerInterval: null,
    omrFilter: 'all',
    lastResult: null,
    reviewFilter: 'all',
    reviewSubject: 'all',
    toastTimeout: null,
  };

  /* ===================== INDEXEDDB CACHE LAYER ===================== */
  const IDB_NAME = 'mat_question_bank_db';
  const IDB_STORE = 'kv';

  function openIdb() {
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) {
        reject(new Error('IndexedDB unavailable'));
        return;
      }
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbGet(key) {
    try {
      const db = await openIdb();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(key);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    } catch {
      return null;
    }
  }

  async function idbSet(key, value) {
    try {
      const db = await openIdb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(value, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      // Non-fatal fallback
    }
  }

  /* ===================== LOCALSTORAGE HELPERS ===================== */
  function getSeenIds() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.seenIds);
      const arr = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(arr) ? arr : []);
    } catch {
      return new Set();
    }
  }

  function saveSeenIds(setObj) {
    try {
      localStorage.setItem(STORAGE_KEYS.seenIds, JSON.stringify(Array.from(setObj)));
    } catch {
      // Ignore quota errors
    }
  }

  function loadActiveExam() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.activeExam);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function saveActiveExam(examObj) {
    try {
      if (examObj) {
        localStorage.setItem(STORAGE_KEYS.activeExam, JSON.stringify(examObj));
      } else {
        localStorage.removeItem(STORAGE_KEYS.activeExam);
      }
    } catch {
      // Ignore quota errors
    }
  }

  function loadHistory() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.history);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  }

  function saveHistory(arr) {
    try {
      localStorage.setItem(STORAGE_KEYS.history, JSON.stringify(arr.slice(0, 40)));
    } catch {
      // Ignore quota errors
    }
  }

  /* ===================== UTILITIES ===================== */
  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function shuffleArray(items) {
    const arr = items.slice();
    for (let i = arr.length - 1; i > 0; i -= 1) {
      let j;
      if (window.crypto && window.crypto.getRandomValues) {
        const buf = new Uint32Array(1);
        window.crypto.getRandomValues(buf);
        j = buf[0] % (i + 1);
      } else {
        j = Math.floor(Math.random() * (i + 1));
      }
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function formatDuration(ms) {
    const totalSec = Math.max(0, Math.ceil(ms / 1000));
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }

  function formatMinutesShort(qCount) {
    const totalSec = qCount * CANDIDATE.secondsPerQuestion;
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return secs === 0 ? `${mins} Mins` : `${mins}m ${secs}s`;
  }

  function formatDateShort(isoStr) {
    if (!isoStr) return '—';
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return isoStr;
    return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  }

  function showToast(message, durationMs = 2600) {
    const el = document.getElementById('toast');
    el.textContent = message;
    el.hidden = false;
    if (state.toastTimeout) clearTimeout(state.toastTimeout);
    state.toastTimeout = setTimeout(() => {
      el.hidden = true;
    }, durationMs);
  }

  function showView(viewId) {
    ['view-lobby', 'view-exam', 'view-results'].forEach((id) => {
      document.getElementById(id).hidden = id !== viewId;
    });
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function getChaptersForSubject(subjectKey) {
    const deck = state.bank[subjectKey] || [];
    const seenIds = getSeenIds();
    const map = new Map();
    for (const q of deck) {
      const chap = (q.chapter || 'General').trim();
      if (!map.has(chap)) map.set(chap, { name: chap, total: 0, unseen: 0 });
      const entry = map.get(chap);
      entry.total += 1;
      if (!seenIds.has(q.id)) entry.unseen += 1;
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }

  /* ===================== QUESTION BANK SYNC ===================== */
  async function loadCachedBank() {
    const cachedManifest = await idbGet('manifest');
    if (!cachedManifest) return false;
    const bank = {};
    for (const key of SUBJECT_KEYS) {
      const list = await idbGet(`subject_${key}`);
      if (!Array.isArray(list)) return false;
      bank[key] = list;
    }
    state.manifest = cachedManifest;
    state.bank = bank;
    return true;
  }

  async function syncQuestionBank(explicitClick = false) {
    const syncBtn = document.getElementById('btn-sync-bank');
    if (explicitClick) {
      syncBtn.disabled = true;
      syncBtn.textContent = 'Syncing…';
    }

    try {
      const bust = `?t=${Date.now()}`;
      const manifestResp = await fetch(`${APP_CONFIG.dataBaseUrl}/manifest.json${bust}`, { cache: 'no-store' });
      if (!manifestResp.ok) throw new Error(`Manifest HTTP ${manifestResp.status}`);
      const remoteManifest = await manifestResp.json();

      if (remoteManifest.githubRepo && !APP_CONFIG.githubRepo) {
        APP_CONFIG.githubRepo = remoteManifest.githubRepo;
      }

      const needsDownload =
        !state.manifest ||
        state.manifest.version !== remoteManifest.version ||
        state.manifest.updatedAt !== remoteManifest.updatedAt ||
        SUBJECT_KEYS.some((k) => !state.bank[k] || state.bank[k].length === 0);

      if (needsDownload) {
        const fetched = await Promise.all(
          SUBJECT_KEYS.map(async (key) => {
            const r = await fetch(`${APP_CONFIG.dataBaseUrl}/${key}.json${bust}`, { cache: 'no-store' });
            if (!r.ok) throw new Error(`${key}.json HTTP ${r.status}`);
            return [key, await r.json()];
          })
        );

        const nextBank = {};
        for (const [key, list] of fetched) {
          nextBank[key] = Array.isArray(list) ? list : [];
          await idbSet(`subject_${key}`, nextBank[key]);
        }
        await idbSet('manifest', remoteManifest);
        state.manifest = remoteManifest;
        state.bank = nextBank;

        if (explicitClick) {
          showToast(`Question bank synced — Version ${remoteManifest.version} (${remoteManifest.total} questions)`);
        }
      } else if (explicitClick) {
        showToast(`Already up to date — Version ${remoteManifest.version} (${remoteManifest.total} questions)`);
      }
    } catch (err) {
      if (explicitClick) {
        showToast(`Sync failed (using offline cache if available): ${err.message}`, 3600);
      }
    } finally {
      if (explicitClick) {
        syncBtn.disabled = false;
        syncBtn.textContent = 'Sync Latest Questions';
      }
      renderLobby();
    }
  }

  /* ===================== LOBBY & MODE SELECTOR RENDERING ===================== */
  function isFullBankReady() {
    return SUBJECT_KEYS.every((key) => (state.bank[key] || []).length >= SUBJECT_QUOTAS[key]);
  }

  function renderSubjectModeSelect() {
    const sel = document.getElementById('subj-exam-select');
    const seenIds = getSeenIds();
    sel.innerHTML = SUBJECT_KEYS.map((key) => {
      const deck = state.bank[key] || [];
      const unseen = deck.filter((q) => !seenIds.has(q.id)).length;
      const chapCount = new Set(deck.map((q) => (q.chapter || 'General').trim())).size;
      return `<option value="${key}">${escapeHtml(SUBJECT_LABELS[key])} (${deck.length} MCQs · ${unseen} unseen · ${chapCount} ch.)</option>`;
    }).join('');
    sel.value = state.subjectModeSubject;
    document.getElementById('subj-exam-count').value = String(state.subjectModeCount);
  }

  function renderChapterChecklist(resetToFirst = false) {
    const chapters = getChaptersForSubject(state.chapterModeSubject);
    const validNames = new Set(chapters.map((c) => c.name));

    if (resetToFirst) {
      state.chapterModeSelected = new Set(chapters.length > 0 ? [chapters[0].name] : []);
    } else {
      // Remove stale selections; if none remain and chapters exist, default to first
      for (const name of Array.from(state.chapterModeSelected)) {
        if (!validNames.has(name)) state.chapterModeSelected.delete(name);
      }
      if (state.chapterModeSelected.size === 0 && chapters.length > 0) {
        state.chapterModeSelected.add(chapters[0].name);
      }
    }

    const listEl = document.getElementById('chap-exam-list');
    if (chapters.length === 0) {
      listEl.innerHTML = '<p class="helper-text">No chapters loaded yet.</p>';
      return;
    }

    listEl.innerHTML = chapters.map((c) => {
      const checked = state.chapterModeSelected.has(c.name);
      return `
        <label class="chap-check-row">
          <span class="chap-check-left">
            <input type="checkbox" class="chap-checkbox" value="${escapeHtml(c.name)}" ${checked ? 'checked' : ''} />
            <span class="chap-check-name" title="${escapeHtml(c.name)}">${escapeHtml(c.name)}</span>
          </span>
          <span class="chap-check-meta">${c.total} MCQs (${c.unseen} unseen)</span>
        </label>
      `;
    }).join('');
  }

  function getSelectedChapterPool() {
    const deck = state.bank[state.chapterModeSubject] || [];
    if (state.chapterModeSelected.size === 0) return [];
    return deck.filter((q) => state.chapterModeSelected.has((q.chapter || 'General').trim()));
  }

  function updateModePanelsAndCTA() {
    const modes = ['full', 'subject', 'chapter'];
    modes.forEach((m) => {
      const tab = document.getElementById(`mode-tab-${m}`);
      const panel = document.getElementById(`panel-mode-${m}`);
      const active = state.selectedMode === m;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
      panel.hidden = !active;
    });

    const startBtn = document.getElementById('btn-start-exam');
    const helper = document.getElementById('start-helper-text');

    if (state.selectedMode === 'full') {
      if (isFullBankReady()) {
        startBtn.disabled = false;
        startBtn.textContent = 'Start Full 100-Mark MAT Exam (60 Mins)';
        helper.textContent = 'Draws 100 randomly mixed unseen-first questions across all 5 subjects & chapters.';
      } else {
        startBtn.disabled = true;
        startBtn.textContent = 'Start Full 100-Mark MAT Exam (60 Mins)';
        helper.textContent = 'Question bank needs at least 30 Bio, 25 Chem, 20 Phy, 15 Eng, and 10 GK questions.';
      }
      return;
    }

    if (state.selectedMode === 'subject') {
      const deck = state.bank[state.subjectModeSubject] || [];
      const actualCount = Math.min(state.subjectModeCount, deck.length);
      const label = SUBJECT_LABELS[state.subjectModeSubject];
      if (actualCount > 0) {
        startBtn.disabled = false;
        startBtn.textContent = `Start ${label} Exam (${actualCount} MCQs · ${formatMinutesShort(actualCount)})`;
        helper.textContent = `Balanced across all ${new Set(deck.map((q) => q.chapter)).size} ${label} chapters · Strict Black-Ink OMR Lock.`;
      } else {
        startBtn.disabled = true;
        startBtn.textContent = `Start ${label} Exam`;
        helper.textContent = 'No questions available for this subject yet.';
      }
      return;
    }

    // Chapter-Wise Mode
    const pool = getSelectedChapterPool();
    const selCount = state.chapterModeSelected.size;
    if (selCount === 0 || pool.length === 0) {
      startBtn.disabled = true;
      startBtn.textContent = 'Start Chapter Exam';
      helper.textContent = 'Select at least one chapter above to begin.';
      return;
    }

    const req = state.chapterModeCount === 'all' ? 100 : Number(state.chapterModeCount);
    const actualCount = Math.min(req, pool.length, 100);
    const subjLabel = SUBJECT_LABELS[state.chapterModeSubject];
    startBtn.disabled = false;
    startBtn.textContent = `Start Chapter Exam (${actualCount} MCQs · ${formatMinutesShort(actualCount)})`;
    helper.textContent = `${subjLabel} · ${selCount} chapter${selCount > 1 ? 's' : ''} selected (${pool.length} MCQs available) · Strict Black-Ink OMR Lock.`;
  }

  function renderLobby() {
    const manifest = state.manifest;
    const seenIds = getSeenIds();

    document.getElementById('bank-version').textContent = manifest ? manifest.version : 'Not Loaded';
    document.getElementById('bank-updated').textContent = manifest ? formatDateShort(manifest.updatedAt) : '—';
    const totalCount = SUBJECT_KEYS.reduce((acc, k) => acc + (state.bank[k]?.length || 0), 0);
    document.getElementById('bank-total').textContent = String(totalCount);
    document.getElementById('bank-sample-badge').hidden = !(manifest && manifest.isSample);

    // Subject stats grid
    const statsContainer = document.getElementById('bank-subject-stats');
    statsContainer.innerHTML = SUBJECT_KEYS.map((key) => {
      const list = state.bank[key] || [];
      const unseenCount = list.filter((q) => !seenIds.has(q.id)).length;
      const chapCount = new Set(list.map((q) => (q.chapter || 'General').trim())).size;
      return `
        <div class="subject-stat-tile">
          <h3>${escapeHtml(SUBJECT_LABELS[key])}</h3>
          <div class="stat-numbers">
            <span>Total: <strong>${list.length}</strong></span>
            <span>Unseen: <strong>${unseenCount}</strong></span>
          </div>
          <div class="stat-quota">${chapCount} chapters · ${SUBJECT_QUOTAS[key]}/full exam</div>
        </div>
      `;
    }).join('');

    renderSubjectModeSelect();
    document.getElementById('chap-exam-subject').value = state.chapterModeSubject;
    document.getElementById('chap-exam-count').value = String(state.chapterModeCount);
    renderChapterChecklist(false);
    updateModePanelsAndCTA();

    // Resume ongoing exam banner
    const saved = loadActiveExam();
    const resumeBanner = document.getElementById('resume-banner');
    if (saved && Array.isArray(saved.questions) && saved.questions.length > 0) {
      const answered = Object.keys(saved.answers || {}).length;
      const total = saved.questions.length;
      const remMs = Math.max(0, saved.endTimeMs - Date.now());
      document.getElementById('resume-banner-detail').textContent =
        `${saved.title || 'MAT Exam'} — ${answered}/${total} answered · ${formatDuration(remMs)} remaining on the clock.`;
      resumeBanner.hidden = false;
    } else {
      resumeBanner.hidden = true;
    }

    // Past Exam History
    const history = loadHistory();
    const historySection = document.getElementById('history-section');
    const historyBody = document.getElementById('history-list');
    if (history.length > 0) {
      historySection.hidden = false;
      historyBody.innerHTML = history.map((h) => {
        const maxM = h.maxMarks || 100;
        const label = h.title || 'Full MAT (100)';
        return `
          <tr>
            <td>${escapeHtml(formatDateShort(h.submittedAt))}</td>
            <td>${escapeHtml(label)}</td>
            <td><strong>${h.writtenScore.toFixed(2)}</strong> / ${maxM}</td>
            <td><strong>${h.totalMerit.toFixed(2)}</strong> / 300</td>
            <td><span class="status-tag ${h.passed ? 'status-correct' : 'status-wrong'}">${h.passed ? 'PASSED' : 'BELOW 40%'}</span></td>
            <td>${h.correct} / ${h.wrong} / ${h.skipped}</td>
            <td>${escapeHtml(h.timeTaken)}</td>
          </tr>
        `;
      }).join('');
    } else {
      historySection.hidden = true;
    }
  }

  /* ===================== CHAPTER-STRATIFIED UNSEEN-FIRST DEALER ===================== */
  function pickChapterStratified(items, count) {
    if (count <= 0 || items.length === 0) return [];
    const buckets = new Map();
    for (const q of items) {
      const chap = (q.chapter || 'General').trim();
      if (!buckets.has(chap)) buckets.set(chap, []);
      buckets.get(chap).push(q);
    }

    const chapterKeys = shuffleArray(Array.from(buckets.keys()));
    const shuffledQueues = chapterKeys.map((k) => shuffleArray(buckets.get(k)));

    const picked = [];
    let progress = true;
    while (picked.length < count && progress) {
      progress = false;
      for (const queue of shuffledQueues) {
        if (picked.length >= count) break;
        if (queue.length > 0) {
          picked.push(queue.pop());
          progress = true;
        }
      }
    }
    return picked;
  }

  function pickUnseenFirstStratified(deck, count) {
    const seenIds = getSeenIds();
    const unseen = deck.filter((q) => !seenIds.has(q.id));
    const seen = deck.filter((q) => seenIds.has(q.id));
    let picked = pickChapterStratified(unseen, count);
    if (picked.length < count) {
      picked = picked.concat(pickChapterStratified(seen, count - picked.length));
    }
    return shuffleArray(picked);
  }

  function buildFullExamQuestions() {
    const selected = [];
    for (const key of SUBJECT_KEYS) {
      const quota = SUBJECT_QUOTAS[key];
      const deck = state.bank[key] || [];
      selected.push(...pickUnseenFirstStratified(deck, quota));
    }
    return shuffleArray(selected);
  }

  function buildExamConfigFromLobby() {
    if (state.selectedMode === 'full') {
      return { mode: 'full' };
    }
    if (state.selectedMode === 'subject') {
      return {
        mode: 'subject',
        subject: state.subjectModeSubject,
        requestedCount: state.subjectModeCount,
      };
    }
    return {
      mode: 'chapter',
      subject: state.chapterModeSubject,
      chapters: Array.from(state.chapterModeSelected),
      requestedCount: state.chapterModeCount,
    };
  }

  function startConfiguredExam(config) {
    let questions = [];
    let title = 'MBBS / BDS Admission Test';

    if (config.mode === 'full') {
      if (!isFullBankReady()) {
        showToast('Question bank is not ready yet.');
        return;
      }
      questions = buildFullExamQuestions();
      title = 'Full 100-Mark MAT Exam';
    } else if (config.mode === 'subject') {
      const deck = state.bank[config.subject] || [];
      const count = Math.min(Number(config.requestedCount) || 50, deck.length);
      if (count <= 0) {
        showToast('No questions available for this subject.');
        return;
      }
      questions = pickUnseenFirstStratified(deck, count);
      title = `${SUBJECT_LABELS[config.subject]} Subject Exam (${count} Qs)`;
    } else if (config.mode === 'chapter') {
      const deck = state.bank[config.subject] || [];
      const chapSet = new Set(config.chapters || []);
      const pool = deck.filter((q) => chapSet.has((q.chapter || 'General').trim()));
      const req = config.requestedCount === 'all' ? 100 : (Number(config.requestedCount) || 25);
      const count = Math.min(req, pool.length, 100);
      if (count <= 0) {
        showToast('Please select at least one chapter with available questions.');
        return;
      }
      questions = pickUnseenFirstStratified(pool, count);
      const chapTitle = config.chapters.length === 1
        ? config.chapters[0]
        : `${config.chapters.length} Chapters`;
      title = `${SUBJECT_LABELS[config.subject]} · ${chapTitle} (${count} Qs)`;
    }

    const durationMs = questions.length * CANDIDATE.secondsPerQuestion * 1000;
    const now = Date.now();
    state.activeExam = {
      examId: `MAT-${now}`,
      mode: config.mode,
      title,
      examConfig: config,
      durationMs,
      startedAtMs: now,
      endTimeMs: now + durationMs,
      questions,
      answers: {},
    };
    saveActiveExam(state.activeExam);
    enterExamHall();
  }

  function resumeSavedExam() {
    const saved = loadActiveExam();
    if (!saved || !Array.isArray(saved.questions) || saved.questions.length === 0) {
      renderLobby();
      return;
    }
    state.activeExam = saved;
    if (Date.now() >= saved.endTimeMs) {
      finalizeExam(true);
      return;
    }
    enterExamHall();
  }

  /* ===================== LIVE EXAM HALL & STRICT OMR LOCK ===================== */
  function enterExamHall() {
    const exam = state.activeExam;
    state.omrFilter = 'all';
    updateOmrFilterButtons();

    document.getElementById('exam-title-main').textContent = exam.title || 'MBBS / BDS Admission Test';
    document.getElementById('exam-total-count').textContent = String(exam.questions.length);
    document.getElementById('omr-sidebar-title').textContent = `OMR Sheet (1–${exam.questions.length})`;

    showView('view-exam');
    renderExamQuestions();
    renderOmrGrid();
    updateExamCounters();
    startExamTimer();
  }

  function renderExamQuestions() {
    const container = document.getElementById('questions-container');
    const exam = state.activeExam;

    // Deliberately omit subject/chapter/answer/explanation from live DOM
    container.innerHTML = exam.questions.map((q, idx) => {
      const num = idx + 1;
      const lockedAnswer = exam.answers[idx];
      const isLocked = lockedAnswer !== undefined;

      const optionsHtml = q.options.map((optText, optIdx) => {
        const isInked = isLocked && lockedAnswer === optIdx;
        const classes = ['option-btn'];
        if (isLocked) classes.push('locked-option');
        if (isInked) classes.push('is-inked');
        return `
          <button
            type="button"
            class="${classes.join(' ')}"
            data-qidx="${idx}"
            data-optidx="${optIdx}"
            aria-pressed="${isInked ? 'true' : 'false'}"
            aria-disabled="${isLocked ? 'true' : 'false'}"
          >
            <span class="omr-bubble">${OPTION_LETTERS[optIdx]}</span>
            <span class="option-text">${escapeHtml(optText)}</span>
          </button>
        `;
      }).join('');

      return `
        <article id="q-card-${num}" class="question-card ${isLocked ? 'is-locked' : ''}" data-qidx="${idx}">
          <div class="q-header">
            <span class="q-number">Question ${num}</span>
            <span class="q-lock-badge" ${isLocked ? '' : 'hidden'}>INK LOCKED</span>
          </div>
          <p class="q-stem">${escapeHtml(q.question)}</p>
          <div class="options-grid">${optionsHtml}</div>
        </article>
      `;
    }).join('');
  }

  function handleOptionClick(event) {
    const btn = event.target.closest('.option-btn');
    if (!btn || !state.activeExam) return;

    const qIdx = Number(btn.dataset.qidx);
    const optIdx = Number(btn.dataset.optidx);
    if (Number.isNaN(qIdx) || Number.isNaN(optIdx)) return;

    const card = document.getElementById(`q-card-${qIdx + 1}`);

    // STRICT PERMANENT BLACK-INK OMR LOCK
    if (state.activeExam.answers[qIdx] !== undefined) {
      if (card) {
        card.classList.remove('shake-lock');
        void card.offsetWidth;
        card.classList.add('shake-lock');
      }
      showToast('OMR Locked: Filled bubbles cannot be changed', 2000);
      return;
    }

    state.activeExam.answers[qIdx] = optIdx;
    saveActiveExam(state.activeExam);

    if (card) {
      card.classList.add('is-locked');
      const badge = card.querySelector('.q-lock-badge');
      if (badge) badge.hidden = false;

      card.querySelectorAll('.option-btn').forEach((optBtn) => {
        const idxVal = Number(optBtn.dataset.optidx);
        optBtn.classList.add('locked-option');
        optBtn.setAttribute('aria-disabled', 'true');
        if (idxVal === optIdx) {
          optBtn.classList.add('is-inked');
          optBtn.setAttribute('aria-pressed', 'true');
        }
      });
    }

    updateExamCounters();
    renderOmrGrid();
  }

  function updateExamCounters() {
    if (!state.activeExam) return;
    const answered = Object.keys(state.activeExam.answers).length;
    const total = state.activeExam.questions.length;
    document.getElementById('exam-answered-count').textContent = String(answered);
    document.getElementById('exam-skipped-count').textContent = String(total - answered);
  }

  function updateOmrFilterButtons() {
    document.getElementById('omr-filter-all').classList.toggle('active', state.omrFilter === 'all');
    document.getElementById('omr-filter-unanswered').classList.toggle('active', state.omrFilter === 'unanswered');
    document.getElementById('omr-filter-answered').classList.toggle('active', state.omrFilter === 'answered');
  }

  function renderOmrGrid() {
    if (!state.activeExam) return;
    const grid = document.getElementById('omr-grid');
    const answers = state.activeExam.answers;
    const cells = [];

    for (let i = 0; i < state.activeExam.questions.length; i += 1) {
      const inked = answers[i] !== undefined;
      if (state.omrFilter === 'unanswered' && inked) continue;
      if (state.omrFilter === 'answered' && !inked) continue;
      const num = i + 1;
      cells.push(
        `<button type="button" class="omr-cell ${inked ? 'inked' : ''}" data-jump="${num}" title="Jump to Question ${num}">${num}</button>`
      );
    }

    grid.innerHTML = cells.length
      ? cells.join('')
      : '<p class="helper-text" style="grid-column: 1 / -1;">No questions in this filter.</p>';
  }

  function startExamTimer() {
    stopExamTimer();
    const durationMs = state.activeExam.durationMs || (state.activeExam.questions.length * CANDIDATE.secondsPerQuestion * 1000);
    const warnMs = Math.min(10 * 60 * 1000, durationMs * 0.25);
    const critMs = Math.min(3 * 60 * 1000, durationMs * 0.1);

    const tick = () => {
      if (!state.activeExam) return;
      const remainingMs = Math.max(0, state.activeExam.endTimeMs - Date.now());
      const timerEl = document.getElementById('exam-timer');
      const boxEl = document.getElementById('timer-box');

      timerEl.textContent = formatDuration(remainingMs);
      boxEl.classList.toggle('timer-warn', remainingMs <= warnMs && remainingMs > critMs);
      boxEl.classList.toggle('timer-critical', remainingMs <= critMs);

      if (remainingMs <= 0) {
        stopExamTimer();
        finalizeExam(true);
      }
    };

    tick();
    state.timerInterval = setInterval(tick, 250);
  }

  function stopExamTimer() {
    if (state.timerInterval) {
      clearInterval(state.timerInterval);
      state.timerInterval = null;
    }
  }

  /* ===================== FINALIZE & MERIT CALCULATION ===================== */
  function openSubmitModal() {
    if (!state.activeExam) return;
    const total = state.activeExam.questions.length;
    const answered = Object.keys(state.activeExam.answers).length;
    const unanswered = total - answered;
    document.getElementById('submit-modal-summary').textContent =
      `You have answered ${answered} of ${total} questions (${unanswered} unanswered). Submit exam now?`;
    document.getElementById('modal-submit').hidden = false;
  }

  function closeSubmitModal() {
    document.getElementById('modal-submit').hidden = true;
  }

  function finalizeExam(autoSubmitted = false) {
    if (!state.activeExam) return;
    stopExamTimer();
    closeSubmitModal();
    document.getElementById('omr-sidebar').classList.remove('open');

    const exam = state.activeExam;
    const mode = exam.mode || 'full';
    const maxMarks = exam.questions.length;
    const durationMs = exam.durationMs || (maxMarks * CANDIDATE.secondsPerQuestion * 1000);
    const elapsedMs = Math.min(durationMs, Math.max(0, Date.now() - exam.startedAtMs));
    const timeTaken = formatDuration(elapsedMs);

    let correctCount = 0;
    let wrongCount = 0;
    let skippedCount = 0;

    const subjectStats = {};
    for (const key of SUBJECT_KEYS) {
      subjectStats[key] = { total: 0, correct: 0, wrong: 0, skipped: 0, net: 0 };
    }
    const chapterStats = {};

    const reviewItems = exam.questions.map((q, idx) => {
      const userAnswer = exam.answers[idx];
      let status = 'skipped';
      subjectStats[q.subject].total += 1;

      const chapName = (q.chapter || 'General').trim();
      if (!chapterStats[chapName]) {
        chapterStats[chapName] = { total: 0, correct: 0, wrong: 0, skipped: 0, net: 0 };
      }
      chapterStats[chapName].total += 1;

      if (userAnswer === undefined) {
        skippedCount += 1;
        subjectStats[q.subject].skipped += 1;
        chapterStats[chapName].skipped += 1;
      } else if (userAnswer === q.answer) {
        status = 'correct';
        correctCount += 1;
        subjectStats[q.subject].correct += 1;
        chapterStats[chapName].correct += 1;
      } else {
        status = 'wrong';
        wrongCount += 1;
        subjectStats[q.subject].wrong += 1;
        chapterStats[chapName].wrong += 1;
      }

      return {
        num: idx + 1,
        questionObj: q,
        userAnswer,
        status,
      };
    });

    for (const key of SUBJECT_KEYS) {
      const s = subjectStats[key];
      s.net = Number((s.correct * 1.0 - s.wrong * 0.25).toFixed(2));
    }
    for (const c of Object.values(chapterStats)) {
      c.net = Number((c.correct * 1.0 - c.wrong * 0.25).toFixed(2));
    }

    const writtenScore = Number((correctCount * 1.0 - wrongCount * 0.25).toFixed(2));
    const passMark = Number((maxMarks * CANDIDATE.passRatio).toFixed(2));
    const passed = writtenScore >= passMark;
    const scaledWritten100 = maxMarks > 0 ? Number(((writtenScore / maxMarks) * 100).toFixed(2)) : 0;
    const meritWritten = mode === 'full' ? writtenScore : scaledWritten100;
    const totalMerit = Number((CANDIDATE.baseGpaScore + meritWritten - CANDIDATE.penalty).toFixed(2));
    const attempted = correctCount + wrongCount;
    const accuracyPct = attempted > 0 ? Math.round((correctCount / attempted) * 100) : 0;

    // Mark all faced questions as seen for unseen-first future exams
    const seenIds = getSeenIds();
    exam.questions.forEach((q) => seenIds.add(q.id));
    saveSeenIds(seenIds);

    // Save compact attempt to history
    const history = loadHistory();
    history.unshift({
      examId: exam.examId,
      mode,
      title: exam.title || 'Full 100-Mark MAT Exam',
      maxMarks,
      submittedAt: new Date().toISOString(),
      writtenScore,
      totalMerit,
      passed,
      correct: correctCount,
      wrong: wrongCount,
      skipped: skippedCount,
      timeTaken,
    });
    saveHistory(history);

    // Clear active exam
    state.activeExam = null;
    saveActiveExam(null);

    state.lastResult = {
      mode,
      title: exam.title || 'Full 100-Mark MAT Exam',
      examConfig: exam.examConfig || { mode: 'full' },
      maxMarks,
      passMark,
      scaledWritten100,
      autoSubmitted,
      writtenScore,
      passed,
      totalMerit,
      correctCount,
      wrongCount,
      skippedCount,
      accuracyPct,
      timeTaken,
      subjectStats,
      chapterStats,
      reviewItems,
    };

    state.reviewFilter = 'all';
    state.reviewSubject = 'all';
    document.getElementById('rev-subject-select').value = 'all';
    renderResults();
    showView('view-results');
  }

  /* ===================== RESULTS & REVIEW RENDERING ===================== */
  function renderResults() {
    const res = state.lastResult;
    if (!res) return;

    const isFull = res.mode === 'full';
    document.getElementById('auto-submit-banner').hidden = !res.autoSubmitted;
    document.getElementById('res-hero-badge').textContent = isFull
      ? 'OFFICIAL MERIT SCORECARD'
      : (res.mode === 'subject' ? 'SUBJECT-WISE EXAM SCORECARD' : 'CHAPTER-WISE EXAM SCORECARD');
    document.getElementById('res-exam-title').textContent = res.title;
    document.getElementById('btn-retake-exam').textContent = isFull
      ? 'Start Another Fresh 100-Mark Exam'
      : `Retake Fresh ${res.title}`;

    document.getElementById('res-written-score').textContent = `${res.writtenScore.toFixed(2)} / ${res.maxMarks.toFixed(2)}`;
    document.getElementById('res-pass-threshold').textContent = `Pass threshold: ${res.passMark.toFixed(2)} (40%)`;

    document.getElementById('res-merit-label').textContent = isFull ? 'Ultimate Merit Score' : 'Projected Merit Pace';
    document.getElementById('res-total-merit').textContent = `${res.totalMerit.toFixed(2)} / 300.00`;
    document.getElementById('res-merit-note').textContent = isFull
      ? 'Written + Locked GPA'
      : `Scaled ${res.scaledWritten100.toFixed(2)}/100 Written + 191.75 GPA`;

    const badge = document.getElementById('res-pass-badge');
    badge.className = `pass-badge ${res.passed ? 'passed' : 'failed'}`;
    if (isFull) {
      badge.textContent = res.passed
        ? 'PASSED (≥ 40.00 Eligible)'
        : 'DISQUALIFIED (< 40.00 Pass Mark)';
    } else {
      badge.textContent = res.passed
        ? `PASSED PACE (≥ ${res.passMark.toFixed(2)})`
        : `BELOW PASS PACE (< ${res.passMark.toFixed(2)})`;
    }

    document.getElementById('res-correct').textContent = String(res.correctCount);
    document.getElementById('res-wrong').textContent = String(res.wrongCount);
    document.getElementById('res-skipped').textContent = String(res.skippedCount);
    document.getElementById('res-accuracy').textContent = `${res.accuracyPct}%`;
    document.getElementById('res-time-taken').textContent = res.timeTaken;

    // Breakdown table: 5 Subjects for Full MAT, Chapter-Wise for Subject/Chapter exams
    const tbody = document.getElementById('res-subject-breakdown');
    if (isFull) {
      document.getElementById('res-breakdown-heading').textContent = 'Subject-Wise Performance Breakdown';
      document.getElementById('res-breakdown-col1').textContent = 'Subject';
      tbody.innerHTML = SUBJECT_KEYS.map((key) => {
        const s = res.subjectStats[key];
        const att = s.correct + s.wrong;
        const acc = att > 0 ? `${Math.round((s.correct / att) * 100)}%` : '—';
        return `
          <tr>
            <td><strong>${escapeHtml(SUBJECT_LABELS[key])}</strong></td>
            <td>${s.total}</td>
            <td>${s.correct}</td>
            <td>${s.wrong}</td>
            <td>${s.skipped}</td>
            <td><strong>${s.net.toFixed(2)}</strong> / ${s.total}</td>
            <td>${acc}</td>
          </tr>
        `;
      }).join('');
    } else {
      document.getElementById('res-breakdown-heading').textContent = 'Chapter-Wise Performance Breakdown';
      document.getElementById('res-breakdown-col1').textContent = 'Chapter';
      const rows = Object.entries(res.chapterStats).sort((a, b) => b[1].total - a[1].total || a[0].localeCompare(b[0]));
      tbody.innerHTML = rows.map(([chapName, s]) => {
        const att = s.correct + s.wrong;
        const acc = att > 0 ? `${Math.round((s.correct / att) * 100)}%` : '—';
        return `
          <tr>
            <td><strong>${escapeHtml(chapName)}</strong></td>
            <td>${s.total}</td>
            <td>${s.correct}</td>
            <td>${s.wrong}</td>
            <td>${s.skipped}</td>
            <td><strong>${s.net.toFixed(2)}</strong> / ${s.total}</td>
            <td>${acc}</td>
          </tr>
        `;
      }).join('');
    }

    document.getElementById('rev-section-heading').textContent =
      `Answer Key & English Explanations (1–${res.reviewItems.length})`;
    document.getElementById('rev-subject-select').hidden = !isFull;

    document.getElementById('rev-filter-all').textContent = `All (${res.reviewItems.length})`;
    document.getElementById('rev-filter-wrong').textContent = `Wrong Only (${res.wrongCount})`;
    document.getElementById('rev-filter-skipped').textContent = `Skipped Only (${res.skippedCount})`;
    document.getElementById('rev-filter-correct').textContent = `Correct Only (${res.correctCount})`;

    updateReviewTabs();
    renderReviewList();
  }

  function updateReviewTabs() {
    document.getElementById('rev-filter-all').classList.toggle('active', state.reviewFilter === 'all');
    document.getElementById('rev-filter-wrong').classList.toggle('active', state.reviewFilter === 'wrong');
    document.getElementById('rev-filter-skipped').classList.toggle('active', state.reviewFilter === 'skipped');
    document.getElementById('rev-filter-correct').classList.toggle('active', state.reviewFilter === 'correct');
  }

  function renderReviewList() {
    const res = state.lastResult;
    if (!res) return;

    const filtered = res.reviewItems.filter((item) => {
      if (state.reviewFilter !== 'all' && item.status !== state.reviewFilter) return false;
      if (res.mode === 'full' && state.reviewSubject !== 'all' && item.questionObj.subject !== state.reviewSubject) return false;
      return true;
    });

    const listEl = document.getElementById('review-list');
    if (filtered.length === 0) {
      listEl.innerHTML = '<p class="helper-text">No questions match the current filter.</p>';
      return;
    }

    listEl.innerHTML = filtered.map((item) => {
      const q = item.questionObj;
      const statusLabel =
        item.status === 'correct'
          ? 'Correct (+1.00)'
          : item.status === 'wrong'
            ? 'Wrong (−0.25)'
            : 'Skipped (0.00)';
      const statusClass =
        item.status === 'correct'
          ? 'status-correct'
          : item.status === 'wrong'
            ? 'status-wrong'
            : 'status-skipped';

      const optsHtml = q.options.map((optText, optIdx) => {
        const cls = ['review-opt'];
        let marker = '';
        if (optIdx === q.answer) {
          cls.push('opt-correct');
          marker = ' ✓';
        } else if (item.userAnswer === optIdx && item.status === 'wrong') {
          cls.push('opt-user-wrong');
          marker = ' ✗ (Your Ink)';
        }
        return `<div class="${cls.join(' ')}"><strong>${OPTION_LETTERS[optIdx]}.</strong> <span>${escapeHtml(optText)}${marker}</span></div>`;
      }).join('');

      return `
        <article class="review-card">
          <div class="review-card-top">
            <div class="review-badges">
              <span class="q-number">Q${item.num}</span>
              <span class="pill pill-teal">${escapeHtml(SUBJECT_LABELS[q.subject])}</span>
              <span class="pill pill-neutral">${escapeHtml(q.chapter)}</span>
              <span class="pill pill-neutral">${escapeHtml(q.source)} · ${escapeHtml(q.id)}</span>
              <span class="status-tag ${statusClass}">${statusLabel}</span>
            </div>
            <button type="button" class="btn btn-outline btn-sm btn-report-q" data-qid="${escapeHtml(q.id)}" data-qstem="${escapeHtml(q.question)}">
              Report Question
            </button>
          </div>
          <p class="q-stem">${escapeHtml(q.question)}</p>
          <div class="review-options">${optsHtml}</div>
          <div class="explanation-box">
            <strong>Explanation:</strong> ${escapeHtml(q.explanation)}
          </div>
        </article>
      `;
    }).join('');
  }

  /* ===================== REQUEST UPDATE / REPORT MODAL ===================== */
  function openRequestModal(preset = null) {
    const typeEl = document.getElementById('req-type');
    const qidEl = document.getElementById('req-question-id');
    const notesEl = document.getElementById('req-notes');
    const noticeEl = document.getElementById('req-github-notice');
    const submitBtn = document.getElementById('btn-submit-request');

    if (preset && preset.qid) {
      typeEl.value = 'report';
      qidEl.value = preset.qid;
      notesEl.value = `Question: ${preset.qstem || ''}\nIssue: `;
    } else {
      typeEl.value = 'update';
      qidEl.value = '';
      notesEl.value = '';
    }

    if (APP_CONFIG.githubRepo) {
      noticeEl.textContent = `Requests open directly in your GitHub repository (${APP_CONFIG.githubRepo}). Nothing updates live until you approve it.`;
      submitBtn.textContent = 'Open GitHub Request';
    } else {
      noticeEl.textContent = 'Use "Copy Request Details" below to save your request.';
      submitBtn.textContent = 'Open GitHub Request';
    }

    document.getElementById('modal-request').hidden = false;
  }

  function closeRequestModal() {
    document.getElementById('modal-request').hidden = true;
  }

  function buildRequestPayload() {
    const type = document.getElementById('req-type').value;
    const qid = document.getElementById('req-question-id').value.trim();
    const notes = document.getElementById('req-notes').value.trim();
    const version = state.manifest ? state.manifest.version : 'unknown';

    const title =
      type === 'report'
        ? `[Question Report] ID: ${qid || 'Unspecified'}`
        : '[Question Update Request] New MAT Questions';

    const body = [
      `Type: ${type === 'report' ? 'Question / Answer Key Report' : 'New Question Update Request'}`,
      `Bank Version: ${version}`,
      qid ? `Question ID: ${qid}` : null,
      '',
      'Details:',
      notes || '(No additional details provided)',
    ]
      .filter((line) => line !== null)
      .join('\n');

    return { title, body };
  }

  async function copyRequestDetails() {
    const { title, body } = buildRequestPayload();
    const fullText = `${title}\n\n${body}`;
    try {
      await navigator.clipboard.writeText(fullText);
      showToast('Request details copied to clipboard!');
    } catch {
      showToast('Could not copy automatically — please select and copy the text.');
    }
  }

  function submitRequestToGithub() {
    const { title, body } = buildRequestPayload();
    if (!APP_CONFIG.githubRepo) {
      copyRequestDetails();
      return;
    }
    const url = `https://github.com/${APP_CONFIG.githubRepo}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
    closeRequestModal();
  }

  /* ===================== EVENT WIRING & INIT ===================== */
  function wireEvents() {
    // Exam Mode Tabs
    ['full', 'subject', 'chapter'].forEach((m) => {
      document.getElementById(`mode-tab-${m}`).addEventListener('click', () => {
        state.selectedMode = m;
        updateModePanelsAndCTA();
      });
    });

    // Subject Mode controls
    document.getElementById('subj-exam-select').addEventListener('change', (e) => {
      state.subjectModeSubject = e.target.value;
      updateModePanelsAndCTA();
    });
    document.getElementById('subj-exam-count').addEventListener('change', (e) => {
      state.subjectModeCount = Number(e.target.value);
      updateModePanelsAndCTA();
    });

    // Chapter Mode controls
    document.getElementById('chap-exam-subject').addEventListener('change', (e) => {
      state.chapterModeSubject = e.target.value;
      renderChapterChecklist(true);
      updateModePanelsAndCTA();
    });
    document.getElementById('chap-exam-count').addEventListener('change', (e) => {
      state.chapterModeCount = e.target.value;
      updateModePanelsAndCTA();
    });
    document.getElementById('chap-exam-list').addEventListener('change', (e) => {
      const box = e.target.closest('.chap-checkbox');
      if (!box) return;
      if (box.checked) {
        state.chapterModeSelected.add(box.value);
      } else {
        state.chapterModeSelected.delete(box.value);
      }
      updateModePanelsAndCTA();
    });
    document.getElementById('btn-chap-all').addEventListener('click', () => {
      const chapters = getChaptersForSubject(state.chapterModeSubject);
      state.chapterModeSelected = new Set(chapters.map((c) => c.name));
      document.querySelectorAll('#chap-exam-list .chap-checkbox').forEach((cb) => {
        cb.checked = true;
      });
      updateModePanelsAndCTA();
    });
    document.getElementById('btn-chap-none').addEventListener('click', () => {
      state.chapterModeSelected.clear();
      document.querySelectorAll('#chap-exam-list .chap-checkbox').forEach((cb) => {
        cb.checked = false;
      });
      updateModePanelsAndCTA();
    });

    // Lobby buttons
    document.getElementById('btn-start-exam').addEventListener('click', () => {
      startConfiguredExam(buildExamConfigFromLobby());
    });
    document.getElementById('btn-resume-exam').addEventListener('click', resumeSavedExam);
    document.getElementById('btn-sync-bank').addEventListener('click', () => syncQuestionBank(true));
    document.getElementById('btn-open-request').addEventListener('click', () => openRequestModal());
    document.getElementById('btn-reset-seen').addEventListener('click', () => {
      if (window.confirm('Reset seen question history? All questions will become eligible as fresh again.')) {
        saveSeenIds(new Set());
        renderLobby();
        showToast('Seen question history cleared.');
      }
    });

    // Live Exam
    document.getElementById('questions-container').addEventListener('click', handleOptionClick);
    document.getElementById('btn-finish-exam').addEventListener('click', openSubmitModal);
    document.getElementById('btn-cancel-submit').addEventListener('click', closeSubmitModal);
    document.getElementById('btn-confirm-submit').addEventListener('click', () => finalizeExam(false));

    // OMR Navigator
    document.getElementById('omr-grid').addEventListener('click', (e) => {
      const cell = e.target.closest('.omr-cell');
      if (!cell) return;
      const num = cell.dataset.jump;
      const target = document.getElementById(`q-card-${num}`);
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      document.getElementById('omr-sidebar').classList.remove('open');
    });

    document.getElementById('omr-filter-all').addEventListener('click', () => {
      state.omrFilter = 'all';
      updateOmrFilterButtons();
      renderOmrGrid();
    });
    document.getElementById('omr-filter-unanswered').addEventListener('click', () => {
      state.omrFilter = 'unanswered';
      updateOmrFilterButtons();
      renderOmrGrid();
    });
    document.getElementById('omr-filter-answered').addEventListener('click', () => {
      state.omrFilter = 'answered';
      updateOmrFilterButtons();
      renderOmrGrid();
    });

    document.getElementById('btn-toggle-omr').addEventListener('click', () => {
      document.getElementById('omr-sidebar').classList.toggle('open');
    });
    document.getElementById('btn-close-omr').addEventListener('click', () => {
      document.getElementById('omr-sidebar').classList.remove('open');
    });

    // Results & Review
    document.getElementById('btn-back-lobby').addEventListener('click', () => {
      renderLobby();
      showView('view-lobby');
    });
    document.getElementById('btn-retake-exam').addEventListener('click', () => {
      const cfg = state.lastResult && state.lastResult.examConfig
        ? state.lastResult.examConfig
        : { mode: 'full' };
      startConfiguredExam(cfg);
    });

    document.getElementById('rev-filter-all').addEventListener('click', () => {
      state.reviewFilter = 'all';
      updateReviewTabs();
      renderReviewList();
    });
    document.getElementById('rev-filter-wrong').addEventListener('click', () => {
      state.reviewFilter = 'wrong';
      updateReviewTabs();
      renderReviewList();
    });
    document.getElementById('rev-filter-skipped').addEventListener('click', () => {
      state.reviewFilter = 'skipped';
      updateReviewTabs();
      renderReviewList();
    });
    document.getElementById('rev-filter-correct').addEventListener('click', () => {
      state.reviewFilter = 'correct';
      updateReviewTabs();
      renderReviewList();
    });
    document.getElementById('rev-subject-select').addEventListener('change', (e) => {
      state.reviewSubject = e.target.value;
      renderReviewList();
    });

    document.getElementById('review-list').addEventListener('click', (e) => {
      const btn = e.target.closest('.btn-report-q');
      if (!btn) return;
      openRequestModal({ qid: btn.dataset.qid, qstem: btn.dataset.qstem });
    });

    // Request Modal
    document.getElementById('btn-close-request').addEventListener('click', closeRequestModal);
    document.getElementById('btn-copy-request').addEventListener('click', copyRequestDetails);
    document.getElementById('btn-submit-request').addEventListener('click', submitRequestToGithub);
  }

  async function init() {
    wireEvents();
    await loadCachedBank();
    renderLobby();
    await syncQuestionBank(false);

    const saved = loadActiveExam();
    if (saved && Array.isArray(saved.questions) && saved.questions.length > 0 && Date.now() >= saved.endTimeMs) {
      state.activeExam = saved;
      finalizeExam(true);
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
