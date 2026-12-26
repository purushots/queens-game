/* Queens — campaign UI layer. State, rendering, input, persistence.
 * Boards come from the weekday packs (js/weekdays.js) and the original levels
 * (js/puzzles.js); the engine provides the hints. */
(function () {
  'use strict';

  const PUZZLES = (Array.isArray(window.QUEENS_PUZZLES) && window.QUEENS_PUZZLES.length)
    ? window.QUEENS_PUZZLES
    : null;
  const ENGINE = window.QueensEngine || null;
  const PACK = window.QUEENS_WEEKDAYS;

  const STATE_KEY = 'queens.state.v1';
  const LEVEL_KEY = 'queens.level';
  const MAX_KEY = 'queens.maxLevel';
  const SOLVES_KEY = 'queens.solves';
  const SETTINGS_KEY = 'queens.settings';
  const DAYS_KEY = 'queens.weekdays';

  const UNDO_LIMIT = 300;
  const WIN_DELAY_MS = 450;
  const HINT_LINGER_MS = 4000;

  // One colour per region; boards have up to 11.
  const COLORS = [
    '#ff7a59', '#f7bd3b', '#57b87b', '#5e9df0', '#b083e3', '#f59ac6',
    '#3fc4c4', '#c3d64a', '#c08a62', '#a3adbd', '#f0e2a0',
  ];

  const CROWN_SVG = '<svg class="crown" aria-hidden="true"><use href="#crown"/></svg>';
  const markSvg = (auto) => '<svg class="mark' + (auto ? ' auto' : '') +
    '" viewBox="0 0 24 24" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17"/></svg>';

  // ---------- DOM ----------
  const $ = (id) => document.getElementById(id);
  const boardEl = $('board');
  const messageEl = $('message');
  const timerEl = $('timer');
  const levelChip = $('levelChip');
  const levelName = $('levelName');
  const progressEl = $('progress');
  const toolsEl = $('tools');
  const undoBtn = $('undoBtn');
  const hintBtn = $('hintBtn');
  const clearBtn = $('clearBtn');
  const howBtn = $('howBtn');
  const settingsBtn = $('settingsBtn');
  const rulesOverlay = $('rulesOverlay');
  const rulesCloseBtn = $('rulesCloseBtn');
  const settingsOverlay = $('settingsOverlay');
  const settingsCloseBtn = $('settingsCloseBtn');
  const setAutoX = $('setAutoX');
  const setAutoCheck = $('setAutoCheck');
  const levelsOverlay = $('levelsOverlay');
  const levelsGrid = $('levelsGrid');
  const levelsCloseBtn = $('levelsCloseBtn');
  const winPanel = $('winPanel');
  const winTitle = $('winTitle');
  const winSub = $('winSub');
  const nextLevelBtn = $('nextLevelBtn');

  // ---------- Settings ----------
  const settings = { autoX: false, autoCheck: true };

  function loadSettings() {
    try {
      const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
      if (typeof s.autoX === 'boolean') settings.autoX = s.autoX;
      if (typeof s.autoCheck === 'boolean') settings.autoCheck = s.autoCheck;
    } catch (e) { /* defaults */ }
  }
  function saveSettings() {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (e) { /* ignore */ }
  }

  // ---------- State ----------
  const state = {
    day: null,       // 0..6 for a weekday board, null for the original levels
    level: 1,        // position in that weekday, or the original level
    size: 0, grid: null, solution: null,
    cellStates: [],  // user intent: 'empty' | 'x' (manual) | 'queen'
    queens: [],
    undo: [],
    elapsed: 0,
    won: false,
  };

  let cells = [];
  let timerId = null;
  let hintTimer = null;

  // ---------- Rules ----------
  function conflictsOf(queens) {
    const bad = new Set();
    for (let i = 0; i < queens.length; i++) {
      for (let j = i + 1; j < queens.length; j++) {
        const a = queens[i], b = queens[j];
        if (a.row === b.row || a.col === b.col ||
            state.grid[a.row][a.col] === state.grid[b.row][b.col] ||
            (Math.abs(a.row - b.row) <= 1 && Math.abs(a.col - b.col) <= 1)) {
          bad.add(a.row + ',' + a.col); bad.add(b.row + ',' + b.col);
        }
      }
    }
    return bad;
  }

  function isWin() {
    return state.queens.length === state.size && conflictsOf(state.queens).size === 0;
  }

  // Cells ruled out by the current crowns (for the auto-✕ overlay).
  function eliminatedSet() {
    const elim = new Set();
    const n = state.size;
    for (const q of state.queens) {
      for (let k = 0; k < n; k++) { elim.add(q.row + ',' + k); elim.add(k + ',' + q.col); }
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (state.grid[r][c] === state.grid[q.row][q.col]) elim.add(r + ',' + c);
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        const nr = q.row + dr, nc = q.col + dc;
        if (nr >= 0 && nr < n && nc >= 0 && nc < n) elim.add(nr + ',' + nc);
      }
    }
    return elim;
  }

  // ---------- Persistence ----------
  function saveState() {
    try {
      localStorage.setItem(STATE_KEY, JSON.stringify({
        day: state.day, level: state.level, cellStates: state.cellStates, elapsed: state.elapsed,
      }));
    } catch (e) { /* ignore */ }
  }
  function loadState() {
    try {
      const s = JSON.parse(localStorage.getItem(STATE_KEY) || 'null');
      if (!s || !Number.isInteger(s.level) || !Array.isArray(s.cellStates)) return null;
      return s;
    } catch (e) { return null; }
  }
  function getMaxLevel() {
    const total = PUZZLES ? PUZZLES.length : Infinity;
    let m = 1;
    try { m = parseInt(localStorage.getItem(MAX_KEY) || '1', 10) || 1; } catch (e) { /* ignore */ }
    return Math.min(Math.max(m, 1), total);
  }
  function unlockUpTo(n) {
    try { if (n > getMaxLevel()) localStorage.setItem(MAX_KEY, String(n)); } catch (e) { /* ignore */ }
  }

  // ---------- Timer ----------
  function fmtTime(sec) {
    const m = Math.floor(sec / 60);
    return m + ':' + String(sec % 60).padStart(2, '0');
  }
  function renderTimer() { timerEl.textContent = fmtTime(state.elapsed); }
  function overlaysOpen() { return !rulesOverlay.hidden || !levelsOverlay.hidden || !settingsOverlay.hidden; }
  function startTimer() {
    if (timerId !== null || state.won || document.hidden || overlaysOpen()) return;
    timerId = setInterval(() => { state.elapsed++; renderTimer(); saveState(); }, 1000);
  }
  function stopTimer() { if (timerId !== null) { clearInterval(timerId); timerId = null; } }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopTimer(); else startTimer();
  });

  // ---------- Puzzle lifecycle ----------
  function puzzleFor(day, n) {
    if (day !== null) return PACK[day][n - 1];
    return PUZZLES ? PUZZLES[n - 1] : null;
  }
  const boardName = () => (state.day === null ? 'Level ' + state.level : days.label(state.day, state.level - 1));
  function emptyCellStates(size) {
    const out = [];
    for (let r = 0; r < size; r++) out.push(new Array(size).fill('empty'));
    return out;
  }
  function cloneCellStates() { return state.cellStates.map((row) => row.slice()); }
  function deriveQueens() {
    state.queens = [];
    for (let r = 0; r < state.size; r++) for (let c = 0; c < state.size; c++) {
      if (state.cellStates[r][c] === 'queen') state.queens.push({ row: r, col: c });
    }
  }

  function startLevel(day, level, restoreCells, restoreElapsed) {
    const p = puzzleFor(day, level);
    if (!p) { setMessage('Could not load puzzles.', 'error'); return; }
    stopTimer();
    state.day = day;
    state.level = level;
    if (day === null) {
      try { localStorage.setItem(LEVEL_KEY, String(level)); } catch (e) { /* ignore */ }
    }
    state.size = p.size;
    state.grid = p.grid;
    state.solution = p.solution || null;
    state.won = false;
    state.undo = [];
    state.elapsed = restoreElapsed || 0;

    const valid = Array.isArray(restoreCells) && restoreCells.length === p.size &&
      restoreCells.every((row) => Array.isArray(row) && row.length === p.size);
    state.cellStates = valid ? restoreCells : emptyCellStates(p.size);
    deriveQueens();

    levelName.textContent = boardName();
    nextLevelBtn.textContent = day === null ? 'Next level' : 'Next ' + days.NAMES[day];
    winPanel.hidden = true;
    toolsEl.hidden = false;
    boardEl.classList.remove('won');
    clearHint();
    buildBoard();
    updateButtons();
    renderTimer();
    runValidation();
    saveState();
    startTimer();
  }

  function nextBoard() {
    if (state.day === null) goToLevel(state.level % PUZZLES.length + 1);
    else playDay(state.day, days.next(state.day, state.level - 1));
  }
  function playDay(day, index) {
    levelsOverlay.hidden = true;
    startLevel(day, index + 1);
  }
  function goToLevel(n) {
    if (!PUZZLES || n < 1 || n > PUZZLES.length || n > getMaxLevel()) return;
    levelsOverlay.hidden = true;
    startLevel(null, n); // startLevel persists LEVEL_KEY
  }

  function win() {
    state.won = true;
    stopTimer();
    clearHint();
    let solves = 1;
    try {
      solves = parseInt(localStorage.getItem(SOLVES_KEY) || '0', 10) + 1;
      localStorage.setItem(SOLVES_KEY, String(solves));
      localStorage.removeItem(STATE_KEY);
    } catch (e) { /* ignore */ }
    if (state.day === null) unlockUpTo(state.level + 1);
    else days.markSolved(state.day, state.level - 1);
    winTitle.textContent = boardName() + ' solved';
    winSub.textContent = 'In ' + fmtTime(state.elapsed) + ', ' + (solves === 1 ? 'your first solve' : solves + ' solved so far');
    setMessage('', '');
    updateButtons();
    setTimeout(() => {
      boardEl.classList.add('won');
      Feel.celebrate(boardEl, COLORS.slice(0, state.size));
      toolsEl.hidden = true;
      winPanel.hidden = false;
      nextLevelBtn.focus();
    }, WIN_DELAY_MS);
  }

  // ---------- Rendering ----------
  function setMessage(text, kind) {
    messageEl.textContent = text || '';
    messageEl.className = 'message' + (kind && text ? ' ' + kind : '');
  }
  function renderProgress() {
    progressEl.textContent = state.queens.length + ' of ' + state.size + ' crowns';
  }

  // Visible state of a cell = user intent plus the auto-✕ overlay.
  function displayState(r, c) {
    const s = state.cellStates[r][c];
    if (s === 'queen') return 'queen';
    if (s === 'x') return 'x';
    if (settings.autoX && state._elim && state._elim.has(r + ',' + c)) return 'autox';
    return 'empty';
  }

  function buildBoard() {
    const n = state.size;
    boardEl.style.gridTemplateColumns = 'repeat(' + n + ', minmax(0, 1fr))';
    boardEl.style.gridTemplateRows = 'repeat(' + n + ', minmax(0, 1fr))';
    boardEl.innerHTML = '';
    cells = [];
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'cell' + cornerClass(r, c, n);
        btn.dataset.row = r;
        btn.dataset.col = c;
        btn.style.setProperty('--c', COLORS[state.grid[r][c] % COLORS.length]);
        btn.style.setProperty('--i', r);
        boardEl.appendChild(btn);
        cells.push(btn);
      }
    }
    boardEl.insertAdjacentHTML('beforeend', linesSvg());
    renderAll();
  }
  function cornerClass(r, c, n) {
    const v = r === 0 ? 't' : r === n - 1 ? 'b' : '';
    const h = c === 0 ? 'l' : c === n - 1 ? 'r' : '';
    return v && h ? ' ' + v + h : '';
  }
  function cellAt(r, c) { return cells[r * state.size + c]; }

  function renderAll() {
    state._elim = settings.autoX ? eliminatedSet() : null;
    const claimed = new Set(state.queens.map((q) => state.grid[q.row][q.col]));
    for (let r = 0; r < state.size; r++) for (let c = 0; c < state.size; c++) {
      renderCell(r, c);
      cellAt(r, c).classList.toggle('claimed', claimed.has(state.grid[r][c]));
    }
  }
  function renderCell(r, c) {
    const cell = cellAt(r, c);
    const d = displayState(r, c);
    if (cell.dataset.shown === d) return; // redrawing would replay the animation
    cell.dataset.shown = d;
    cell.innerHTML = d === 'queen' ? CROWN_SVG : d === 'empty' ? '' : markSvg(d === 'autox');
    cell.setAttribute('aria-label', 'Row ' + (r + 1) + ', column ' + (c + 1) + ': ' +
      (d === 'queen' ? 'crown' : d === 'empty' ? 'empty' : 'ruled out'));
  }

  // Grid lines, with heavy ones between regions, as one drawing over the cells.
  function linesSvg() {
    const n = state.size;
    let thin = '', thick = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      if (c < n - 1) {
        const d = 'M' + (c + 1) + ' ' + r + 'v1';
        if (state.grid[r][c] === state.grid[r][c + 1]) thin += d; else thick += d;
      }
      if (r < n - 1) {
        const d = 'M' + c + ' ' + (r + 1) + 'h1';
        if (state.grid[r][c] === state.grid[r + 1][c]) thin += d; else thick += d;
      }
    }
    return '<svg class="lines" viewBox="0 0 ' + n + ' ' + n + '" aria-hidden="true">' +
      '<path class="thin" d="' + thin + '"/><path class="thick" d="' + thick + '"/>' +
      '<rect class="thick" width="' + n + '" height="' + n + '" rx="0.18"/></svg>';
  }

  function runValidation() {
    for (const cell of cells) cell.classList.remove('clash');
    if (settings.autoCheck) {
      for (const key of conflictsOf(state.queens)) {
        const [r, c] = key.split(',').map(Number);
        cellAt(r, c).classList.add('clash');
      }
    }
    renderProgress();
    if (!state.won && isWin()) { win(); return; }
    saveState();
  }

  function updateButtons() {
    undoBtn.disabled = state.undo.length === 0 || state.won;
    hintBtn.disabled = state.won;
    clearBtn.disabled = state.won;
  }

  // ---------- Input: tap cycles a cell; drag paints ✕ (LinkedIn-style) ----------
  let painting = false, dragMoved = false, pressCell = null, paintMode = 'add', dragSnap = null;

  function pushUndo() {
    state.undo.push(cloneCellStates());
    if (state.undo.length > UNDO_LIMIT) state.undo.shift();
  }

  // Single tap: empty → ✕ → ♛ → empty.
  function tapCycle(r, c) {
    if (state.won) return;
    clearHint();
    pushUndo();
    const cur = state.cellStates[r][c];
    if (cur === 'queen') {
      state.cellStates[r][c] = 'empty';
    } else if (cur === 'x') {
      state.cellStates[r][c] = 'queen';
    } else {
      // With auto-✕ on, an already-eliminated empty cell skips the redundant ✕.
      const eliminated = settings.autoX && eliminatedSet().has(r + ',' + c);
      state.cellStates[r][c] = eliminated ? 'queen' : 'x';
    }
    deriveQueens();
    renderAll();
    updateButtons();
    runValidation();
    if (state.won) return;
    const now = state.cellStates[r][c];
    const clash = now === 'queen' && settings.autoCheck && conflictsOf(state.queens).has(r + ',' + c);
    Feel.play(clash ? 'error' : now === 'queen' ? 'place' : now === 'x' ? 'mark' : 'erase');
  }

  // During a drag: paint ✕ (or erase if the drag began on a ✕). Never touch crowns.
  function paintX(r, c) {
    if (state.cellStates[r][c] === 'queen') return;
    const next = (paintMode === 'erase') ? 'empty' : 'x';
    if (state.cellStates[r][c] === next) return;
    state.cellStates[r][c] = next;
    Feel.play(next === 'x' ? 'mark' : 'erase');
    renderCell(r, c);
  }

  function cellFromPoint(x, y) {
    const el = document.elementFromPoint(x, y);
    const cell = el && el.closest ? el.closest('.cell') : null;
    if (!cell || cell.parentElement !== boardEl) return null;
    return { r: +cell.dataset.row, c: +cell.dataset.col };
  }

  function onPointerDown(e) {
    if (state.won) return;
    const cell = cellFromPoint(e.clientX, e.clientY);
    if (!cell) return;
    e.preventDefault();
    painting = true;
    dragMoved = false;
    pressCell = cell;
    paintMode = (state.cellStates[cell.r][cell.c] === 'x') ? 'erase' : 'add';
    dragSnap = cloneCellStates();
  }

  function onPointerMove(e) {
    if (!painting) return;
    const cell = cellFromPoint(e.clientX, e.clientY);
    if (!cell) return;
    if (!dragMoved && cell.r === pressCell.r && cell.c === pressCell.c) return;
    e.preventDefault();
    if (!dragMoved) {            // a real drag has started
      dragMoved = true;
      clearHint();
      state.undo.push(dragSnap); // one undo entry for the whole stroke
      if (state.undo.length > UNDO_LIMIT) state.undo.shift();
      paintX(pressCell.r, pressCell.c);
    }
    paintX(cell.r, cell.c);
  }

  function endPointer() {
    if (!painting) return;
    painting = false;
    if (!dragMoved) {
      tapCycle(pressCell.r, pressCell.c);
    } else {
      deriveQueens();
      renderAll();
      updateButtons();
      runValidation();
    }
    pressCell = null;
  }

  function onUndo() {
    if (state.won || state.undo.length === 0) return;
    clearHint();
    Feel.play('erase');
    state.cellStates = state.undo.pop();
    deriveQueens();
    renderAll();
    updateButtons();
    runValidation();
  }

  function onClear() {
    if (state.won) return;
    clearHint();
    pushUndo();
    state.cellStates = emptyCellStates(state.size);
    deriveQueens();
    renderAll();
    updateButtons();
    runValidation();
  }

  // ---------- Hint ----------
  function clearHint() {
    clearTimeout(hintTimer);
    hintTimer = null;
    for (const cell of cells) cell.classList.remove('hint');
    if (messageEl.classList.contains('hint')) setMessage('', '');
  }
  function onHint() {
    if (state.won || !ENGINE) return;
    const h = ENGINE.hint(state.grid, state.queens, state.solution, state.cellStates);
    if (!h) return;
    for (const cell of cells) cell.classList.remove('hint');
    for (const [r, c] of h.cells) cellAt(r, c).classList.add('hint');
    setMessage(h.reason, 'hint');
    Feel.play('hint');
    clearTimeout(hintTimer);
    hintTimer = setTimeout(clearHint, HINT_LINGER_MS);
  }

  // ---------- Overlays ----------
  function openRules() { rulesOverlay.hidden = false; stopTimer(); rulesOverlay.firstElementChild.focus(); }
  function closeRules() { rulesOverlay.hidden = true; startTimer(); howBtn.focus(); }

  function openSettings() {
    setAutoX.checked = settings.autoX;
    setAutoCheck.checked = settings.autoCheck;
    settingsOverlay.hidden = false;
    stopTimer();
    settingsCloseBtn.focus();
  }
  function closeSettings() { settingsOverlay.hidden = true; startTimer(); settingsBtn.focus(); }

  function openLevels() {
    levelsOverlay.hidden = false;
    days.show(state.day === null ? 7 : state.day);
    stopTimer();
    levelsCloseBtn.focus({ preventScroll: true });
  }
  function closeLevels() { levelsOverlay.hidden = true; startTimer(); levelChip.focus(); }

  // ---------- Wiring ----------
  boardEl.addEventListener('pointerdown', onPointerDown);
  boardEl.addEventListener('pointermove', onPointerMove);
  document.addEventListener('pointerup', endPointer);
  document.addEventListener('pointercancel', endPointer);
  // Taps arrive as pointer events, so Enter and Space need their own handler.
  boardEl.addEventListener('keydown', (e) => {
    const cell = e.target.closest('.cell');
    if (!cell || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    tapCycle(+cell.dataset.row, +cell.dataset.col);
  });
  Feel.arrowKeys(boardEl, () => cells, () => state.size);
  boardEl.addEventListener('contextmenu', (e) => e.preventDefault());
  undoBtn.addEventListener('click', onUndo);
  hintBtn.addEventListener('click', onHint);
  clearBtn.addEventListener('click', onClear);
  levelChip.addEventListener('click', openLevels);
  levelsCloseBtn.addEventListener('click', closeLevels);
  levelsOverlay.addEventListener('click', (e) => { if (e.target === levelsOverlay) closeLevels(); });
  howBtn.addEventListener('click', openRules);
  rulesCloseBtn.addEventListener('click', closeRules);
  rulesOverlay.addEventListener('click', (e) => { if (e.target === rulesOverlay) closeRules(); });
  settingsBtn.addEventListener('click', openSettings);
  settingsCloseBtn.addEventListener('click', closeSettings);
  settingsOverlay.addEventListener('click', (e) => { if (e.target === settingsOverlay) closeSettings(); });
  nextLevelBtn.addEventListener('click', nextBoard);

  setAutoX.addEventListener('change', () => { settings.autoX = setAutoX.checked; saveSettings(); renderAll(); });
  setAutoCheck.addEventListener('change', () => { settings.autoCheck = setAutoCheck.checked; saveSettings(); runValidation(); });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!levelsOverlay.hidden) closeLevels();
    else if (!settingsOverlay.hidden) closeSettings();
    else if (!rulesOverlay.hidden) closeRules();
  });

  // ---------- Init ----------
  const days = window.Days({
    pack: PACK,
    key: DAYS_KEY,
    current: () => ({ day: state.day, index: state.level - 1 }),
    play: playDay,
    original: PUZZLES && {
      total: PUZZLES.length,
      max: getMaxLevel,
      current: () => (state.day === null ? state.level : 0),
      play: goToLevel,
    },
  });

  // Pick up a board that's under way; otherwise open today's weekday.
  function init() {
    loadSettings();
    const saved = loadState();
    let firstVisit = false;
    try {
      // First run with weekdays. A finished level used to unlock the next one only
      // when that was opened, so do it here for anyone who stopped after a win.
      if (localStorage.getItem(DAYS_KEY) === null) {
        const last = parseInt(localStorage.getItem(LEVEL_KEY) || '0', 10) || 0;
        firstVisit = !last;
        if (last && !saved) unlockUpTo(last + 1);
        localStorage.setItem(DAYS_KEY, '{}');
      }
    } catch (e) { /* ignore */ }
    const day = saved && Number.isInteger(saved.day) ? saved.day : null;
    const list = day === null ? PUZZLES : PACK[day];
    const started = saved && saved.cellStates.some((row) => Array.isArray(row) && row.some((s) => s !== 'empty'));
    if (started && saved.level >= 1 && (!list || saved.level <= list.length)) {
      if (day === null) unlockUpTo(saved.level);
      startLevel(day, saved.level, saved.cellStates, saved.elapsed);
    } else {
      playDay(days.today(), days.next(days.today(), -1));
      if (firstVisit) openRules();
    }
  }
  init();

  // ---------- Debug handle (automated testing only) ----------
  window.__queens = {
    getState: () => state,
    getSettings: () => settings,
    getLevel: () => state.level,
    playDay,
    tap: (r, c) => tapCycle(r, c),
    paintX: (r, c, mode) => { paintMode = mode || 'add'; paintX(r, c); deriveQueens(); renderAll(); runValidation(); },
    hint: onHint,
    undo: onUndo,
    solve: () => {
      if (!state.solution) return false;
      pushUndo();
      state.cellStates = emptyCellStates(state.size);
      for (let r = 0; r < state.size; r++) state.cellStates[r][state.solution[r]] = 'queen';
      deriveQueens();
      renderAll();
      updateButtons();
      runValidation();
      return true;
    },
    nextBoard,
    goToLevel,
  };
})();
