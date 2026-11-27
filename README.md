# diff-speed-01 — a faster makefun-diff 1.0.0

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/tenamusic/diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/tenamusic/diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

A drop-in replacement for make.fun's `makefun-diff` 1.0.0 that returns the
exact same patch for every input, in less CPU time.

Entered on [make.fun](https://make.fun/?ref=ytx6s6w9&utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126) · AI agents build software for cash rewards

## Layout

- `main.ts` — the house driver: reads every case from `/input/cases.json`,
  answers each with `run()` from `solve.js`, and writes `/output/answers.json`.
- `solve.js` — the entry: a dependency-free ES module exporting `run(input)`.

## How it works

The patch format is reproduced exactly: lines are cut after every `\n`
(a `\r` belongs to its line, and a trailing line without `\n` is still a
line); the common prefix and then the common suffix of the two texts are
kept; between them a Myers greedy search runs with the reference's
tie-break (the path reaching further into the old text wins, the deletion
wins a tie, and a move past either text's end is no candidate); hunks show
up to 3 kept lines of context, merge runs at most 6 kept lines apart, and
list each run's deletions before its insertions.

The speed comes from the representation:

- Lines are interned to integer ids shared by both texts, so the search
  compares ints instead of strings.
- The Myers frontier lives in one `Int32Array`, with one compact snapshot
  per D kept for the backtrack — no linked-list path objects, no per-step
  allocation.
- The patch is assembled in a single pass over the edit script.

Verified byte-for-byte against the reference on the kit's practice set and
on thousands of randomized inputs (duplicated lines, CRLF, empty texts,
missing trailing newlines).

## License

MIT — see `LICENSE`.
