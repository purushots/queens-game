/* What makes one Queens board play like another, as numbers. Used to compare
 * generated boards with past LinkedIn ones. */
'use strict';

const engine = require('../js/queens-engine.js');

function features(grid) {
  const N = grid.length;
  const a = engine.analyze(grid);
  if (!a.solved) return null;
  const size = {}, block = {};
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    const g = grid[r][c];
    size[g] = (size[g] || 0) + 1;
    if (r + 1 < N && c + 1 < N && grid[r + 1][c] === g && grid[r][c + 1] === g && grid[r + 1][c + 1] === g) block[g] = (block[g] || 0) + 1;
  }
  const ids = Object.keys(size).sort((x, y) => size[x] - size[y]);
  const small = ids.slice(0, -1);
  return {
    size: N,
    line: a.counts[2],     // one colour, one line
    block: a.counts[3],    // square that would block a whole unit
    two: a.counts[4],      // two colours, two lines
    three: a.counts[5],    // three or four colours
    first: a.first,        // deductions before the first crown
    sizes: ids.map((g) => size[g]),
    chunky: small.reduce((s, g) => s + (block[g] || 0), 0) / small.reduce((s, g) => s + size[g], 0),
  };
}

module.exports = { features };
