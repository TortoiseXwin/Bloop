'use strict';

// Max-weight rectangular assignment. weights[i][j] is a number, or null when row i may not take column j.
// Returns cols[i] = assigned column index, or -1. Hungarian algorithm, O(n^3), n = max(rows, cols).
function maxWeightAssignment(weights, nCols) {
  const nRows = weights.length;
  if (!nRows || !nCols) return new Array(nRows).fill(-1);
  const n = nRows + nCols;
  let maxW = 0;
  for (const row of weights) for (const w of row) if (w != null && w > maxW) maxW = w;
  const BIG = maxW * 4 + 1e6;
  const C = new Float64Array(n * n).fill(maxW);
  for (let i = 0; i < nRows; i++) {
    const row = weights[i];
    for (let j = 0; j < nCols; j++) C[i * n + j] = row[j] == null ? BIG : maxW - row[j];
  }

  const u = new Float64Array(n + 1), v = new Float64Array(n + 1);
  const p = new Int32Array(n + 1), way = new Int32Array(n + 1);
  const minv = new Float64Array(n + 1), used = new Uint8Array(n + 1);
  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    minv.fill(Infinity);
    used.fill(0);
    do {
      used[j0] = 1;
      const i0 = p[j0];
      const base = (i0 - 1) * n - 1;
      const ui0 = u[i0];
      let delta = Infinity, j1 = 0;
      for (let j = 1; j <= n; j++) {
        if (used[j]) continue;
        const cur = C[base + j] - ui0 - v[j];
        if (cur < minv[j]) { minv[j] = cur; way[j] = j0; }
        if (minv[j] < delta) { delta = minv[j]; j1 = j; }
      }
      for (let j = 0; j <= n; j++) {
        if (used[j]) { u[p[j]] += delta; v[j] -= delta; } else minv[j] -= delta;
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1; } while (j0);
  }

  const out = new Array(nRows).fill(-1);
  for (let j = 1; j <= n; j++) {
    const i = p[j] - 1, c = j - 1;
    if (i < nRows && c < nCols && weights[i][c] != null) out[i] = c;
  }
  return out;
}

module.exports = { maxWeightAssignment };
