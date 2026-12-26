/* Print each day's boards next to past LinkedIn dailies, on the same measures.
 *   node scripts/compare-weekdays.js */
'use strict';

const fs = require('fs');
const path = require('path');
const { features } = require('./features.js');
const PROFILE = require('./weekday-profile.json');

const win = {};
new Function('window', fs.readFileSync(path.join(__dirname, '..', 'js', 'weekdays.js'), 'utf8'))(win);
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const COLS = { size: (f) => f.size, line: (f) => f.line, block: (f) => f.block, two: (f) => f.two, three: (f) => f.three, first: (f) => f.first, 'biggest': (f) => f.sizes.at(-1), chunky: (f) => f.chunky };
const mean = (l, fn) => l.reduce((s, x) => s + fn(x), 0) / l.length;

console.log('mean per board, past dailies / generated');
console.log('day   n  ' + Object.keys(COLS).map((k) => k.padStart(15)).join(''));
DAYS.forEach((d, i) => {
  const gen = win.QUEENS_WEEKDAYS[i].map((p) => features(p.grid));
  console.log(d, String(PROFILE[i].length).padStart(4), ' ' + Object.values(COLS).map((fn) =>
    (mean(PROFILE[i], fn).toFixed(2) + ' / ' + mean(gen, fn).toFixed(2)).padStart(15)).join(''));
});
