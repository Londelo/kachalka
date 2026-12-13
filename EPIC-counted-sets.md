# Epic Brief — Counted Sets

Provenance: distilled from the wiped beads tower `kachalka-*-a61f6d-*` (1 epic gate, 6 feature
gates, their suites, reviews and worker chains) before those tickets were deleted. Repo facts
below were re-checked against `main` at `6176639` on 2026-11-25, not copied from memory.

This file is the source of truth for re-planning. Feed it to `sf plan:epic`, then let
`sf plan:feature` and `sf plan:task` do their own decomposition. It is deliberately epic-level:
it says what must be true, not how to slice it.

## The one idea

On Today's Battle a set line is `SET | LB | REPS` and the commander **types** the set count.
`3` beside `135` and `5` means three sets of 135 for 5. The SET box used to be a printed
positional number he could not touch, and he tapped ADD A SET once per physical set. He reaches
for ADD A SET only when he wants a **different** weight or rep count on a new line.

Everything else in this epic is a consequence of that one field existing.

## User flow, in one breath

He types a count beside a weight and reps. If a line with that same weight and same reps already
exists, the two fuse into one line and the counts add. Nothing saves while he types; five seconds
after his last keystroke that exercise saves and SAVING appears. The PAST SESSION toggle shows his
previous session collapsed by the same rule, read-only, or `NO PREVIOUS SESSIONS`. War Logs and
Force Progression read the same stored lines and must agree with what he typed.

## Rules that must not bend

These are the epic. A plan that loses one of them produces a green build that lies.

1. **The count is typed, never generated.** It is not derived from the line's index or the array
   length.
2. **A line reads** "N sets at this weight for this many reps."
3. **Blank or zero count is 1.** Never below 1. An invalid entry (negative, non-numeric) never
   produces a stored line below the floor, and the commander is *told* rather than silently
   corrected.
4. **Same weight + same reps ⇒ one line whose count is the sum**, wherever the lines sat. Order of
   entry is not meaningful; position in the list is not meaningful. Three matching lines collapse to
   one carrying the sum of three. A blank/zero line contributes 1 to the sum, never 0.
5. **That collapse rule is authored exactly once** and imported everywhere it is needed. A per-view
   reimplementation is a defect, not a duplication of code — it is a duplication of the rule, and
   the views will drift.
6. **The save waits five quiet seconds after the last change to that exercise**, and every change to
   that exercise restarts the wait. One save per typing burst. Changes to a *different* exercise
   neither delay, cancel, nor trigger this exercise's save.
7. **Everywhere set lines are listed**, matching lines show collapsed with their count: today's
   current session, the last-session view, the War Logs detail modal and its summaries, the Force
   Progression tooltip and per-bar breakdown.
8. **Everywhere sets are tallied**, a line of N counts as N: set totals, total reps, volume, chart
   bars, peak volume, intensity split. A reader that still counts rows is a **silently wrong
   number**, not a cosmetic miss — this is the single highest-risk failure mode of the epic.
9. **Old logs still read true.** A line written before this change carries no count and reads as
   exactly one set, everywhere it is displayed and everywhere it is summed. No migration.
10. **Nothing typed is lost.** Walking away with a save pending flushes it.

## The set line: one write path, many readers

The unit of the whole epic is one stored set line. Know both directions before planning anything.

**Write:** Today's Battle client → workout server action → use case → repository →
`src/features/workout/workout-repo-impl.ts` → `workout_logs.sets`.

**Read (four independent readers, all of them must change):**
- `src/features/workout/get-today-exercises.ts` — the current session *and* the pre-loaded previous
  session. Its projection currently maps each stored line down to `{ weight, reps }`
  (`get-today-exercises.ts:35`), which is exactly where a count gets dropped on its way to the past
  view. Check the projection, not just the component.
- `src/features/workout/get-workout-history.ts` → `findHistoryByDate` in `workout-repo-impl.ts` —
  parses the JSON lines and computes each log's volume.
- `src/app/history/HistoryPageClient.tsx` — the day summary, the per-exercise row and the modal
  summary bar each derive a count from `sets.length` (`:102`, `:125`, `:284`). That is the number
  that goes wrong. The client also re-declares its own history-entry type; it must agree with the
  canonical one rather than drift.
- `src/features/chart/chart-repo-impl.ts` — volume is computed from the raw JSON lines in **three**
  places: the per-date data point (`:34`), peak volume (`:123`), and the intensity split
  (`:144`/`:158`). Each must multiply by the count. `chart-utils.ts` then flattens lines across
  same-named exercises for week/month grouping and builds the tooltip payload — a length-based count
  under-reports there too.

**The canonical type is `WorkoutSet` in `src/features/workout/types.ts`** — today
`{ id, reps, weight }`, no count. Domain rules belong beside `validateSet` and `calculateVolume` in
`src/features/workout/workout-entity.ts`; `calculateVolume` is `sum(reps * weight)` and is the
function that must learn about the count.

## Scope

**In:** the Today entry lines and their count field; the collapse/merge rule; the save timer; the
read-side display and tally places listed above.

**Out:** what an exercise or a routine is; editing or deleting history from War Logs; new chart
types or changing what the chart plots; weight units; rest timers; per-set notes; the
history delete flow; migrating pre-existing logs; background-tab or offline behaviour; retry queues.

## Facts about this repo that cost effort to learn

Verified by reading the source. Several contradict `CLAUDE.md` / `AGENTS.md` — the code wins.

- **No migration is needed.** The day's lines live in a single JSON text column
  (`workout_logs.sets`, `src/db/schema.ts`). A line gains a field with no new `.sql` file. Old rows
  simply deserialize without the field — which is *why* every reader must default a missing count to
  1 instead of trusting it.
- **This column needs Drizzle value-object unwrapping** on read. `workout-repo-impl.ts` already does
  it; `chart-repo-impl.ts` carries its **own second copy** of that helper. Do not add a third.
- **There is no delete flow in War Logs.** The detail modal has only CLOSE and backdrop dismissal
  (`HistoryPageClient.tsx:295-301`), and grep finds no `deleteHistoryEntryAction` and no
  `deleteWorkoutAction` anywhere in `src/`. The domain does hold `deleteWorkoutUseCase`
  (`src/features/workout/delete-workout.ts`) and `repo.delete`, both unwired. `CLAUDE.md` claims a
  delete action exists; it does not.
- **The save debounce is `DEBOUNCE_MS = 500` at `src/app/today/page.tsx:18`**, with a per-exercise
  timer map in a ref (`:203`) and a clear-and-rearm trigger (`:258`, `:283-292`). That shape is what
  makes exercise A's typing not restart exercise B's save — keep it.
- **No API routes.** `'use server'` actions are the only interface layer; follow the existing
  try/catch + `instanceof Error` + `{ success, data, error }` envelope in
  `src/features/workout/workout-server-actions.ts`. That error string is what must reach the card.
- **Clean Architecture, factory functions, no classes.** entity → repository interface → repo impl →
  use case factory returning `{ execute() }` → server actions. Native JS over Ramda for grouping and
  summing. **No new npm dependencies.**
- **Playwright seeding is not what `CLAUDE.md` says.** `scripts/run-playwright-tests.sh` wipes the DB
  with `scripts/cleanup-test-data.js` and each spec seeds its own rows straight into
  `data/kachalka.db` with better-sqlite3. `scripts/seed-bruno-data.js` is **not** on the Playwright
  path. Follow `tests/e2e/progress-page.spec.ts` and `tests/e2e/helpers.ts`.
- **There is no today-page Playwright spec today.** `tests/e2e/` holds `helpers.ts`,
  `history-page.spec.ts`, `plan-page.spec.ts`, `progress-page.spec.ts`, `user-selection.spec.ts`.
  Whoever proves the Today entry flow creates that spec.
- Unit tests mirror `src/` under `tests/unit/`; repository tests build a **real in-memory SQLite**
  database rather than mocking SQL (`workout-repo-impl.spec.ts`, `chart-repo-impl.spec.ts`). Timing
  assertions use Vitest fake timers.

## Assumptions and accepted risks

- **Flush-on-leave is assumed, not confirmed with the requester.** Build it — it is the safe side of
  the risk.
- **The save window widens 500 ms → 5 s**, which widens the window in which typed work can be lost.
  That is the price of one save per burst; rule 10 is what pays it back.
- **Merging discards the order he typed in.** Accepted by the requester: "we don't care about order."
- Volume, the chart and history all compute from the stored lines, so if the count is not tallied
  there, **every number silently drops**. Rule 8 exists because this is the failure that will not
  show up as a test failure.

## What the epic review asked, restated as the bar

Follow one set line from the moment it is typed to the moment it is read back and check the count
survives every hop. Then answer three questions: does the code do what this brief demands; do the
tests actually prove it or merely pass; is it simple and readable. The suites are the project's own —
Vitest, Playwright, the type check — and they are evidence, not suspects.

## Landmines

Found by reading `main` and by the last run's workers. Marked **[v]** where I re-checked it myself
just now, **[r]** where it comes from a worker's report and stands unverified. Plan around these;
do not rediscover them.

- **[v] The `sets` column is double-encoded.** `src/db/schema.ts:42` is `text('sets', { mode: 'json' })`
  *and* `workout-repo-impl.ts:53` / `:111` call `JSON.stringify` themselves. The stored bytes are
  JSON-of-JSON, outer quotes included. A raw-bytes assertion written as `raw === JSON.stringify(sets)`
  is false even when the projection is perfect — unwrap exactly one layer before comparing.
  `CLAUDE.md` calls this "handles both array and string formats", which hides it.
- **[v] The in-code comment at `workout-repo-impl.ts:12-13` ("Drizzle JSON mode auto-parses… so
  `row.sets` may already be an array") is false.** `row.sets` arrives as a string; the `Array.isArray`
  branch never fires. The same false comment is duplicated inside `findHistoryByDate` at `:248-250`.
  Trust the code, not the comment.
- **[v] Every read returns `createdAt: "undefined"` and `updatedAt: "undefined"`.** `:25-26` read
  `row.created_at` / `row.updated_at`, but all the reads use unprojected `.select()`, which returns the
  schema-property keys (`createdAt`). `String(undefined)` gives the literal string. Nothing has ever
  caught it because no assertion anywhere requires `WorkoutLog.createdAt` to be a real ISO string.
- **And the obvious fix is a trap.** Correcting the key to `row.createdAt` makes **raw-SQL-written
  rows** blow up: `0001_init.sql:46` declares `created_at integer DEFAULT '"2026-05-06T15:39:38.584Z"'`
  — a JSON-quoted string on an INTEGER column, which SQLite stores as TEXT — so drizzle's
  `mode: 'timestamp'` yields `Invalid Date`, which is still `instanceof Date`, and `.toISOString()`
  throws `RangeError`, which the server action swallows into `{success:false}` and the page renders as
  an empty state. The poison rows come from `scripts/seed-bruno-data.js:111`, which inserts no
  timestamps. This is the whole unit-vs-e2e divergence: the repo spec builds its own `:memory:` tables
  with `created_at INTEGER NOT NULL DEFAULT 0`, so `new Date(0)` is a valid 1970 date and the unit
  suite stays green while e2e goes red. **Any ticket touching timestamps must first make the repo spec
  build its tables from the real migration DDL.**
- **[v] The `{ value: … }` unwrap is dead in tests and load-bearing in production — do not delete it.**
  It never fires on the unprojected workout reads, but commit `7381757` added `unwrapJson` to
  `chart-repo-impl.ts:13-18` to fix a real production crash, and the chart query *is* a projected
  `.select({...})`. The discriminator is projection, not the column.
- **[v] Two clocks on one page.** `today/page.tsx:319` computes the save date as
  `new Date().toISOString().split('T')[0]` (**UTC**) while `:219` and `:338` compute the routine day as
  `jsDayToAppIndex(new Date().getDay())` (**local**). The page never imports `getTodayISO`. Near a UTC
  boundary it shows Monday's exercises and logs them to Sunday's date. e2e specs must import both
  helpers from `@/shared/utils/date` and they must agree on which clock.
- **[v] `defaultSet()` returns `{ reps: 1, weight: 0 }` (`:28`) but the blank filter is
  `weight !== 0 || reps !== 0` (`:305`).** An untouched ADD A SET row is therefore never blank: two
  untouched rows fold together on the same match key, and an untouched row persists as a real
  `0 LB × 1 REPS` line. Pre-existing, not caused by this epic — but the merge rule makes it visible.
- **[v] `value={set.weight || ''}` (`:138`) and `value={set.reps || ''}` (`:150`)** — a typed 0 renders
  blank. Never assert a box "holds 0".
- **[v] The SET label is positional, not identity-bearing:** `String(index + 1).padStart(2, '0')` at
  `:129` and `:93`. Any collapse or reorder silently renumbers every line, so it cannot double as a
  selector.
- **[v] `logWorkout` writes the caller's array verbatim** — no normalization, no dedupe, no count.
  `updateWorkout` likewise. And `updateWorkoutAction` has **zero production callers**; `logWorkoutAction`
  is the only workout write reachable from the UI.
- **[v] There is no `src/features/workout/get-today-workouts.ts` on `main`.** The second count-stripping
  wire projection is inline at `workout-server-actions.ts:98`. Together with `get-today-exercises.ts:35`
  that is **two** independent places a count gets thrown away on the way to the page. Both must widen
  together.
- **[v] `findHistoryByDate` carries its own duplicated row mapper and its own `R.groupBy`**
  (`workout-repo-impl.ts:235-273`). That duplication is the standing violation of rule 5 and the first
  thing an epic review should catch. `get-workout-history.ts` is a pure pass-through, so a history fix
  belongs in the repo, not the use case.
- **[v] Count-aware volume has four independent owners, all `reps * weight`:** `workout-entity.ts:15-17`,
  `workout-repo-impl.ts:269`, `chart-repo-impl.ts:33`, `chart-repo-impl.ts:122-124`.
  `getIntensitySplit` inherits from the last two. All four change together or the chart and the logs
  disagree.
- **[v] Count-blind sites in `HistoryPageClient.tsx`:** `:102`, `:103-106`, `:125`, `:126`, `:284`, and
  the detail table at `:259`/`:266` (no count column). `:63-65 calcIntensity` uses
  `Math.max(...sets.map(s => s.weight))` — correctly count-blind, leave it alone.
- **[v] "Lint clean" here means `tsc --noEmit` and nothing else.** No `lint` script, no ESLint or
  Prettier config exists.
- **[v] No CI at all** — no `.github/workflows`, no `.gitlab-ci.yml`. A suite that silently runs nothing
  is invisible to every automated check.
- **[v] `npm test` runs ZERO tests inside a `.claude/worktrees/<branch>` checkout** — every file fails
  collection loading `@testing-library/jest-dom/vitest`. Root cause **[r]**: vitest 2.1.9 resolves
  `setupFiles` through mlly's `createRequire`, which treats the root directory as a file and walks to
  the **parent** checkout, outside Vite's `server.fs.allow`. `npm ci`, clearing `node_modules/.vite`, and
  `VITE_ROOT_DIR` change nothing. Working fixes: add `server.fs.allow = [worktree, mainCheckout]`, or make
  `setupFiles` an absolute path inside the worktree (`vitest.config.ts:12` currently uses the bare
  specifier). Separately, `vitest.config.ts:5` sets `DATABASE_PATH` from `process.cwd()`, so a worktree
  silently gets its own DB. **A loop worker's `npm test` is currently a no-op that exits 0.**
- **[v] Three port-3111 hazards let one worker test another worker's build:** `tests/e2e/helpers.ts:8`
  hardcodes `http://localhost:3111` inside `loginAsBruno`; `playwright.config.ts` hardcodes `baseURL` and
  never reads `E2E_BASE_URL`, so the two halves of one run can drive different servers;
  `scripts/run-playwright-tests.sh:27-31` calls **any 200** "Server ready." and accepted a sibling
  worktree's server, producing 9 failures against somebody else's build.
- **[r] Browser input traps, from a worker's own Playwright runs:** `fill('abc')` and `fill('1_0')` are
  refused outright on `input[type=number]`; `fill('1e999')`, `'-1e999'`, `'1e400'` are blanked by
  Chromium to `''` → `undefined` → stored as 1 **with no error** (this is what made an always-green test
  a lie); `fill('0x10')` stores **10**, because Blink rewrites hex to `"010"`. `'-0.5'` is the
  discriminating junk value: legal HTML float, passes `min="1" step="1"` (advisory only), and
  `Math.max(1, Math.floor(-0.5))` yields a tidy silent 1.
- **[r] A 5000 ms save timer collides with Playwright's default 5000 ms assertion timeout** and turned
  tests red for no product reason. `playwright.config.ts` has no `expect.timeout` override. Raise it
  above the save wait plus a round trip.
- **[r] A Next server action POSTs to whatever URL the router is currently on**, so a save flushed during
  unmount posts to `/plan`, not `/today` — never filter captured requests by URL. Classify saves by the
  decoded argument tuple.
- **[r] The in-flight SAVING window is naturally ~54 ms** and cannot be raced; widen it with CDP network
  throttling rather than mocking the action.
- **[r] Validation order is observable.** `log-workout.ts` checks `sets.length === 0` **before**
  `validateSet`, so a guard added after the fold means `-1` / `NaN` / `'heavy'` throw the *old* message
  and only a fractional count reaches a new one. A micro test asserting the new message for `-1` is red
  for the wrong reason. And validating the **raw** lines before the fold means two `2.5` lines whose sum
  would be a legal 5 are still refused — a test that folds first passes wrongly.

## Unsettled — a human must call these before the tower is rebuilt

The last run argued each of these and never resolved it. Do not let a plan agent pick silently; a
worker will implement whichever one its brief happened to mention.

1. **Fractional count: floor it or refuse it?** Both behaviours were specified on the same branch.
   Feature gate 2 explicitly declined to decide.
2. **Does the count belong in volume at all?** Whoever decides must also invert the `volume: 675`
   expectation in `tests/unit/features/workout/workout-repo-impl.spec.ts` **and** four e2e expectations in
   `tests/e2e/history-page.spec.ts` (`:167`, `:185-187`, `:259-261`, `:262-263`). The e2e half was never
   listed in any ticket.
3. **Does the read mapper inject `count: 1`?** The last implementation did, which contradicts the War Logs
   brief's "defaulting belongs to the domain rules, do not inject". Either strip it across all eight read
   paths or branch a history-specific mapper and lose the single-mapper property.
4. **Is `defaultSet()`'s `reps: 1` the lie, or is the `weight 0 && reps 0` blank rule?** Moving `reps` to 0
   makes an untouched row fuse the instant a weight is typed, which broke a browser test that types
   weight → count → reps, because the count input it targeted no longer existed.
5. **`updateWorkoutAction`: wire it or delete it?** Its owner check compares the stored owner against a
   **client-supplied** `userId` — self-attesting. Note that deleting `update-workout.ts` breaks collection
   of the *whole* `workout-server-actions.spec.ts`, which `vi.mock()`s it at module scope.
6. **Can the `{ value }` arrival shape reach the workout query?** Dead in tests, real in production for the
   projected chart query. Unresolved; treat as live for any projected select.
7. **`collapseDuplicateSets`'s return type vs an optional `count`** — which file moves, or every consumer
   needs a boundary cast.
8. **Does the blank-line browser fixture stop typing a weight first, or does the page's blank-row rule
   change?** Same fork as 4, seen from the test side.

## What the last tower got wrong — read this before planning

- **Missing `blocks` edges dispatched workers onto branches that could not satisfy the brief.** The two
  cross-feature consumers were created with `dependency_count 0` while their briefs required the collapse
  rule and count-aware volume, both owned elsewhere. Both workers stopped correctly. Keep the reasoning:
  importing `calculateVolume` as it stands passes a "no `reps * weight` in this file" grep while returning
  **675 instead of 2025** — a silent wrong number. A consumer ticket that does not block on its owner's
  ticket is a trap.
- **A gate was closed without its code landing** — closed citing a PR that was still open and never
  merged. The close and the merge are two separate acts; prove the merge.
- **Stale facts in briefs each cost a worker a round trip.** Briefs cited line numbers that had moved,
  file names that did not exist on `main`, and test counts that had changed. Every file:line a plan agent
  writes into a ticket must be re-read from `main` at the moment of writing, not carried over.
- **Briefs assumed a harness that does not work here.** Assertions pinned against a `vi.fn()` mock
  repository prove nothing about the real decoder. Conversely `get-today-exercises.ts` has only
  `import type` dependencies, so a plain object literal is a sufficient fake — no `vi.mock` of the DB
  config needed.
- **Coverage the epic knowingly left owed:** nothing puts a corrupt stored byte in the DB and reads it back
  **through the action**; the read-side count decoder has no direct unit spec; the repo spec never feeds
  `-5` or `'abc'` to `findByDate`; nothing asserts `WorkoutLog.createdAt` is a real ISO string; the
  "count-1 lines **and** volume consistent with those lines" conjunction is unasserted.
- **Two stale-reference traps in any surviving old comments or notes:** ids were renumbered from a
  `kachalka-1vz.*` prefix to `kachalka-task-a61f6d-*`, and the repo moved from
  `~/CastleLondelo/projects/kachalka` to `~/CastleLondelo/spider-factory/webs/kachalka` mid-epic, so old
  paths are wrong.

## Unrelated loose end, do not fold into this epic

`kachalka-phk` is a flat-id bead belonging to no tower. It is deferred on purpose. Leave it alone.
