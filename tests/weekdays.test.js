'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const engine = require('../js/queens-engine.js');

const win = {};
new Function('window', fs.readFileSync(path.join(__dirname, '..', 'js', 'weekdays.js'), 'utf8'))(win);
const PACK = win.QUEENS_WEEKDAYS;

test('weekdays: 100 different boards for each of the seven days', () => {
  assert.deepEqual(PACK.map((d) => d.length), new Array(7).fill(100));
  assert.equal(new Set(PACK.flat().map((p) => JSON.stringify(p))).size, 700);
});

test('weekdays: every board has one solution, reachable without guessing', () => {
  PACK.forEach((day, d) => day.forEach((p, i) => {
    const label = 'day ' + (d + 1) + ' board ' + (i + 1);
    assert.equal(p.grid.length, p.size, label);
    assert.equal(engine.countSolutions(p.grid, 2), 1, label + ': one solution');
    assert.ok(engine.analyze(p.grid).solved, label + ': solvable by logic');
    // The stored solution is that solution: one crown per row, column and colour.
    assert.equal(new Set(p.solution).size, p.size, label);
    assert.equal(new Set(p.solution.map((c, r) => p.grid[r][c])).size, p.size, label);
    p.solution.forEach((c, r) => assert.ok(r === 0 || Math.abs(c - p.solution[r - 1]) > 1, label));
  }));
});
