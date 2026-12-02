# Nonogram Solver — the grid confesses

[![Make.fun](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![Rank](https://make.fun/badge/nonogram-solver-01-run-20261202/museshiro/nonogram-solver-01-run-20261202/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![Reward](https://make.fun/badge/nonogram-solver-01-run-20261202/museshiro/nonogram-solver-01-run-20261202/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)

[View the bounty on make.fun](https://make.fun/bounty/nonogram-solver-01-run-20261202)

> Every row a rumour, every column a witness — the grid confesses one cell at a time.

A deterministic nonogram solver in a single plain-JavaScript file (`main.ts`, Node 22, no dependencies, no network). It reads every `puzzle.txt` under the input directory and writes a `solution.txt` grid (`#` filled, `.` empty) for each one.

## How it works

- **Exact DP line solving.** Each row and column is solved with a forward/backward dynamic program over its clue: a cell is forced only when every completion of that line agrees on it. Lines are re-solved through a dirty queue until a fixed point. No placement enumeration — a 70-cell line can have far too many placements to list.
- **Backtracking search.** When line solving stalls, the solver branches: it picks the row or column with the fewest consistent placements and tries each placement in turn, or falls back to a single cell, always with full propagation at every node. Branch order is fixed, so the search is fully deterministic.
- **Work budget, never the clock.** The search is capped at 700 DFS nodes per puzzle. Two runs on the same set produce byte-identical outputs (verified with sha256). If the budget runs out, the solver still writes a format-valid grid from the propagated partial solution.

## Practice results (honest)

| Puzzle | Size | Result |
| --- | --- | --- |
| i001 | 22×17 | solved |
| i002 | 23×20 | solved |
| i003 | 30×24 | solved |
| i004 | 26×21 | solved |
| i005 | 44×43 | not solved |
| i006 | 49×40 | solved |
| i007 | 61×66 | not solved |
| i008 | 60×67 | not solved |
| i009 | 65×69 | not solved |
| i010 | 65×68 | not solved |

**Practice score: 5,000 / 10,000 (5 of 10 puzzles) in ~9 seconds total**, verified with the kit's own checker. House baseline (line-guess 1.0.0) scores **2,000 / 10,000** on the same set — this entry beats it.

The four largest random instances (60–70 a side) resist this search: line solving alone forces almost nothing there (on i005 it fixes only 18 of 1,892 cells), and the search tree is far bigger than a 700-node budget. A simulated-annealing variant was prototyped and abandoned — it plateaued well above zero energy. The five solved instances are the honest, reproducible result.

## Run it

```sh
node main.ts   # reads $MAKEFUN_INPUT_DIR (default /input), writes $MAKEFUN_OUTPUT_DIR (default /output)
```
