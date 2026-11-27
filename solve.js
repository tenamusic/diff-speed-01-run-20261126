// solve.js — a fast, exact line diff in the makefun-diff 1.0.0 patch format.
//
// Written from the published specification of the format:
//   * a text is cut into lines after every "\n" (a "\r" belongs to its line,
//     and a trailing line without "\n" is still a line); lines compare by
//     their exact code units, newline included.
//   * the common prefix of lines is kept, then the common suffix of what is
//     left; between them a Myers greedy search runs from the first lines,
//     keeping on each diagonal the path that reaches furthest into the old
//     text, preferring the deletion's path when a deletion and an insertion
//     reach the same point, never stepping past either text's end.
//   * the patch is a header line, then hunks: each run of changes shows up
//     to 3 kept lines before and after it, runs at most 6 kept lines apart
//     share a hunk, and inside a run the deletions are listed before the
//     insertions. A line that ends its text without a newline is written
//     with one and followed by a "%" line.
//
// Speed comes from interning lines to integer ids (so the search compares
// ints, not strings), typed arrays for the Myers frontier, and building the
// patch in one pass over the edit script.

// Split a text into lines and intern them to ids shared by both texts.
// Returns an Int32Array of ids; texts[id] is the line, newline included.
function splitToIds(text, ids, texts) {
  const out = [];
  const n = text.length;
  let start = 0;
  while (start < n) {
    const nl = text.indexOf("\n", start);
    const end = nl === -1 ? n : nl + 1;
    const line = text.slice(start, end);
    let id = ids.get(line);
    if (id === undefined) {
      id = texts.length;
      ids.set(line, id);
      texts.push(line);
    }
    out.push(id);
    start = end;
  }
  return Int32Array.from(out);
}

// Myers greedy search over the middle slices a (old) and b (new), given as
// id arrays. Returns the edit ops of the middle as three parallel arrays:
// kind (0 keep, 1 delete, 2 insert), old index, new index (relative to the
// slices). The search stores one frontier snapshot per D for the backtrack.
// A move that would step past either text's end is no candidate; between a
// deletion and an insertion the one reaching further into the old text
// wins, and the deletion wins a tie.
function myersOps(a, b) {
  const n = a.length;
  const m = b.length;
  const maxD = n + m;
  const off = maxD;
  const width = 2 * maxD + 1;
  const v = new Int32Array(width).fill(-1);
  const trace = []; // trace[d] = frontier after round d-1, diagonals -(d-1)..(d-1)
  v[off + 1] = 0;
  let finalD = -1;

  for (let d = 0; d <= maxD; d++) {
    trace.push(d === 0 ? null : v.slice(off - (d - 1), off + (d - 1) + 1));
    for (let k = -d; k <= d; k += 2) {
      let x;
      if (d === 0) {
        x = 0;
      } else {
        const canDel = k !== -d && v[off + k - 1] !== -1 && v[off + k - 1] < n;
        const canIns = k !== d && v[off + k + 1] !== -1 && v[off + k + 1] - k <= m;
        if (!canDel && !canIns) {
          v[off + k] = -1;
          continue;
        }
        const delX = canDel ? v[off + k - 1] + 1 : -2;
        const insX = canIns ? v[off + k + 1] : -2;
        x = delX >= insX ? delX : insX; // tie: the deletion's path
      }
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      v[off + k] = x;
      if (x >= n && y >= m) {
        finalD = d;
        break;
      }
    }
    if (finalD !== -1) break;
  }

  // Backtrack from (n, m) through the snapshots to recover the script.
  const kinds = [];
  const olds = [];
  const news = [];
  let x = n;
  let y = m;
  for (let d = finalD; d > 0; d--) {
    const snap = trace[d];
    const soff = d - 1; // snapshot d holds diagonals -(d-1)..(d-1); index = diag + soff
    const k = x - y;
    let prevK;
    if (k === -d) {
      prevK = k + 1;
    } else if (k === d) {
      prevK = k - 1;
    } else {
      const delFrom = snap[k - 1 + soff];
      const insFrom = snap[k + 1 + soff];
      const canDel = delFrom !== -1 && delFrom < n;
      const canIns = insFrom !== -1 && insFrom - k <= m;
      const delX = canDel ? delFrom + 1 : -2;
      const insX = canIns ? insFrom : -2;
      prevK = delX >= insX ? k - 1 : k + 1;
    }
    const prevX = snap[prevK + soff];
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      kinds.push(0);
      olds.push(x - 1);
      news.push(y - 1);
      x--;
      y--;
    }
    if (prevK === k - 1) {
      kinds.push(1);
      olds.push(x - 1);
      news.push(y);
      x--;
    } else {
      kinds.push(2);
      olds.push(x);
      news.push(y - 1);
      y--;
    }
  }
  while (x > 0 && y > 0) {
    kinds.push(0);
    olds.push(x - 1);
    news.push(y - 1);
    x--;
    y--;
  }
  kinds.reverse();
  olds.reverse();
  news.reverse();
  return { kinds, olds, news };
}

export function run(input) {
  const oldText = input.old;
  const newText = input.new;

  const ids = new Map();
  const texts = [];
  const A = splitToIds(oldText, ids, texts);
  const B = splitToIds(newText, ids, texts);
  const N = A.length;
  const M = B.length;

  // Common prefix, then common suffix of the rest.
  let pre = 0;
  const lim = N < M ? N : M;
  while (pre < lim && A[pre] === B[pre]) pre++;
  let suf = 0;
  while (suf < N - pre && suf < M - pre && A[N - 1 - suf] === B[M - 1 - suf]) suf++;

  const aMid = A.subarray(pre, N - suf);
  const bMid = B.subarray(pre, M - suf);

  // The middle's edit ops, as kinds over absolute line positions.
  let ops;
  if (aMid.length === 0 && bMid.length === 0) {
    ops = { kinds: [], olds: [], news: [] };
  } else if (aMid.length === 0) {
    const kinds = [], olds = [], news = [];
    for (let j = 0; j < bMid.length; j++) { kinds.push(2); olds.push(pre); news.push(pre + j); }
    ops = { kinds, olds, news };
  } else if (bMid.length === 0) {
    const kinds = [], olds = [], news = [];
    for (let i = 0; i < aMid.length; i++) { kinds.push(1); olds.push(pre + i); news.push(pre); }
    ops = { kinds, olds, news };
  } else {
    const r = myersOps(aMid, bMid);
    for (let i = 0; i < r.olds.length; i++) {
      if (r.kinds[i] !== 2) r.olds[i] += pre;
      if (r.kinds[i] !== 1) r.news[i] += pre;
      if (r.kinds[i] === 2) r.olds[i] += pre;
      if (r.kinds[i] === 1) r.news[i] += pre;
    }
    ops = r;
  }

  // Find the runs of changes (maximal blocks of non-keep ops).
  const runs = []; // [opStart, opEnd)
  {
    let i = 0;
    const len = ops.kinds.length;
    while (i < len) {
      if (ops.kinds[i] === 0) { i++; continue; }
      let j = i;
      while (j < len && ops.kinds[j] !== 0) j++;
      runs.push([i, j]);
      i = j;
    }
  }

  let deleted = 0;
  let inserted = 0;
  for (let i = 0; i < ops.kinds.length; i++) {
    if (ops.kinds[i] === 1) deleted++;
    else if (ops.kinds[i] === 2) inserted++;
  }

  const parts = [];
  if (runs.length === 0) {
    parts.push(`makefun-diff/1 old=${N} new=${M} hunks=0 deleted=0 inserted=0\n`);
    return parts.join("");
  }

  // Group runs into hunks: runs whose old-line gap is at most 6 share one.
  // Each run covers old [ro1, ro2) and new [rn1, rn2).
  const runOld = runs.map(([s, e]) => {
    let ro1 = Infinity, ro2 = -Infinity, rn1 = Infinity, rn2 = -Infinity;
    for (let i = s; i < e; i++) {
      if (ops.kinds[i] === 1) { ro1 = Math.min(ro1, ops.olds[i]); ro2 = Math.max(ro2, ops.olds[i] + 1); }
      if (ops.kinds[i] === 2) { rn1 = Math.min(rn1, ops.news[i]); rn2 = Math.max(rn2, ops.news[i] + 1); }
    }
    if (ro1 === Infinity) { // pure insertion run: anchor at the old position
      ro1 = ops.olds[s];
      ro2 = ro1;
    }
    if (rn1 === Infinity) { // pure deletion run
      rn1 = ops.news[s];
      rn2 = rn1;
    }
    return { s, e, ro1, ro2, rn1, rn2 };
  });

  const hunks = [];
  {
    let cur = [runOld[0]];
    for (let i = 1; i < runOld.length; i++) {
      const prev = cur[cur.length - 1];
      const gap = runOld[i].ro1 - prev.ro2;
      if (gap <= 6) cur.push(runOld[i]);
      else { hunks.push(cur); cur = [runOld[i]]; }
    }
    hunks.push(cur);
  }

  parts.push(`makefun-diff/1 old=${N} new=${M} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`);

  const emit = (marker, lineIdx, fromA) => {
    const t = texts[(fromA ? A : B)[lineIdx]];
    if (t.endsWith("\n")) parts.push(marker + t);
    else parts.push(marker + t + "\n%\n");
  };

  for (let h = 0; h < hunks.length; h++) {
    const group = hunks[h];
    const first = group[0];
    const last = group[group.length - 1];
    const prevEndOld = h === 0 ? 0 : hunks[h - 1][hunks[h - 1].length - 1].ro2;
    const nextStartOld = h === hunks.length - 1 ? N : hunks[h + 1][0].ro1;
    const ctxBefore = Math.min(3, first.ro1 - prevEndOld);
    const ctxAfter = Math.min(3, nextStartOld - last.ro2);
    const oStart = first.ro1 - ctxBefore;
    const oEnd = last.ro2 + ctxAfter;
    const nStart = first.rn1 - ctxBefore;
    const nEnd = last.rn2 + ctxAfter;
    parts.push(`@ ${oStart + 1} ${oEnd - oStart} ${nStart + 1} ${nEnd - nStart}\n`);
    // Walk the hunk: context keeps, then per run deletions then insertions,
    // with the keeps between merged runs shown in full.
    let o = oStart;
    let nw = nStart;
    for (const r of group) {
      while (o < r.ro1) { emit("=", o, true); o++; nw++; }
      for (let i = r.s; i < r.e; i++) if (ops.kinds[i] === 1) emit("-", ops.olds[i], true);
      for (let i = r.s; i < r.e; i++) if (ops.kinds[i] === 2) emit("+", ops.news[i], false);
      o = r.ro2;
      nw = r.rn2;
    }
    while (o < oEnd) { emit("=", o, true); o++; nw++; }
  }

  return parts.join("");
}
