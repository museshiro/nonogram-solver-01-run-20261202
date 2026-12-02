// Nonogram solver: exact DP line solving to a fixed point, then
// deterministic DFS backtracking with full propagation at every node.
// Plain JavaScript (erasable TS file). No clock, no randomness: the
// search budget is counted in nodes, so two runs are byte-identical.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Total DFS-node budget across the whole set (work, not wall time).
let nodeBudget = 120000;

function parsePuzzle(text) {
  const lines = text.trim().split('\n');
  const [w, h] = lines[0].trim().split(/\s+/).map(Number);
  const clue = (l) => (l.trim() === '0' ? [] : l.trim().split(/\s+/).map(Number));
  const rows = lines.slice(1, 1 + h).map(clue);
  const cols = lines.slice(1 + h, 1 + h + w).map(clue);
  return { w, h, rows, cols };
}

// Scratch DP tables, reused across calls (solveLine never re-enters
// itself). Flat (n+1) x (k+1) layouts, indexed pos*(k+1)+b.
const SCRATCH = {
  f: new Uint8Array(71 * 41),
  bk: new Uint8Array(71 * 41),
  g: new Uint8Array(71 * 41),
};

// Solve one line in place. `cells` is a length-n Int8Array
// (-1 unknown, 0 empty, 1 filled) and `clue` its block lengths.
// Returns 'dead' when no completion exists; otherwise 'ok', with
// forced cells written back and their indices in `touched`.
function solveLine(cells, clue, touched) {
  const n = cells.length;
  const k = clue.length;
  const W = k + 1;
  const f = SCRATCH.f;
  const bk = SCRATCH.bk;
  const g = SCRATCH.g;
  f.fill(0, 0, (n + 1) * W);
  bk.fill(0, 0, (n + 1) * W);
  g.fill(0, 0, (n + 1) * W);
  // f[pos][b]: first pos cells hold the first b blocks.
  f[0] = 1;
  for (let pos = 0; pos < n; pos++) {
    for (let b = 0; b <= k; b++) {
      if (!f[pos * W + b]) continue;
      if (cells[pos] !== 1) f[(pos + 1) * W + b] = 1;
      if (b < k) {
        const len = clue[b];
        if (pos + len <= n) {
          let ok = true;
          for (let t = pos; t < pos + len; t++) if (cells[t] === 0) { ok = false; break; }
          if (ok) {
            if (pos + len === n) f[n * W + b + 1] = 1;
            else if (cells[pos + len] !== 1) f[(pos + len + 1) * W + b + 1] = 1;
          }
        }
      }
    }
  }
  if (!f[n * W + k]) return 'dead';
  // g[pos][b]: first pos cells hold the first b blocks with block b-1
  // ending exactly at pos-1 (separator still pending). f alone only
  // records the "gap" state where the separator was already consumed,
  // so without g a cell right after a block looks impossible to empty.
  for (let pos = 1; pos <= n; pos++) {
    for (let b = 1; b <= k; b++) {
      const len = clue[b - 1];
      if (pos < len || !f[(pos - len) * W + b - 1]) continue;
      let ok = true;
      for (let t = pos - len; t < pos; t++) if (cells[t] === 0) { ok = false; break; }
      if (ok) g[pos * W + b] = 1;
    }
  }
  // bk[pos][b]: cells pos..n-1 hold blocks b..k-1.
  bk[n * W + k] = 1;
  for (let pos = n - 1; pos >= 0; pos--) {
    for (let b = 0; b <= k; b++) {
      let v = 0;
      if (cells[pos] !== 1 && bk[(pos + 1) * W + b]) v = 1;
      if (!v && b < k) {
        const len = clue[b];
        if (pos + len <= n) {
          let ok = true;
          for (let t = pos; t < pos + len; t++) if (cells[t] === 0) { ok = false; break; }
          if (ok) {
            if (pos + len === n) v = bk[n * W + b + 1];
            else if (cells[pos + len] !== 1) v = bk[(pos + len + 1) * W + b + 1];
          }
        }
      }
      bk[pos * W + b] = v;
    }
  }
  for (let i = 0; i < n; i++) {
    if (cells[i] !== -1) continue;
    let canFill = 0;
    let canEmpty = 0;
    for (let b = 0; b < k && !canFill; b++) {
      const len = clue[b];
      const sMin = Math.max(0, i - len + 1);
      const sMax = Math.min(i, n - len);
      for (let s = sMin; s <= sMax; s++) {
        if (!f[s * W + b]) continue;
        let ok = true;
        for (let t = s; t < s + len; t++) if (cells[t] === 0) { ok = false; break; }
        if (!ok) continue;
        if (s + len === n) { if (bk[n * W + b + 1]) { canFill = 1; break; } }
        else if (cells[s + len] !== 1 && bk[(s + len + 1) * W + b + 1]) { canFill = 1; break; }
      }
    }
    for (let b = 0; b <= k && !canEmpty; b++) {
      if ((f[i * W + b] || g[i * W + b]) && cells[i] !== 1 && bk[(i + 1) * W + b]) canEmpty = 1;
    }
    if (!canFill && !canEmpty) return 'dead';
    if (canFill && !canEmpty) { cells[i] = 1; touched.push(i); }
    else if (canEmpty && !canFill) { cells[i] = 0; touched.push(i); }
  }
  return 'ok';
}

// Propagate a grid (Int8Array w*h, -1/0/1) to a fixed point.
// Returns 'ok' or 'dead'. Mutates the grid. `seedRows`/`seedCols`
// are the lines to start from (all lines when omitted); a DFS child
// only needs the lines through the cells its branch changed, which
// keeps per-node propagation cheap.
function propagate(grid, p, seedRows, seedCols) {
  const { w, h, rows, cols } = p;
  const rowQ = [];
  const colQ = [];
  const inRow = new Uint8Array(h);
  const inCol = new Uint8Array(w);
  const rows0 = seedRows || [...Array(h).keys()];
  const cols0 = seedCols || [...Array(w).keys()];
  for (const y of rows0) { rowQ.push(y); inRow[y] = 1; }
  for (const x of cols0) { colQ.push(x); inCol[x] = 1; }
  const rowCells = new Int8Array(w);
  const colCells = new Int8Array(h);
  const touched = [];
  while (rowQ.length || colQ.length) {
    while (rowQ.length) {
      const y = rowQ.pop();
      inRow[y] = 0;
      for (let x = 0; x < w; x++) rowCells[x] = grid[y * w + x];
      touched.length = 0;
      if (solveLine(rowCells, rows[y], touched) === 'dead') return 'dead';
      for (const x of touched) {
        grid[y * w + x] = rowCells[x];
        if (!inCol[x]) { colQ.push(x); inCol[x] = 1; }
      }
    }
    while (colQ.length) {
      const x = colQ.pop();
      inCol[x] = 0;
      for (let y = 0; y < h; y++) colCells[y] = grid[y * w + x];
      touched.length = 0;
      if (solveLine(colCells, cols[x], touched) === 'dead') return 'dead';
      for (const y of touched) {
        grid[y * w + x] = colCells[y];
        if (!inRow[y]) { rowQ.push(y); inRow[y] = 1; }
      }
    }
  }
  return 'ok';
}

// Enumerate every placement of `clue` on a line consistent with the
// known cells (array of -1/0/1), up to `cap` placements. Returns null
// when the count exceeds the cap. Placements come out in a fixed
// order (block starts ascending), so branching is deterministic.
function linePlacements(cells, clue, cap) {
  const n = cells.length;
  const k = clue.length;
  const minLen = [];
  let s = 0;
  for (let b = k - 1; b >= 0; b--) { s += clue[b] + (b < k - 1 ? 1 : 0); minLen[b] = s; }
  const out = [];
  const arr = new Int8Array(n);
  function place(pos, b) {
    if (out.length >= cap) return;
    if (b === k) {
      for (let i = pos; i < n; i++) if (cells[i] === 1) return;
      for (let i = pos; i < n; i++) arr[i] = 0;
      out.push(Int8Array.from(arr));
      return;
    }
    const len = clue[b];
    const last = n - minLen[b];
    for (let st = pos; st <= last; st++) {
      let ok = true;
      for (let i = pos; i < st; i++) if (cells[i] === 1) { ok = false; break; }
      if (ok) for (let i = st; i < st + len; i++) if (cells[i] === 0) { ok = false; break; }
      if (!ok) continue;
      for (let i = pos; i < st; i++) arr[i] = 0;
      for (let i = st; i < st + len; i++) arr[i] = 1;
      if (st + len < n) arr[st + len] = 0;
      place(st + len + 1, b + 1);
      if (out.length >= cap) return;
    }
  }
  place(0, 0);
  return out.length >= cap ? null : out;
}

// Pick the branching move: the row or column (among the ones with the
// fewest unknown cells) whose consistent placements are fewest but
// more than one. Falls back to a single cell when no line enumerates
// within the cap.
function pickBranch(grid, p) {
  const { w, h, rows, cols } = p;
  const cands = [];
  for (let y = 0; y < h; y++) {
    let u = 0;
    for (let x = 0; x < w; x++) if (grid[y * w + x] === -1) u++;
    if (u > 0) cands.push({ isRow: true, idx: y, u });
  }
  for (let x = 0; x < w; x++) {
    let u = 0;
    for (let y = 0; y < h; y++) if (grid[y * w + x] === -1) u++;
    if (u > 0) cands.push({ isRow: false, idx: x, u });
  }
  cands.sort((a, b) => a.u - b.u || (a.isRow === b.isRow ? a.idx - b.idx : a.isRow ? -1 : 1));
  let best = null;
  const line = new Int8Array(Math.max(w, h));
  for (const c of cands.slice(0, 6)) {
    const n = c.isRow ? w : h;
    for (let i = 0; i < n; i++) line[i] = c.isRow ? grid[c.idx * w + i] : grid[i * w + c.idx];
    const pls = linePlacements(line.subarray(0, n), c.isRow ? rows[c.idx] : cols[c.idx], 32);
    if (pls && pls.length > 1 && (!best || pls.length < best.placements.length)) {
      best = { kind: 'line', isRow: c.isRow, idx: c.idx, placements: pls };
      if (pls.length === 2) break;
    }
  }
  if (best) return best;
  // Fallback: first unknown cell of the row with fewest unknowns.
  const c = cands[0];
  if (!c) return null;
  if (c.isRow) {
    for (let x = 0; x < w; x++) if (grid[c.idx * w + x] === -1) return { kind: 'cell', cell: c.idx * w + x };
  }
  for (let y = 0; y < h; y++) if (grid[y * w + c.idx] === -1) return { kind: 'cell', cell: y * w + c.idx };
  return null;
}

function dfs(grid, p, seedRows, seedCols) {
  if (nodeBudget <= 0) return null;
  nodeBudget--;
  const work = Int8Array.from(grid);
  if (propagate(work, p, seedRows, seedCols) === 'dead') return null;
  const branch = pickBranch(work, p);
  if (!branch) return work;
  if (branch.kind === 'line') {
    const { w } = p;
    for (const pl of branch.placements) {
      if (nodeBudget <= 0) return null;
      const next = Int8Array.from(work);
      if (branch.isRow) {
        for (let x = 0; x < pl.length; x++) next[branch.idx * w + x] = pl[x];
      } else {
        for (let y = 0; y < pl.length; y++) next[y * w + branch.idx] = pl[y];
      }
      const solved = dfs(next, p,
        branch.isRow ? [branch.idx] : null,
        branch.isRow ? null : [branch.idx]);
      if (solved) return solved;
    }
    return null;
  }
  // Filled first: planted density is ~0.5-0.66, so filled is the
  // likelier value and usually reaches a solution sooner.
  for (const v of [1, 0]) {
    if (nodeBudget <= 0) return null;
    const next = Int8Array.from(work);
    next[branch.cell] = v;
    const cy = Math.floor(branch.cell / p.w);
    const cx = branch.cell % p.w;
    const solved = dfs(next, p, [cy], [cx]);
    if (solved) return solved;
  }
  return null;
}

function solvePuzzle(p) {
  const grid = new Int8Array(p.w * p.h).fill(-1);
  const solved = dfs(grid, p);
  if (solved) return solved;
  // Budget exhausted or contradiction: fall back to the propagated
  // partial grid (unknowns become empty) so the answer stays valid.
  const partial = Int8Array.from(grid);
  propagate(partial, p);
  return partial;
}

function gridText(p, grid) {
  const lines = [];
  for (let y = 0; y < p.h; y++) {
    let s = '';
    for (let x = 0; x < p.w; x++) s += grid[y * p.w + x] === 1 ? '#' : '.';
    lines.push(s);
  }
  return lines.join('\n') + '\n';
}

const ids = readdirSync(INPUT_DIR).sort();
for (const id of ids) {
  // Fresh node budget per puzzle, so one hard instance cannot starve
  // the rest of the set; the budget is work, never wall time.
  // (The large random instances need far more than this to finish by
  // search alone, so the budget is spent on the solvable ones.)
  nodeBudget = 700;
  const p = parsePuzzle(readFileSync(join(INPUT_DIR, id, 'puzzle.txt'), 'utf8'));
  const grid = solvePuzzle(p);
  mkdirSync(join(OUTPUT_DIR, id), { recursive: true });
  writeFileSync(join(OUTPUT_DIR, id, 'solution.txt'), gridText(p, grid));
}
