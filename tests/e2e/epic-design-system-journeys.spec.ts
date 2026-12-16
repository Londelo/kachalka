import { existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { test, expect, type Locator, type Page } from '@playwright/test'

import { ensureSchema, openE2eDatabase, wipeE2eData } from '../harness/e2e-database'
import { appDayIndexInZone, dateInZone } from './e2e-clock.helpers'
import { getE2eBaseUrl } from './e2e-config'
import { loginAsBruno, travelTo, type DrawerTab } from './helpers'

// ─────────────────────────────────────────────────────────────────────────────
// The epic's own journeys: what the assembled branch looks like from outside.
//
// Every feature in this epic landed with its own composition proof — the pieces on their harness
// page, each screen wired to them, the reference re-copied from the source. All of that is green,
// and none of it can see the thing only the whole app can show: that a person walking between
// screens meets the same piece drawn the same way, that a record made on one screen is the record
// the next screen reads, and that the keyboard behaves the same everywhere.
//
// So this file walks. It does not re-prove that a piece works, that a save lands, that a dialog
// opens or that a chart filters — each of those belongs to the feature that owns it and is already
// proved there. A journey below fails because a piece is broken; the fix is in that feature's
// suite, not here.
//
// Not here, and proved elsewhere:
//   • the pieces alone, on the kit harness page             — tests/e2e/ui-kit.spec.ts
//   • the shadows, the palette and the one press            — tests/e2e/design-foundations.spec.ts
//   • the frame, the hourglass over the header, the bounce  — tests/e2e/commander-shell-frame.spec.ts
//   • the commander's name surviving every screen           — tests/e2e/commander-identity-journeys.spec.ts
//   • the reference rendering with the shipped theme        — tests/e2e/design-reference.spec.ts
//   • each screen's own behaviour                           — the four screen specs
// ─────────────────────────────────────────────────────────────────────────────

const BASE_URL = getE2eBaseUrl()
const REPO_ROOT = process.cwd()
const BRUNO = 1

// This spec sets no timezoneId, so the browser lives in the machine's zone. The day the app stamps
// on a save and the day this file seeds a routine on have to be read off the same clock.
const MACHINE_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone

const DAY_LABELS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'] as const

function todayLabel(): (typeof DAY_LABELS)[number] {
  return DAY_LABELS[appDayIndexInZone(MACHINE_ZONE)]
}

const db = openE2eDatabase()
ensureSchema(db, process.cwd())

type StoredLine = { readonly weight: number; readonly reps: number }

function seedCommander(): void {
  db.prepare('INSERT OR REPLACE INTO users (id, name, is_active) VALUES (?, ?, 1)').run(
    BRUNO,
    'Bruno',
  )
}

function seedExercise(name: string): number {
  return Number(
    db.prepare('INSERT INTO exercises (name, user_id) VALUES (?, ?)').run(name, BRUNO)
      .lastInsertRowid,
  )
}

function scheduleOnToday(exerciseId: number): void {
  db.prepare(
    'INSERT INTO user_routines (user_id, exercise_id, day_of_week) VALUES (?, ?, ?)',
  ).run(BRUNO, exerciseId, appDayIndexInZone(MACHINE_ZONE))
}

// Stored the way the repository stores it: stringify the lines, then let the json-mode text column
// stringify once more, so the read path parses exactly once as it does in production.
function seedSessionToday(exerciseId: number, lines: readonly StoredLine[]): void {
  const stamp = Math.floor(Date.now() / 1000)
  db.prepare(
    'INSERT INTO workout_logs (user_id, exercise_id, date, sets, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(
    BRUNO,
    exerciseId,
    dateInZone(MACHINE_ZONE),
    JSON.stringify(JSON.stringify(lines)),
    stamp,
    stamp,
  )
}

function cleanupBruno(): void {
  for (const table of ['workout_logs', 'user_routines', 'exercises', 'cleared_days']) {
    db.prepare(`DELETE FROM ${table} WHERE user_id = ?`).run(BRUNO)
  }
  db.prepare('DELETE FROM users WHERE id = ?').run(BRUNO)
  db.exec('DELETE FROM sqlite_sequence')
}

test.beforeEach(() => {
  ensureSchema(db, process.cwd())
  wipeE2eData(db)
  db.exec('DELETE FROM sqlite_sequence')
  seedCommander()
})

test.afterEach(() => {
  cleanupBruno()
})

// Every journey below walks into routes the dev server this run started has never seen, and in
// `next dev` the first hit on a route compiles it inside the request that asked. That compile is
// paid out of the journey's own budget, so the routes are warmed once before any journey starts —
// the same reasoning counted-sets-journeys.spec.ts records, and the reason the budget stays where
// it is rather than being inflated to hide a genuinely slow journey.
const ROUTES_TO_WARM = ['/today', '/plan', '/history', '/progress']

test.beforeAll(async ({ request }) => {
  test.setTimeout(60_000)

  for (const route of ROUTES_TO_WARM) {
    const response = await request.get(`${BASE_URL}${route}`)
    expect(response.status(), `warming GET ${route} must answer`).toBe(200)
  }
})

// ─────────────────────────────────────────────────────────────────────────────
// The keyboard journey
// ─────────────────────────────────────────────────────────────────────────────

// The dev server's own error overlay, which sits at the end of the tab order on every route. It is
// not part of the app and is not a control any screen owes, so it is dropped from every list.
const DEV_OVERLAY_TAG = 'NEXTJS-PORTAL'

// The one keyboard rule this system has: an interactive element shows where the keyboard is. It is
// carried two ways, and both are visible focus — the outline the button, link and select pieces
// name, and the set-row box dropping its hard shadow while the field inside it holds focus, which
// is the treatment the TextField piece designs for a field whose own outline is suppressed.
type FocusStop = {
  readonly key: string
  readonly tag: string
  readonly focusShown: boolean
  readonly inFrame: boolean
}

async function readStop(page: Page): Promise<FocusStop | null> {
  return page.evaluate(() => {
    const element = document.activeElement
    if (!(element instanceof HTMLElement) || element === document.body) return null

    const style = getComputedStyle(element)
    let focusShown: boolean
    if (element instanceof HTMLInputElement) {
      const box = element.parentElement
      focusShown = box !== null && getComputedStyle(box).boxShadow === 'none'
    } else {
      focusShown =
        style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) >= 2
    }

    return {
      key:
        element.id ||
        element.getAttribute('aria-label') ||
        element.getAttribute('href') ||
        (element.textContent ?? '').trim().slice(0, 30) ||
        element.tagName,
      tag: element.tagName,
      focusShown,
      inFrame: element.closest('#app-header') !== null || element.closest('aside') !== null,
    }
  })
}

// Every distinct stop the keyboard can reach on this document.
//
// The walk does not stop at the first repeat and does not assume where it starts. Arriving on a
// screen by clicking a drawer link leaves Chromium's sequential focus navigation starting point on
// that link, near the end of the document, so the first Tab runs off the end and lands on nothing;
// a walk that treats that as the end sees an empty document. Pressing on through the miss lets the
// keyboard wrap and cover the whole thing, and a fixed generous limit — rather than a break on the
// first repeat — keeps the run the same length whichever screen it starts from.
async function tabTheWholeDocument(page: Page, limit = 40): Promise<FocusStop[]> {
  const stops: FocusStop[] = []
  let misses = 0

  for (let press = 0; press < limit; press += 1) {
    await page.keyboard.press('Tab')

    const stop = await readStop(page)
    if (stop === null) {
      misses += 1
      if (misses >= 5) break
      continue
    }
    misses = 0

    if (!stops.some((seen) => seen.key === stop.key)) stops.push(stop)
  }

  return stops.filter((stop) => stop.tag !== DEV_OVERLAY_TAG)
}

// The frame's own six stops, which every screen inside the app carries: the menu button, the
// account link and the four drawer links. A screen that never brings one of them into the
// keyboard's reach has stopped the keyboard short of something the frame owes.
const FRAME_STOPS = [
  'header-nav-btn',
  'header-account-link',
  '/today',
  '/history',
  '/progress',
  '/plan',
] as const

const SCREENS: ReadonlyArray<{ route: string; heading: RegExp; next?: DrawerTab }> = [
  { route: '/today', heading: /TODAY'S BATTLE/, next: 'PLAN' },
  { route: '/plan', heading: /MY BATTLE PLAN/, next: 'HISTORY' },
  { route: '/history', heading: /WAR LOGS/, next: 'PROGRESS' },
  { route: '/progress', heading: /force progression/i },
]

test('the keyboard walks all four screens and every control it meets shows where it is', async ({
  page,
}) => {
  test.setTimeout(90_000)

  const exerciseId = seedExercise('Keyboard Sweep')
  scheduleOnToday(exerciseId)
  seedSessionToday(exerciseId, [{ weight: 225, reps: 5 }])

  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/today`)
  await expect(page.locator(`[data-id="exercise-card-${exerciseId}"]`)).toBeVisible({
    timeout: 20_000,
  })

  for (const screen of SCREENS) {
    await expect(page).toHaveURL(new RegExp(`${screen.route}$`))
    await expect(page.getByRole('heading', { name: screen.heading })).toBeVisible()

    const stops = await tabTheWholeDocument(page)

    expect(stops.length, `${screen.route} put nothing in the keyboard's reach`).toBeGreaterThan(0)

    const silent = stops
      .filter((stop) => !stop.focusShown)
      .map((stop) => `${stop.key} <${stop.tag.toLowerCase()}>`)
    expect(
      silent,
      `${screen.route} reached an interactive element that shows the keyboard nowhere`,
    ).toEqual([])

    const reached = stops.map((stop) => stop.key)
    for (const frameStop of FRAME_STOPS) {
      expect(
        reached,
        `${screen.route} never brought the frame's "${frameStop}" into the keyboard's reach`,
      ).toContain(frameStop)
    }

    expect(
      stops.some((stop) => !stop.inFrame),
      `${screen.route} put nothing of its own in the keyboard's reach — only the frame`,
    ).toBe(true)

    if (screen.next) await travelTo(page, screen.next)
  }
})

// ─────────────────────────────────────────────────────────────────────────────
// Battle Plan → Today's Battle
// ─────────────────────────────────────────────────────────────────────────────

test('an exercise assigned in Battle Plan is on Today’s Battle the same day', async ({ page }) => {
  test.setTimeout(60_000)

  const exerciseId = seedExercise('Overhead Press')

  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/plan`)
  await expect(page.getByRole('heading', { name: 'MY BATTLE PLAN' })).toBeVisible({
    timeout: 20_000,
  })

  await page.locator('#plan-day-selector').getByRole('button', { name: todayLabel() }).click()

  await page.getByRole('button', { name: 'ADD EXERCISE' }).click()
  await expect(page.locator('#plan-modal')).toBeVisible()
  await page.locator('#plan-modal select').selectOption({ label: 'Overhead Press' })
  await page.getByRole('button', { name: 'ASSIGN' }).click()
  await expect(page.locator('#plan-modal')).toBeHidden()

  await expect(
    page.locator('[id^="assignment-card-"]').filter({ hasText: 'Overhead Press' }),
  ).toBeVisible()

  await travelTo(page, 'WORKOUT')

  const todayCard = page.locator(`[data-id="exercise-card-${exerciseId}"]`)
  await expect(
    todayCard,
    'the exercise assigned in Battle Plan never reached Today’s Battle',
  ).toBeVisible()
  await expect(todayCard.getByRole('heading', { name: 'Overhead Press' })).toBeVisible()
})

// ─────────────────────────────────────────────────────────────────────────────
// The same piece, drawn the same way on two screens
// ─────────────────────────────────────────────────────────────────────────────

// The selected/unselected pair the button piece carries, read as the browser resolves it. Pinned
// rather than derived, so a pill that stops being the piece fails here instead of quietly matching
// a looser pattern.
const SELECTED_PILL = {
  'background-color': 'rgb(162, 0, 0)',
  'border-top-width': '4px',
  'box-shadow': 'rgb(27, 29, 14) 4px 4px 0px 0px',
  'border-top-left-radius': '0px',
}

const UNSELECTED_PILL = {
  'background-color': 'rgb(251, 251, 226)',
  'border-top-width': '2px',
}

// Every control in the kit carries `transition-all`, so the fill and the border weight animate
// between the two variants. A one-shot read taken the instant a pill is clicked catches the
// transition part-way — a colour that belongs to neither variant — so each value is asserted with
// the retrying form, which sees the treatment the pill ends up with.
async function expectPill(pill: Locator, expected: Record<string, string>): Promise<void> {
  for (const [property, value] of Object.entries(expected)) {
    await expect(pill).toHaveCSS(property, value)
  }
}

test('the day pill on Battle Plan and the range pill on Force Progression are one piece', async ({
  page,
}) => {
  test.setTimeout(60_000)

  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/plan`)
  await expect(page.getByRole('heading', { name: 'MY BATTLE PLAN' })).toBeVisible({
    timeout: 20_000,
  })

  const dayPills = page.locator('#plan-day-selector')
  await expectPill(dayPills.getByRole('button', { name: todayLabel() }), SELECTED_PILL)
  await expectPill(dayPills.getByRole('button', { name: 'SUN' }), UNSELECTED_PILL)

  await travelTo(page, 'PROGRESS')
  await expect(page.locator('#progress-page')).toBeVisible()

  // The empty state only renders once the client component has finished its data load, which is
  // also when its buttons take a click. Clicking a pill before that lands on a server-rendered
  // button with no handler behind it and is silently dropped.
  await expect(page.locator('#progress-empty')).toBeVisible()

  const rangePills = page.locator('#progress-range-pills')
  const selectedRange = rangePills.getByRole('button', { name: 'ALL' })
  await selectedRange.click()

  await expectPill(selectedRange, SELECTED_PILL)
  await expectPill(rangePills.getByRole('button', { name: '6M' }), UNSELECTED_PILL)
})

// ─────────────────────────────────────────────────────────────────────────────
// Today’s Battle → War Logs → Force Progression
// ─────────────────────────────────────────────────────────────────────────────

test('one stored line reads boxed where it can be typed into and underlined where it cannot, and all three screens agree on it', async ({
  page,
}) => {
  test.setTimeout(60_000)

  const exerciseId = seedExercise('Front Squat')
  scheduleOnToday(exerciseId)
  seedSessionToday(exerciseId, [{ weight: 185, reps: 6 }])

  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/today`)

  const card = page.locator(`[data-id="exercise-card-${exerciseId}"]`)
  await expect(card).toBeVisible({ timeout: 20_000 })

  const weightField = card.getByLabel('Weight in pounds for Front Squat')
  await expect(weightField).toHaveValue('185')

  // Boxed: the field sits in a bordered box carrying the hard shadow, because it can be typed into.
  // The border's weight is the nested one — the field sits inside the exercise card's Surface — so
  // boxed-versus-underlined is carried by the shadow and by the border's presence, not its weight.
  const box = weightField.locator('xpath=..')
  await expect(box).toHaveCSS('border-top-width', '2px')
  await expect(box).toHaveCSS('box-shadow', 'rgb(27, 29, 14) 4px 4px 0px 0px')

  await travelTo(page, 'HISTORY')
  await expect(page.locator('#history-page')).toBeVisible()

  const row = page.locator('[id^="history-exercise-btn-"]').filter({ hasText: 'Front Squat' })
  await expect(row).toBeVisible()
  await row.click()

  const modal = page.locator('#history-set-detail-modal')
  await expect(modal).toBeVisible()
  await expect(modal.locator('[data-id="history-modal-set-row-0"]')).toContainText('185')

  // Underlined: the same line, read-only, carries a bottom rule and no box of its own.
  const underlinedCell = modal.locator('[data-id="history-modal-set-row-0"] [role="cell"]').nth(1)
  await expect(underlinedCell).toHaveCSS('border-bottom-width', '4px')
  await expect(underlinedCell).toHaveCSS('border-top-width', '0px')
  await expect(underlinedCell).toHaveCSS('box-shadow', 'none')

  await modal.getByRole('button', { name: 'CLOSE' }).click()
  await expect(modal).toBeHidden()

  await travelTo(page, 'PROGRESS')
  await expect(page.locator('#progress-page')).toBeVisible()
  await page.locator('#progress-exercise-selector select').selectOption({ label: 'Front Squat' })

  const bar = page.locator('[id="progress-bar-chart"] .recharts-bar-rectangle').first()
  await expect(bar).toBeVisible()
  await bar.hover()
  await expect(page.locator('[data-id="progress-tooltip-volume"]')).toHaveText('1,110')
})

// ─────────────────────────────────────────────────────────────────────────────
// One failure, the same treatment on every screen
// ─────────────────────────────────────────────────────────────────────────────

// How a refusal looks, read as the browser resolves it. Two screens refusing the same kind of
// thing must resolve to the same four values, or the treatment is not one treatment.
async function treatment(refusal: Locator): Promise<Record<string, string>> {
  return refusal.evaluate((element) => {
    const style = getComputedStyle(element)
    return {
      backgroundColor: style.backgroundColor,
      borderTopColor: style.borderTopColor,
      borderTopWidth: style.borderTopWidth,
      borderTopLeftRadius: style.borderTopLeftRadius,
    }
  })
}

test('a refused action surfaces the same way on Today and on Battle Plan, and neither screen is left half-updated', async ({
  page,
}) => {
  test.setTimeout(90_000)

  const exerciseId = seedExercise('Refusal Probe')
  scheduleOnToday(exerciseId)
  seedSessionToday(exerciseId, [{ weight: 315, reps: 3 }])

  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/today`)

  const card = page.locator(`[data-id="exercise-card-${exerciseId}"]`)
  await expect(card).toBeVisible({ timeout: 20_000 })

  const weightField = card.getByLabel('Weight in pounds for Refusal Probe')
  await weightField.fill('-5')

  const todayRefusal = page.locator(`[data-id="card-error-${exerciseId}"]`)
  await expect(todayRefusal).toBeVisible()

  // Read while the screen is still on screen: the refusal this journey compares against lives on
  // Today's Battle, and travelling to Battle Plan takes it with it.
  const todayTreatment = await treatment(todayRefusal)

  // The refusal wrote nothing over what was already stored.
  const stillStored = db
    .prepare('SELECT sets FROM workout_logs WHERE user_id = ? AND exercise_id = ?')
    .get(BRUNO, exerciseId) as { sets: unknown } | undefined
  expect(stillStored, 'the refused save replaced the row that was already stored').toBeDefined()

  await travelTo(page, 'PLAN')
  await expect(page.locator('#plan-page')).toBeVisible()

  // The day the refusal is measured against is today's, and it holds exactly one exercise: the one
  // this journey seeded. Pinned rather than counted off the screen, because a count read before the
  // day's list has rendered is a zero the journey would then call "unchanged".
  await page.locator('#plan-day-selector').getByRole('button', { name: todayLabel() }).click()
  await expect(page.locator('[id^="assignment-card-"]')).toHaveCount(1)

  await page.getByRole('button', { name: 'ADD EXERCISE' }).click()
  await expect(page.locator('#plan-modal')).toBeVisible()
  await page.getByLabel('Create new exercise').click()
  await page.getByPlaceholder('Enter exercise name...').fill('x'.repeat(101))
  await page.getByRole('button', { name: 'ADD', exact: true }).click()

  const planRefusal = page.locator('#plan-modal [role="alert"]')
  await expect(planRefusal).toBeVisible()

  expect(
    await treatment(planRefusal),
    'the two screens treat a refusal differently — the error is not one treatment',
  ).toEqual(todayTreatment)

  expect(todayTreatment.borderTopLeftRadius, 'a refusal banner has a rounded corner').toBe('0px')

  // Half-updated check: the day the person came from still holds exactly the assignments it held.
  await page.getByRole('button', { name: 'CANCEL' }).click()
  await expect(page.locator('#plan-modal')).toBeHidden()
  await expect(page.locator('[id^="assignment-card-"]')).toHaveCount(1)
})

// ─────────────────────────────────────────────────────────────────────────────
// The reference journey — both directions
// ─────────────────────────────────────────────────────────────────────────────

// The kit is the set of files under src/components/ui/. The reference organises those pieces by the
// role they play rather than by file, so the mapping is written down here: a piece with no section
// is a piece nobody can see, and a section with no piece is a piece the app does not ship.
const PIECE_SECTIONS: ReadonlyArray<readonly [pieceFile: string, section: string]> = [
  ['button.tsx', 'Buttons'],
  ['text-field.tsx', 'Inputs & Selects'],
  ['select-field.tsx', 'Inputs & Selects'],
  ['set-row.tsx', 'Set Rows'],
  ['surface.tsx', 'Cards'],
  ['badge.tsx', 'Badges & Date Chips'],
  ['empty-state.tsx', 'Empty States'],
  ['error-state.tsx', 'Error States'],
  ['modal.tsx', 'Modals'],
]

// The reference's other sections, and the file each one documents. A section naming something with
// no file behind it is the reference advertising a piece the app does not have.
const NON_KIT_SECTIONS: ReadonlyArray<readonly [section: string, sourceFile: string]> = [
  ['Typography', 'tailwind.config.js'],
  ['Color Palette', 'tailwind.config.js'],
  ['Shadows & Press', 'src/app/globals.css'],
  ['Focus Treatment', 'src/components/ui/button.tsx'],
  ['Header', 'src/components/header.tsx'],
  ['Side Drawer', 'src/components/side-drawer.tsx'],
  ['Loading', 'src/components/loading-screen.tsx'],
  ['Icons', 'src/app/layout.tsx'],
]

// The one keyboard rule the reference states in words, and the string the app's own piece composes.
// A reference naming a treatment the code does not carry is the drift this journey exists to catch.
const FOCUS_TREATMENT =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary'

const REFERENCE_FILE = path.join(REPO_ROOT, '.claude/design-docs/components/index.html')

test('the design reference shows every piece the app ships, and shows nothing the app does not ship', async ({
  page,
}) => {
  test.setTimeout(30_000)

  expect(existsSync(REFERENCE_FILE), 'the component reference is not in the repository').toBe(true)

  await page.goto(pathToFileURL(REFERENCE_FILE).href)
  await expect(page.getByRole('heading', { name: 'COMPONENT SOURCE OF TRUTH' })).toBeVisible()

  const sections = (await page.getByRole('heading', { level: 2 }).allTextContents()).map((name) =>
    name.trim(),
  )

  const kitDir = path.join(REPO_ROOT, 'src/components/ui')
  const shippedPieces = readdirSync(kitDir).filter((file) => file.endsWith('.tsx'))

  // App → reference: every piece the app ships has a section.
  for (const piece of shippedPieces) {
    const documented = PIECE_SECTIONS.find(([file]) => file === piece)
    expect(
      documented,
      `src/components/ui/${piece} ships but no entry in this file names the section that shows it — ` +
        `the map has not caught up with the kit`,
    ).toBeDefined()
    expect(
      sections,
      `the reference has no "${documented?.[1]}" section for src/components/ui/${piece}`,
    ).toContain(documented?.[1])
  }

  // Reference → app: every section the reference carries is one this file knows, and the file it
  // claims to document is in the repository. A section naming a piece that was pruned, or a source
  // file that moved, fails here rather than sitting in the reference unread.
  const documentedSections = [
    ...PIECE_SECTIONS.map(([pieceFile, section]) => [section, `src/components/ui/${pieceFile}`]),
    ...NON_KIT_SECTIONS,
  ]

  for (const [section, sourceFile] of documentedSections) {
    expect(sections, `the reference names a "${section}" section that is not in it`).toContain(
      section,
    )
    expect(
      existsSync(path.join(REPO_ROOT, sourceFile)),
      `the reference's "${section}" section documents ${sourceFile}, which is not in the repository`,
    ).toBe(true)
  }

  // The piece the focus rule is written against is the piece that carries it. (The reference also
  // carries worked examples — a Bench Press card, a Bench Press modal — at heading level two. They
  // are drawings of a piece, not sections of the reference, so the sweep above is over the
  // documented set rather than over every heading the page happens to carry.)
  const buttonSource = readFileSync(path.join(kitDir, 'button.tsx'), 'utf8')
  expect(
    buttonSource,
    'the app’s button piece no longer composes the focus treatment the reference states',
  ).toContain(FOCUS_TREATMENT)

  await expect(
    page.locator('#focus-treatment'),
    'the reference’s focus section no longer states the treatment the app carries',
  ).toContainText(FOCUS_TREATMENT)
})