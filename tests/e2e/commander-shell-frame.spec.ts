import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { test, expect, type Page } from '@playwright/test'

import { jsDayToAppIndex } from '@/shared/utils/date'

import { ensureSchema, openE2eDatabase, wipeE2eData } from '../harness/e2e-database'
import { loginAsUserId, travelTo } from './helpers'

// ─────────────────────────────────────────────────────────────────────────────
// The composition proof for the commander-select screen and the app frame.
//
// feature/ui-pieces proved the button, modal, text-field and error-state pieces alone, on a harness
// page. This file proves the frame and the screen a person lands on are wired to them: that the
// drawer is genuinely absent from SELECT COMMANDER rather than parked off screen, that the dialog
// opens and closes from the two routes it has, that the hourglass really paints over the header,
// and that every control in the frame and on the screen shows where the keyboard is.
//
// What is NOT here: the pieces on their own (feature/ui-pieces), the commander identity, the cookie
// and the bounce (unidentified-commander-bounce.spec.ts), the header's commander name
// (header-commander-name.spec.ts), and the four screens inside the frame — each has its own suite.
// ─────────────────────────────────────────────────────────────────────────────

const db = openE2eDatabase()
ensureSchema(db, process.cwd())

test.beforeEach(() => {
  ensureSchema(db, process.cwd())
  wipeE2eData(db)
  db.exec('DELETE FROM sqlite_sequence')
})

function seedCommander(name: string): number {
  const info = db
    .prepare(
      "INSERT INTO users (name, created_at, is_active) VALUES (?, CAST(strftime('%s','now') AS INTEGER), 1)",
    )
    .run(name)
  return Number(info.lastInsertRowid)
}

function seedExerciseScheduledToday(userId: number, name: string): number {
  const exerciseId = Number(
    db.prepare('INSERT INTO exercises (name, user_id) VALUES (?, ?)').run(name, userId).lastInsertRowid,
  )
  db.prepare('INSERT INTO user_routines (user_id, exercise_id, day_of_week) VALUES (?, ?, ?)').run(
    userId,
    exerciseId,
    jsDayToAppIndex(new Date().getDay()),
  )
  return exerciseId
}

// ─────────────────────────────────────────────────────────────────────────────
// Tab order, read off the browser
// ─────────────────────────────────────────────────────────────────────────────

// The focus treatment the button piece and the frame's two hand-carried links all name:
// `focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary`.
// Pinned as the strings Chromium resolves them to, so a control that loses the treatment fails here
// instead of quietly rendering flat.
const FOCUS_RING = {
  outlineWidth: '2px',
  outlineStyle: 'solid',
  outlineColor: 'rgb(162, 0, 0)',
}

type FocusStop = {
  readonly key: string
  readonly tag: string
  readonly selector: string
}

// The dev server's own error overlay, which sits at the end of the tab order on every route. It is
// not part of the app and is not a control this feature owns, so it is dropped from every list.
const DEV_OVERLAY_TAG = 'NEXTJS-PORTAL'

async function readFocusStop(page: Page): Promise<FocusStop | null> {
  return page.evaluate(() => {
    const element = document.activeElement as HTMLElement | null
    if (element === null || element === document.body) return null

    const href = element.getAttribute('href')
    return {
      key:
        element.id ||
        element.getAttribute('aria-label') ||
        href ||
        (element.textContent ?? '').trim().slice(0, 40) ||
        element.tagName,
      tag: element.tagName,
      selector:
        element.id !== '' ? `#${CSS.escape(element.id)}` : href !== null ? `a[href="${href}"]` : '',
    }
  })
}

// Every control in the frame carries `transition-all`, so the ring fades in: a single synchronous
// read of the computed outline catches it mid-fade, a few percent of the way from the inherited
// text colour to the palette primary. The retrying assertion is what sees the treatment the control
// ends up with.
async function expectFocusRing(page: Page, stop: FocusStop): Promise<void> {
  const control = page.locator(stop.selector)
  await expect(control, `"${stop.key}" was reached by the keyboard`).toBeFocused()
  await expect(control, `"${stop.key}" shows no focus ring width`).toHaveCSS(
    'outline-width',
    FOCUS_RING.outlineWidth,
  )
  await expect(control, `"${stop.key}" shows no focus ring style`).toHaveCSS(
    'outline-style',
    FOCUS_RING.outlineStyle,
  )
  await expect(control, `"${stop.key}" shows no focus ring colour`).toHaveCSS(
    'outline-color',
    FOCUS_RING.outlineColor,
  )
}

// Every stop the keyboard reaches from here, in order, until focus leaves the document. The key is
// the id, then the accessible name, then the href — the drawer's four tabs carry no id and their
// Material Symbols glyph would otherwise come through as part of their text.
//
// The caller must not have clicked anything first: Chromium keeps the sequential focus navigation
// starting point at whatever was last clicked or blurred, so a click anywhere puts the first Tab
// somewhere other than the top of the document.
async function tabStops(page: Page, limit = 15): Promise<FocusStop[]> {
  const stops: FocusStop[] = []
  for (let press = 0; press < limit; press += 1) {
    await page.keyboard.press('Tab')

    const stop = await readFocusStop(page)
    if (stop === null) break
    if (stops.some((seen) => seen.key === stop.key)) break
    stops.push(stop)

    if (stop.tag !== DEV_OVERLAY_TAG) await expectFocusRing(page, stop)
  }

  return stops.filter((stop) => stop.tag !== DEV_OVERLAY_TAG)
}

// ─────────────────────────────────────────────────────────────────────────────
// The drawer is not offered on SELECT COMMANDER
// ─────────────────────────────────────────────────────────────────────────────

test('SELECT COMMANDER holds no drawer and no menu button in the document at all', async ({ page }) => {
  seedCommander('Bruno')

  await page.goto('/')

  await expect(page.getByRole('heading', { name: 'SELECT COMMANDER' })).toBeVisible()
  await expect(page.locator('aside'), 'the drawer panel must not be in the document on /').toHaveCount(0)
  await expect(page.locator('#header-nav-btn')).toHaveCount(0)
  await expect(page.locator('#header-account-link')).toHaveCount(1)
})

test('tabbing SELECT COMMANDER reaches only the visible controls, and each shows focus', async ({
  page,
}) => {
  // The picker lists commanders by name, so Alpha is card one and Bruno card two.
  const alpha = seedCommander('Alpha')
  const bruno = seedCommander('Bruno')

  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'SELECT COMMANDER' })).toBeVisible()

  const stops = await tabStops(page)

  // The account link stays: header.tsx renders it unconditionally and
  // header-commander-name.spec.ts pins it to one on /. The SELECT COMMANDER heading is an <h2> —
  // not focusable, and not something this feature made focusable — so it is absent from this list
  // by construction, not by an assertion that it is reachable.
  expect(stops.map((stop) => stop.key)).toEqual([
    'header-account-link',
    `user-card-${alpha}`,
    `user-card-${bruno}`,
    'add-user-button',
  ])

  const navigation = stops.filter((stop) => ['/today', '/history', '/progress', '/plan'].includes(stop.key))
  expect(navigation, 'no invisible navigation link may be reachable on SELECT COMMANDER').toEqual([])
})

test('inside the app the menu button opens the drawer and its four links travel', async ({ page }) => {
  const bruno = seedCommander('Bruno')
  await loginAsUserId(page, bruno)

  await page.goto('/today')
  await expect(page.getByRole('heading', { name: "TODAY'S BATTLE" })).toBeVisible({ timeout: 10_000 })

  const drawer = page.locator('aside')
  await expect(drawer).toHaveCount(1)
  await expect(drawer, 'a closed drawer sits off screen, not at the origin').not.toHaveCSS(
    'transform',
    'matrix(1, 0, 0, 1, 0, 0)',
  )

  // travelTo() is the app's own navigation — it clicks #header-nav-btn, waits for the panel to
  // reach the origin, then presses a tab. All four travelling proves the menu button, the panel
  // and the four links are still wired to one another.
  await travelTo(page, 'HISTORY')
  await expect(page.getByRole('heading', { name: 'WAR LOGS' })).toBeVisible()

  await travelTo(page, 'PROGRESS')
  await expect(page.getByRole('heading', { name: 'FORCE PROGRESSION' })).toBeVisible()

  await travelTo(page, 'PLAN')
  await expect(page.getByRole('heading', { name: 'MY BATTLE PLAN' })).toBeVisible()

  await travelTo(page, 'WORKOUT')
  await expect(page.getByRole('heading', { name: "TODAY'S BATTLE" })).toBeVisible({ timeout: 10_000 })
})

// ─────────────────────────────────────────────────────────────────────────────
// The Add User dialog
// ─────────────────────────────────────────────────────────────────────────────

test('the Add User dialog opens from the Add User button and closes from cancel', async ({ page }) => {
  seedCommander('Bruno')
  await page.goto('/')

  await page.getByRole('button', { name: 'Add User' }).click()
  await expect(page.locator('#add-user-modal')).toBeVisible()

  await page.locator('#add-user-cancel').click()
  await expect(page.locator('#add-user-modal')).toBeHidden()
})

test('the Add User dialog closes from a click on the backdrop', async ({ page }) => {
  seedCommander('Bruno')
  await page.goto('/')

  await page.getByRole('button', { name: 'Add User' }).click()
  const overlay = page.locator('#add-user-modal-overlay')
  await expect(overlay).toBeVisible()

  // Far corner of the overlay, well outside the centred panel.
  await overlay.click({ position: { x: 24, y: 24 } })
  await expect(page.locator('#add-user-modal')).toBeHidden()
})

// ─────────────────────────────────────────────────────────────────────────────
// The hourglass covers the whole screen
// ─────────────────────────────────────────────────────────────────────────────

// Long enough to observe the overlay, short enough that the run does not feel it.
const HOLD_MS = 2_000

test('while something is loading the hourglass paints over the header', async ({ page }) => {
  const bruno = seedCommander('Bruno')
  seedExerciseScheduledToday(bruno, 'Bench Press')
  await loginAsUserId(page, bruno)

  // CLEAR TODAY is the one action on this branch that holds the loading state open across a real
  // round trip: it calls start('clear-today') before awaiting clearTodayAction and end() after.
  // Nothing inside the feature is stubbed — the action runs on the real server against the real
  // database; only the delivery of its response is held, so the state the hourglass reads is the
  // page's own and genuinely on.
  await page.route('**/today', async (route) => {
    if (route.request().method() !== 'POST') {
      await route.continue()
      return
    }

    const response = await route.fetch()
    await new Promise((resolve) => setTimeout(resolve, HOLD_MS))
    await route.fulfill({ response })
  })

  await page.goto('/today')
  await expect(page.locator('#clear-today-button')).toBeVisible({ timeout: 10_000 })

  await page.locator('#clear-today-button').click()
  await expect(page.getByText('LOADING...')).toBeVisible()

  // The header is not visible through the overlay: whatever the browser reports as the topmost
  // element at three points across the header's own width is never the header.
  const painted = await page.locator('#app-header').evaluate((header) => {
    const box = header.getBoundingClientRect()
    const at = (fraction: number): string | null => {
      const top = document.elementFromPoint(box.x + box.width * fraction, box.y + box.height / 2)
      if (top === null) return 'nothing'
      return header.contains(top) ? 'header' : top.tagName.toLowerCase()
    }
    return [at(0.1), at(0.5), at(0.9)]
  })

  expect(painted, 'the header shows through the loading overlay').not.toContain('header')

  await page.unroute('**/today')
  await expect(page.getByText('LOADING...')).toBeHidden()
})

// ─────────────────────────────────────────────────────────────────────────────
// Focus is visible on every interactive element in the frame
// ─────────────────────────────────────────────────────────────────────────────

test('every control in the frame shows focus when tabbed inside the app', async ({ page }) => {
  const bruno = seedCommander('Bruno')
  await loginAsUserId(page, bruno)

  // War Logs with an empty database: the empty state holds no control of its own, so the stops
  // below are exactly the frame's — the menu button, the account link and the four drawer links.
  await page.goto('/history')
  await expect(page.getByRole('heading', { name: 'WAR LOGS' })).toBeVisible({ timeout: 10_000 })
  await expect(page.locator('#history-empty')).toBeVisible()

  // The drawer is opened from the keyboard, on the first stop, so the enumeration still starts at
  // the top of the document — a mouse click would move Chromium's focus starting point to the menu
  // button and the first Tab would land on the account link instead.
  await page.keyboard.press('Tab')
  await expect(page.locator('#header-nav-btn')).toBeFocused()
  const menuButton = await readFocusStop(page)
  expect(menuButton?.key).toBe('header-nav-btn')
  await expectFocusRing(page, menuButton as FocusStop)

  await page.keyboard.press('Enter')
  await expect(page.locator('aside')).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)')

  const stops = [menuButton as FocusStop, ...(await tabStops(page))]

  expect(stops.map((stop) => stop.key)).toEqual([
    'header-nav-btn',
    'header-account-link',
    '/today',
    '/history',
    '/progress',
    '/plan',
  ])
})

test('every control inside the open dialog shows focus', async ({ page }) => {
  seedCommander('Bruno')
  await page.goto('/')

  await page.getByRole('button', { name: 'Add User' }).click()
  await expect(page.locator('#add-user-modal')).toBeVisible()

  // Focus lands on the name input when the dialog opens.
  const focusedLabel = await page.evaluate(
    () => (document.activeElement as HTMLElement | null)?.getAttribute('aria-label') ?? '',
  )
  expect(focusedLabel, 'opening the dialog must put the keyboard on the name input').toBe(
    'Commander name',
  )

  // The name input's visible treatment is the text-field piece's: its box drops the shadow while
  // the input inside it holds focus. The input itself is outline-none by the piece's design.
  await expect(page.locator('#add-user-name-input')).toHaveCSS('box-shadow', 'none')

  // A name is typed because the submit button is disabled while the name is blank, and a disabled
  // button is not in the tab order at all. Nothing is submitted.
  await page.locator('#add-user-name-input input').fill('Bruno')

  await page.keyboard.press('Tab')
  await expect(page.locator('#add-user-submit')).toBeFocused()
  await expect(page.locator('#add-user-submit')).toHaveCSS('outline-width', FOCUS_RING.outlineWidth)
  await expect(page.locator('#add-user-submit')).toHaveCSS('outline-style', FOCUS_RING.outlineStyle)
  await expect(page.locator('#add-user-submit')).toHaveCSS('outline-color', FOCUS_RING.outlineColor)

  await page.keyboard.press('Tab')
  await expect(page.locator('#add-user-cancel')).toBeFocused()
  await expect(page.locator('#add-user-cancel')).toHaveCSS('outline-width', FOCUS_RING.outlineWidth)
  await expect(page.locator('#add-user-cancel')).toHaveCSS('outline-style', FOCUS_RING.outlineStyle)
  await expect(page.locator('#add-user-cancel')).toHaveCSS('outline-color', FOCUS_RING.outlineColor)
})

// ─────────────────────────────────────────────────────────────────────────────
// The two greps — the feature's acceptance criteria, read off the source
// ─────────────────────────────────────────────────────────────────────────────

const FEATURE_FILES = [
  'src/app/page.tsx',
  'src/components/user-selection.client.tsx',
  'src/components/header.tsx',
  'src/components/side-drawer.tsx',
  'src/components/loading-screen.tsx',
  'src/components/app-shell.client.tsx',
  'src/components/add-user-modal.tsx',
] as const

// The utility prefixes a Tailwind color can arrive through. Grepping the prefixes rather than a
// list of offender names is the point: it catches whatever color turns up under any of them.
const COLOR_UTILITY_PREFIXES = [
  'bg',
  'text',
  'border',
  'outline',
  'ring',
  'fill',
  'stroke',
  'divide',
  'placeholder',
  'accent',
  'caret',
] as const

// Tailwind's own functional keywords — not colors this system could have meant to use.
const FUNCTIONAL_COLOR_WORDS = new Set(['inherit', 'current', 'transparent'])

const nodeRequire = createRequire(path.resolve(process.cwd(), 'package.json'))
const tailwindConfig = nodeRequire('./tailwind.config.js') as {
  theme?: { extend?: { colors?: Record<string, string> } }
}
const tailwindDefaultColors = nodeRequire('tailwindcss/colors') as Record<string, unknown>

const paletteNames = new Set(Object.keys(tailwindConfig.theme?.extend?.colors ?? {}))
const defaultColorNames = new Set(
  Object.keys(tailwindDefaultColors).filter((name) => !FUNCTIONAL_COLOR_WORDS.has(name)),
)

// A Tailwind class token, with any variant prefix (`hover:`, `focus-visible:`) removed.
function classTokens(source: string): string[] {
  return source
    .split(/[^A-Za-z0-9_/\[\].-]+/)
    .map((token) => token.slice(token.lastIndexOf(':') + 1))
}

// `bg-black/50` → `black`, `bg-red-600` → `red`. A token is an offender when the color it names is
// one of Tailwind's defaults and is not one of this system's palette names.
function defaultColorIn(token: string): string | null {
  const prefix = new RegExp(`^(?:${COLOR_UTILITY_PREFIXES.join('|')})-(.+)$`)
  const match = token.match(prefix)
  if (match === null) return null

  const name = match[1].replace(/\/\d{1,3}$/, '').replace(/-\d{2,3}$/, '')
  if (FUNCTIONAL_COLOR_WORDS.has(name) || paletteNames.has(name)) return null

  return defaultColorNames.has(name) ? token : null
}

function srcSourceFiles(): string[] {
  const root = path.join(process.cwd(), 'src')
  const found: string[] = []

  const walk = (directory: string): void => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const entryPath = path.join(directory, entry.name)
      if (entry.isDirectory()) walk(entryPath)
      else if (entry.isFile()) found.push(entryPath)
    }
  }

  walk(root)
  return found
}

test('the seven files this feature owns carry no Tailwind default color', () => {
  const offenders = FEATURE_FILES.flatMap((file) => {
    const source = fs.readFileSync(path.join(process.cwd(), file), 'utf8')
    const lines = source.split('\n')

    return classTokens(source)
      .map(defaultColorIn)
      .filter((token): token is string => token !== null)
      .map((token) => {
        const line = lines.findIndex((text) => text.includes(token)) + 1
        return `${file}:${line} — ${token}`
      })
  })

  expect(
    offenders,
    `a Tailwind default color survived in the files this feature owns: ${offenders.join(', ')}`,
  ).toEqual([])
})

test('no control anywhere in src/ scales down on press', () => {
  const offenders = srcSourceFiles()
    .filter((file) => fs.readFileSync(file, 'utf8').includes('active:scale-95'))
    .map((file) => path.relative(process.cwd(), file))

  expect(offenders, `active:scale-95 survived in: ${offenders.join(', ')}`).toEqual([])
})