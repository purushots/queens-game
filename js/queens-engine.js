/*
 * Queens puzzle engine — pure logic, zero DOM.
 *
 * Board: N×N grid of colour-region ids (0..N-1), grid[r][c].
 * A solution places N queens — one per row, one per column, one per colour
 * region — with no two queens touching (including diagonally). Because columns
 * are distinct, "not touching" reduces to |sol[r] - sol[r+1]| >= 2 between
 * consecutive rows. A solution is represented as sol[r] = column in row r.
 *
 * Matches the app's validateBoard rules exactly (row / col / region / adjacency).
 * Exposed as window.QueensEngine in browsers and module.exports under node.
 */
(function () {
  'use strict';

  function shuffle(arr, rng) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  // --- Solution generator -----------------------------------------------------
  // Randomised backtracking for a permutation sol[r]=c (one queen per row and
  // column) with |sol[r]-sol[r+1]| >= 2 so no two queens touch.
  function generateSolution(N, rng = Math.random) {
    const sol = new Array(N).fill(-1);
    const usedCol = new Array(N).fill(false);

    function place(r) {
      if (r === N) return true;
      for (const c of shuffle(Array.from({ length: N }, (_, i) => i), rng)) {
        if (usedCol[c]) continue;
        if (r > 0 && Math.abs(c - sol[r - 1]) < 2) continue;
        sol[r] = c;
        usedCol[c] = true;
        if (place(r + 1)) return true;
        usedCol[c] = false;
        sol[r] = -1;
      }
      return false;
    }

    return place(0) ? sol : null;
  }

  // --- Region builder ---------------------------------------------------------
  // Multi-source random flood fill seeded at each queen cell, so every region is
  // contiguous and holds exactly one queen. Region id r owns queen (r, sol[r]).
  const DIRS = [[0, 1], [0, -1], [1, 0], [-1, 0]];

  function buildRegions(N, sol, rng) {
    const grid = Array.from({ length: N }, () => new Array(N).fill(-1));
    const frontier = []; // { r, c, id }

    function addNeighbours(r, c, id) {
      for (const [dr, dc] of DIRS) {
        const nr = r + dr, nc = c + dc;
        if (nr < 0 || nr >= N || nc < 0 || nc >= N) continue;
        if (grid[nr][nc] === -1) frontier.push({ r: nr, c: nc, id });
      }
    }

    for (let r = 0; r < N; r++) {
      grid[r][sol[r]] = r;
      addNeighbours(r, sol[r], r);
    }

    let remaining = N * N - N;
    while (remaining > 0 && frontier.length > 0) {
      const idx = Math.floor(rng() * frontier.length);
      const { r, c, id } = frontier.splice(idx, 1)[0];
      if (grid[r][c] !== -1) continue;
      grid[r][c] = id;
      remaining--;
      addNeighbours(r, c, id);
    }

    return remaining === 0 ? grid : null;
  }

  // --- Uniqueness counter -----------------------------------------------------
  // Counts valid queen placements (row/col/region/adjacency), early-exiting at
  // `limit` (default 2 — enough to tell "unique" from "ambiguous").
  function countSolutions(grid, limit = 2) {
    const N = grid.length;
    const usedCol = new Array(N).fill(false);
    const usedRegion = new Array(N).fill(false);
    let count = 0;

    (function place(r, prevCol) {
      if (count >= limit) return;
      if (r === N) { count++; return; }
      for (let c = 0; c < N; c++) {
        if (usedCol[c]) continue;
        if (r > 0 && Math.abs(c - prevCol) < 2) continue;
        const reg = grid[r][c];
        if (usedRegion[reg]) continue;
        usedCol[c] = true;
        usedRegion[reg] = true;
        place(r + 1, c);
        usedCol[c] = false;
        usedRegion[reg] = false;
        if (count >= limit) return;
      }
    })(0, -1);

    return count;
  }

  // --- Human-style logic solver -----------------------------------------------
  // Solves using only no-guess deductions. If it finishes, the puzzle is fair
  // (logic-solvable). Returns { solved, sol }.
  function logicSolve(grid) {
    const N = grid.length;
    const cand = Array.from({ length: N }, () => new Array(N).fill(true));
    const sol = new Array(N).fill(-1);
    const rowDone = new Array(N).fill(false);
    const colDone = new Array(N).fill(false);
    const regionDone = new Array(N).fill(false);
    let placed = 0;

    const regionCells = Array.from({ length: N }, () => []);
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) regionCells[grid[r][c]].push([r, c]);

    function placeQueen(r, c) {
      sol[r] = c;
      placed++;
      rowDone[r] = true;
      colDone[c] = true;
      regionDone[grid[r][c]] = true;
      for (let k = 0; k < N; k++) { cand[r][k] = false; cand[k][c] = false; }
      for (const [rr, cc] of regionCells[grid[r][c]]) cand[rr][cc] = false;
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        const nr = r + dr, nc = c + dc;
        if (nr >= 0 && nr < N && nc >= 0 && nc < N) cand[nr][nc] = false;
      }
    }

    const rowCands = (r) => { const o = []; for (let c = 0; c < N; c++) if (cand[r][c]) o.push(c); return o; };
    const colCands = (c) => { const o = []; for (let r = 0; r < N; r++) if (cand[r][c]) o.push(r); return o; };
    const regCands = (reg) => regionCells[reg].filter(([r, c]) => cand[r][c]);

    let progress = true;
    while (placed < N && progress) {
      progress = false;

      // Rule 1: a row / column / region with exactly one candidate is forced.
      for (let r = 0; r < N && placed < N; r++) {
        if (rowDone[r]) continue;
        const cs = rowCands(r);
        if (cs.length === 0) return { solved: false, sol };
        if (cs.length === 1) { placeQueen(r, cs[0]); progress = true; }
      }
      for (let c = 0; c < N && placed < N; c++) {
        if (colDone[c]) continue;
        const rs = colCands(c);
        if (rs.length === 0) return { solved: false, sol };
        if (rs.length === 1) { placeQueen(rs[0], c); progress = true; }
      }
      for (let reg = 0; reg < N && placed < N; reg++) {
        if (regionDone[reg]) continue;
        const cells = regCands(reg);
        if (cells.length === 0) return { solved: false, sol };
        if (cells.length === 1) { placeQueen(cells[0][0], cells[0][1]); progress = true; }
      }
      if (progress) continue;

      // Rule 2: if a region's candidates all lie in one row (or column), no
      // other region can use that line — clear the rest of the line.
      for (let reg = 0; reg < N; reg++) {
        if (regionDone[reg]) continue;
        const cells = regCands(reg);
        const rows = new Set(cells.map((x) => x[0]));
        const cols = new Set(cells.map((x) => x[1]));
        if (rows.size === 1) {
          const r = cells[0][0];
          for (let c = 0; c < N; c++) if (cand[r][c] && grid[r][c] !== reg) { cand[r][c] = false; progress = true; }
        }
        if (cols.size === 1) {
          const c = cells[0][1];
          for (let r = 0; r < N; r++) if (cand[r][c] && grid[r][c] !== reg) { cand[r][c] = false; progress = true; }
        }
      }
      if (progress) continue;

      // Rule 3: if a row's (or column's) candidates all lie in one region, that
      // region's queen is on this line — clear the region's other cells.
      for (let r = 0; r < N; r++) {
        if (rowDone[r]) continue;
        const cs = rowCands(r);
        const regs = new Set(cs.map((c) => grid[r][c]));
        if (regs.size === 1) {
          const reg = grid[r][cs[0]];
          for (const [rr, cc] of regionCells[reg]) if (cand[rr][cc] && rr !== r) { cand[rr][cc] = false; progress = true; }
        }
      }
      for (let c = 0; c < N; c++) {
        if (colDone[c]) continue;
        const rs = colCands(c);
        const regs = new Set(rs.map((r) => grid[r][c]));
        if (regs.size === 1) {
          const reg = grid[rs[0]][c];
          for (const [rr, cc] of regionCells[reg]) if (cand[rr][cc] && cc !== c) { cand[rr][cc] = false; progress = true; }
        }
      }
    }

    return { solved: placed === N, sol };
  }

  // --- Graded solver ----------------------------------------------------------
  // Finds the easiest deduction available, the way a person would look for it.
  // `cand` holds the squares still open, one column bitmask per row. Tiers:
  //   1 one square left          2 a colour fills a line (or the reverse)
  //   3 square blocks a whole unit   4 two colours share two lines
  //   5 three or four colours do
  // Every past daily we checked falls to these five without trial and error.
  const TIERS = 5;

  function makeModel(grid) {
    const N = grid.length;
    const units = []; // { kind, index, mask: [per row] }
    for (let g = 0; g < N; g++) units.push({ kind: 'region', index: g, mask: grid.map((row) => row.reduce((m, v, c) => (v === g ? m | (1 << c) : m), 0)) });
    for (let i = 0; i < N; i++) units.push({ kind: 'row', index: i, mask: grid.map((_, r) => (r === i ? (1 << N) - 1 : 0)) });
    for (let i = 0; i < N; i++) units.push({ kind: 'column', index: i, mask: grid.map(() => 1 << i) });
    const blocks = grid.map((row, r) => row.map((g, c) => {
      const m = units[g].mask.map((v) => v | (1 << c));
      m[r] = (1 << N) - 1;
      const near = ((1 << c) | (1 << (c + 1)) | (c ? 1 << (c - 1) : 0)) & ((1 << N) - 1);
      if (r > 0) m[r - 1] |= near;
      if (r < N - 1) m[r + 1] |= near;
      return m;
    }));
    return { N, grid, units, blocks };
  }

  function place(model, st, r, c) {
    const b = model.blocks[r][c];
    for (let k = 0; k < model.N; k++) st.cand[k] &= ~b[k];
    st.done[model.grid[r][c]] = st.done[model.N + r] = st.done[2 * model.N + c] = true;
  }

  function openCells(model, st, unit) {
    const out = [];
    for (let r = 0; r < model.N; r++) {
      const m = st.cand[r] & unit.mask[r];
      for (let c = 0; m >> c; c++) if ((m >> c) & 1) out.push([r, c]);
    }
    return out;
  }

  const UNIT_NAME = { region: 'colour', row: 'row', column: 'column' };

  function combos(items, k) {
    if (k === 0) return [[]];
    if (items.length < k) return [];
    const [head, ...rest] = items;
    return combos(rest, k - 1).map((x) => [head, ...x]).concat(combos(rest, k));
  }

  function nextStep(model, st) {
    const { N, units, blocks, grid } = model;
    const open = units.map((u, i) => (st.done[i] ? null : openCells(model, st, u)));

    for (let i = 0; i < units.length; i++) {
      if (open[i] && open[i].length === 1) {
        const where = units[i].kind === 'region' ? 'this colour region' : 'this ' + units[i].kind;
        return { tier: 1, kind: 'place', cells: open[i], reason: 'Only one square is left in ' + where + ', so its crown goes here.' };
      }
    }

    // Squares in `from` lines that aren't in the `keep` set.
    const outside = (test) => {
      const out = [];
      for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if ((st.cand[r] >> c) & 1 && test(r, c)) out.push([r, c]);
      return out;
    };
    const regions = [];
    for (let g = 0; g < N; g++) if (open[g]) regions.push(g);

    // k colours confined to k lines, or k lines confined to k colours.
    const confined = (k) => {
      for (const axis of [0, 1]) {
        const word = axis === 0 ? 'row' : 'column';
        const lines = [];
        for (let i = 0; i < N; i++) if (open[N * (axis + 1) + i]) lines.push(i);
        const linesOf = {}, colorsOf = {};
        for (const g of regions) linesOf[g] = open[g].reduce((m, x) => m | (1 << x[axis]), 0);
        for (const i of lines) colorsOf[i] = open[N * (axis + 1) + i].reduce((m, x) => m | (1 << grid[x[0]][x[1]]), 0);
        const small = (o) => (i) => bits(o[i]) <= k;
        for (const set of combos(regions.filter(small(linesOf)), k)) {
          const m = set.reduce((a, g) => a | linesOf[g], 0);
          if (bits(m) !== k) continue;
          const cells = outside((r, c) => (m >> (axis ? c : r)) & 1 && !set.includes(grid[r][c]));
          if (cells.length) {
            return { tier: k === 1 ? 2 : k === 2 ? 4 : 5, kind: 'cross', cells, reason: k === 1
              ? 'One colour has all its squares in this ' + word + ', so no other colour can use the ' + word + '.'
              : k + ' colours only have squares in the same ' + k + ' ' + word + 's, so no other colour can use those ' + word + 's.' };
          }
        }
        for (const set of combos(lines.filter(small(colorsOf)), k)) {
          const m = set.reduce((a, i) => a | colorsOf[i], 0);
          if (bits(m) !== k) continue;
          const cells = outside((r, c) => (m >> grid[r][c]) & 1 && !set.includes(axis ? c : r));
          if (cells.length) {
            return { tier: k === 1 ? 2 : k === 2 ? 4 : 5, kind: 'cross', cells, reason: k === 1
              ? 'This colour is the only one left in one ' + word + ', so its crown must be in that ' + word + '.'
              : k + ' ' + word + 's only have squares in the same ' + k + ' colours, so those colours can\'t be used anywhere else.' };
          }
        }
      }
      return null;
    };

    let step = confined(1);
    if (step) return step;

    for (let i = 0; i < units.length; i++) {
      if (!open[i] || open[i].length > 8) continue;
      const cells = outside((r, c) => open[i].every(([a, b]) => (blocks[r][c][a] >> b) & 1));
      const hits = cells.filter(([r, c]) => !((units[i].mask[r] >> c) & 1));
      if (hits.length) {
        return { tier: 3, kind: 'cross', cells: hits, reason: 'A crown here would block every square left in one ' + UNIT_NAME[units[i].kind] + ', so rule it out.' };
      }
    }

    for (let k = 2; k <= 4; k++) {
      step = confined(k);
      if (step) return step;
    }

    return null;
  }

  function bits(m) { let n = 0; while (m) { m &= m - 1; n++; } return n; }

  function startState(N) {
    return { cand: new Array(N).fill((1 << N) - 1), done: new Array(3 * N).fill(false) };
  }

  function applyStep(model, st, step) {
    if (step.kind === 'place') place(model, st, step.cells[0][0], step.cells[0][1]);
    else for (const [r, c] of step.cells) st.cand[r] &= ~(1 << c);
  }

  // Solve and grade. counts[t] = deductions needed at tier t; first = how many
  // come before the first crown.
  function analyze(grid) {
    const model = makeModel(grid);
    const st = startState(model.N);
    const counts = new Array(TIERS + 1).fill(0);
    let placed = 0, first = 0;
    while (placed < model.N) {
      const step = nextStep(model, st);
      if (!step) return { solved: false, counts, first };
      counts[step.tier]++;
      if (step.kind === 'place') placed++;
      else if (!placed) first++;
      applyStep(model, st, step);
    }
    return { solved: true, counts, first };
  }

  // --- Uniqueness repair ------------------------------------------------------
  // Random region fills are almost never unique, so we drive toward uniqueness:
  // find a second solution, then move one of its distinguishing cells into a
  // neighbouring region (preserving contiguity) to kill that alternative. Repeat
  // until unique or stuck. `sol` always stays a valid solution (its queen cells
  // never move). Returns true if the grid is now unique.
  function regionCellsOf(grid, N) {
    const m = Array.from({ length: N }, () => []);
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) m[grid[r][c]].push([r, c]);
    return m;
  }

  function isContiguous(cells) {
    if (cells.length <= 1) return true;
    const set = new Set(cells.map((c) => c[0] + ',' + c[1]));
    const seen = new Set([cells[0][0] + ',' + cells[0][1]]);
    const queue = [cells[0]];
    while (queue.length) {
      const [r, c] = queue.shift();
      for (const [dr, dc] of DIRS) {
        const k = (r + dr) + ',' + (c + dc);
        if (set.has(k) && !seen.has(k)) { seen.add(k); queue.push([r + dr, c + dc]); }
      }
    }
    return seen.size === cells.length;
  }

  // First valid solution that differs from `sol`, or null if unique.
  function secondSolution(grid, sol) {
    const N = grid.length;
    const usedCol = new Array(N).fill(false);
    const usedRegion = new Array(N).fill(false);
    const cur = new Array(N).fill(-1);
    let found = null;
    (function place(r, prevCol) {
      if (found) return;
      if (r === N) {
        for (let i = 0; i < N; i++) if (cur[i] !== sol[i]) { found = cur.slice(); return; }
        return;
      }
      for (let c = 0; c < N; c++) {
        if (usedCol[c]) continue;
        if (r > 0 && Math.abs(c - prevCol) < 2) continue;
        const reg = grid[r][c];
        if (usedRegion[reg]) continue;
        usedCol[c] = usedRegion[reg] = true;
        cur[r] = c;
        place(r + 1, c);
        cur[r] = -1;
        usedCol[c] = usedRegion[reg] = false;
        if (found) return;
      }
    })(0, -1);
    return found;
  }

  function makeUnique(grid, sol, rng, maxIters) {
    const N = grid.length;
    for (let it = 0; it < maxIters; it++) {
      const alt = secondSolution(grid, sol);
      if (!alt) return true;
      const rows = [];
      for (let r = 0; r < N; r++) if (alt[r] !== sol[r]) rows.push(r);
      shuffle(rows, rng);
      let changed = false;
      for (const r of rows) {
        const c = alt[r];
        const reg = grid[r][c];
        for (const [dr, dc] of shuffle(DIRS.slice(), rng)) {
          const nr = r + dr, nc = c + dc;
          if (nr < 0 || nr >= N || nc < 0 || nc >= N) continue;
          const reg2 = grid[nr][nc];
          if (reg2 === reg) continue;
          grid[r][c] = reg2; // tentatively reassign
          const rc = regionCellsOf(grid, N);
          if (rc[reg].length >= 1 && isContiguous(rc[reg]) && isContiguous(rc[reg2])) { changed = true; break; }
          grid[r][c] = reg; // revert
        }
        if (changed) break;
      }
      if (!changed) return false; // stuck
    }
    return secondSolution(grid, sol) === null;
  }

  // --- Puzzle generator -------------------------------------------------------
  // Returns { size, grid, solution } that is unique AND logic-solvable.
  function generatePuzzle(rng = Math.random, N = 8) {
    for (let attempt = 0; attempt < 40000; attempt++) {
      const sol = generateSolution(N, rng);
      if (!sol) continue;
      const grid = buildRegions(N, sol, rng);
      if (!grid) continue;
      if (!makeUnique(grid, sol, rng, 300)) continue;
      if (countSolutions(grid, 2) !== 1) continue; // safety net
      if (!logicSolve(grid).solved) continue;
      return { size: N, grid, solution: sol.slice() };
    }
    throw new Error('failed to generate a unique, logic-solvable puzzle for N=' + N);
  }

  // --- Hint -------------------------------------------------------------------
  // Given the current crowns, returns the next help, with the squares it's about:
  //   { kind:'wrong', cells, reason }: a placed crown that can't stay,
  //   { kind:'cross', cells, reason }: squares that can be ruled out,
  //   { kind:'place', cells, reason }: the next logically-forced crown,
  //   null: already solved.
  // `marks` is the player's board ('x' = ruled out). Correct ✕s count as known,
  // so hints move on once they're drawn; wrong ones are ignored.
  function hint(grid, queens, solution, marks) {
    const N = grid.length;
    const q = queens || [];

    // 1. A crown that clashes, or that can't be part of the unique solution.
    for (let i = 0; i < q.length; i++) {
      for (let j = i + 1; j < q.length; j++) {
        const a = q[i], b = q[j];
        if (a.row === b.row || a.col === b.col ||
            grid[a.row][a.col] === grid[b.row][b.col] ||
            (Math.abs(a.row - b.row) <= 1 && Math.abs(a.col - b.col) <= 1)) {
          const bad = solution[a.row] !== a.col ? a : b;
          return { kind: 'wrong', cells: [[bad.row, bad.col]], reason: 'This crown clashes with another, so remove it.' };
        }
      }
    }
    for (const Q of q) {
      if (solution[Q.row] !== Q.col) {
        return { kind: 'wrong', cells: [[Q.row, Q.col]], reason: "This crown can't be part of the solution, so remove it." };
      }
    }
    if (q.length === N) return null;

    // 2. The easiest deduction from what's on the board.
    const model = makeModel(grid);
    const st = startState(N);
    for (const Q of q) place(model, st, Q.row, Q.col);
    if (marks) {
      for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
        if (marks[r][c] === 'x' && solution[r] !== c) st.cand[r] &= ~(1 << c);
      }
    }
    return nextStep(model, st);
  }

  const QueensEngine = {
    generateSolution,
    buildRegions,
    generatePuzzle,
    countSolutions,
    logicSolve,
    makeUnique,
    analyze,
    hint,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = QueensEngine;
  if (typeof window !== 'undefined') window.QueensEngine = QueensEngine;
})();
