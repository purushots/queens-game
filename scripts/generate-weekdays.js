/*
 * Build the weekday packs: js/weekdays.js, 100 boards for each day, Monday first.
 *
 *   node scripts/generate-weekdays.js
 *
 * scripts/weekday-profile.json describes past LinkedIn dailies as numbers only
 * (board size, region sizes, deductions needed), never the boards themselves.
 * Each day draws original boards shaped like that day's profiles, then keeps the
 * ones that play closest to them. Same seeds, same output.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const engine = require('../js/queens-engine.js');
const { features } = require('./features.js');
const PROFILE = require('./weekday-profile.json');

const PER_DAY = 100;
const POOL = 9000; // solvable boards drawn per day
const OUT = path.join(__dirname, '..', 'js', 'weekdays.js');
const DIRS = [[0, 1], [0, -1], [1, 0], [-1, 0]];

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (list, rng) => list[Math.floor(rng() * list.length)];
function shuffle(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// LinkedIn's boards are thin shapes laid over one big background colour. Grow
// each shape from its crown to a target size, and give the rest to the background.
function drawRegions(sol, sizes, rng) {
  const N = sol.length;
  const grid = Array.from({ length: N }, () => new Array(N).fill(-1));
  const at = (r, c) => (r >= 0 && r < N && c >= 0 && c < N ? grid[r][c] : -2);
  sol.forEach((c, r) => { grid[r][c] = r; });
  const order = shuffle(sol.map((_, r) => r), rng);
  const bg = order[N - 1];
  const thin = rng() * 6;
  const target = {};
  order.slice(0, -1).forEach((id, i) => { target[id] = Math.max(1, sizes[i] + Math.floor(rng() * 3) - 1); });

  const live = new Set(order.slice(0, -1).filter((id) => target[id] > 1));
  const cells = sol.map((c, r) => [[r, c]]);
  while (live.size) {
    const id = pick([...live], rng);
    const options = [];
    for (const [r, c] of cells[id]) for (const [dr, dc] of DIRS) {
      if (at(r + dr, c + dc) !== -1) continue;
      const touching = DIRS.filter(([a, b]) => at(r + dr + a, c + dc + b) === id).length;
      const corner = [[1, 1], [1, -1], [-1, 1], [-1, -1]].filter(([a, b]) => at(r + dr + a, c + dc + b) === id).length;
      options.push([r + dr, c + dc, Math.exp(-thin * (touching - 1 + corner * 0.3))]);
    }
    if (!options.length) { live.delete(id); continue; }
    let x = rng() * options.reduce((s, o) => s + o[2], 0);
    const cell = options.find((o) => (x -= o[2]) <= 0) || options[0];
    grid[cell[0]][cell[1]] = id;
    cells[id].push(cell);
    if (cells[id].length >= target[id]) live.delete(id);
  }

  // Flood the background from its crown, then hand stranded cells to a neighbour.
  const queue = [[bg, sol[bg]]];
  while (queue.length) {
    const [r, c] = queue.pop();
    for (const [dr, dc] of DIRS) if (at(r + dr, c + dc) === -1) { grid[r + dr][c + dc] = bg; queue.push([r + dr, c + dc]); }
  }
  for (let left = true; left;) {
    left = false;
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      if (grid[r][c] !== -1) continue;
      const near = DIRS.map(([a, b]) => at(r + a, c + b)).filter((g) => g >= 0);
      if (near.length) grid[r][c] = pick(near, rng); else left = true;
    }
  }
  return grid;
}

const KEYS = { line: 1.5, block: 2, two: 2.5, three: 2.5, first: 1.5, chunky: 0.5 };

function distance(f, p, sd) {
  if (f.size !== p.size) return Infinity;
  let d = 0;
  for (const k in KEYS) d += KEYS[k] * ((f[k] - p[k]) / sd[k]) ** 2;
  for (let i = 0; i < f.size; i++) d += 0.5 * ((f.sizes[i] - p.sizes[i]) / (2 + p.sizes[i] / 3)) ** 2;
  return d;
}

function buildDay(day) {
  const rng = mulberry32(0x9e11 + day * 7919);
  const profiles = PROFILE[day];
  const everyone = PROFILE.flat();
  const sd = {};
  for (const k in KEYS) {
    const mean = everyone.reduce((s, p) => s + p[k], 0) / everyone.length;
    sd[k] = Math.sqrt(everyone.reduce((s, p) => s + (p[k] - mean) ** 2, 0) / everyone.length);
  }
  const pool = [];
  while (pool.length < POOL) {
    const p = pick(profiles, rng);
    const sol = engine.generateSolution(p.size, rng);
    const grid = drawRegions(sol, shuffle(p.sizes.slice(0, -1), rng), rng);
    if (!engine.makeUnique(grid, sol, rng, 60)) continue;
    const f = features(grid);
    if (f) pool.push({ grid, sol, f });
  }
  // Deal the day's profiles round and round; each takes its nearest unused board.
  const chosen = [];
  const used = new Set();
  const order = shuffle(profiles.slice(), rng);
  for (let i = 0; i < PER_DAY; i++) {
    const p = order[i % order.length];
    let best = -1, bestD = Infinity;
    pool.forEach((b, j) => {
      if (used.has(j)) return;
      const d = distance(b.f, p, sd);
      if (d < bestD) { bestD = d; best = j; }
    });
    used.add(best);
    chosen.push({ size: p.size, grid: pool[best].grid, solution: pool[best].sol });
  }
  return shuffle(chosen, rng);
}

if (!isMainThread) {
  parentPort.postMessage(buildDay(workerData));
} else {
  const days = new Array(7);
  let next = 0;
  const run = () => {
    if (next > 6) return;
    const day = next++;
    new Worker(__filename, { workerData: day })
      .on('error', (e) => { throw e; })
      .on('message', (list) => {
        days[day] = list;
        console.log('day ' + (day + 1) + ' of 7 done');
        if (Object.keys(days).length === 7) {
          fs.writeFileSync(OUT, '/* Weekday boards, Monday first. Generated by scripts/generate-weekdays.js. Do not edit by hand. */\n' +
            'window.QUEENS_WEEKDAYS = [\n' + days.map((d) => '[\n' + d.map((p) => JSON.stringify(p)).join(',\n') + '\n]').join(',\n') + '\n];\n');
        }
        run();
      });
  };
  for (let i = 0; i < Math.max(1, Math.min(7, os.cpus().length - 2)); i++) run();
}
