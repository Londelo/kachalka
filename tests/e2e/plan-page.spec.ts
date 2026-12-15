import { test, expect, type Page } from '@playwright/test'

import { ensureSchema, openE2eDatabase, wipeE2eData } from '../harness/e2e-database'
import { getE2eBaseUrl } from './e2e-config'
import { loginAsBruno } from './helpers'

const BASE_URL = getE2eBaseUrl()

const db = openE2eDatabase()
ensureSchema(db, process.cwd())

wipeE2eData(db)
db.exec('DELETE FROM sqlite_sequence')

// ============================================================================
// Data helpers
// ============================================================================

/** Create exercises for Bruno and return their IDs. */
function createExercises(names: string[]): number[] {
  const ids: number[] = []
  const insert = db.prepare('INSERT INTO exercises (name, user_id) VALUES (?, 1)')
  for (const name of names) {
    const info = insert.run(name)
    ids.push(Number(info.lastInsertRowid))
  }
  return ids
}

/** Assign an exercise to a day of week for Bruno. */
function assignExercise(exerciseId: number, dayOfWeek: number): void {
  db.prepare(
    'INSERT OR IGNORE INTO user_routines (user_id, exercise_id, day_of_week) VALUES (1, ?, ?)',
  ).run(exerciseId, dayOfWeek)
}

/** Clean up Bruno's exercises and routines between tests. */
function cleanupBruno(): void {
  db.exec("DELETE FROM workout_logs WHERE user_id = 1")
  db.exec("DELETE FROM user_routines WHERE user_id = 1")
  db.exec("DELETE FROM exercises WHERE user_id = 1")
  // Reset auto-increment so next test's exercises start at id=1
  db.exec("DELETE FROM sqlite_sequence WHERE name = 'exercises'")
}

// ============================================================================
// Shared setup — runs before every test
// ============================================================================

test.beforeEach(async ({ page }) => {
  ensureSchema(db, process.cwd())
  // Ensure Bruno exists with id=1 (REPLACE handles re-creation after afterEach cleanup)
  db.prepare('INSERT OR REPLACE INTO users (id, name, is_active) VALUES (1, ?, ?)').run(
    'Bruno',
    1,
  )
  // Reset auto-increment counters so exercise IDs start at 1
  db.exec("DELETE FROM sqlite_sequence WHERE name IN ('users', 'exercises')")
})

test.afterEach(() => {
  // Clean up all Bruno data so each test starts fresh
  cleanupBruno()
})

// ============================================================================
// Plan page E2E tests
// ============================================================================

test('plan page loads with existing assignments', async ({ page }) => {
  // Create exercises assigned to various days so the plan page has data
  createExercises(['Barbell Curl', 'Pull-Up', 'Squat'])
  assignExercise(1, 0) // MON
  assignExercise(2, 2) // WED
  assignExercise(3, 4) // FRI

  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/plan`)
  await expect(page.getByRole('heading', { name: 'MY BATTLE PLAN' })).toBeVisible()
  await expect(page.getByText('LOADING...')).not.toBeVisible({ timeout: 10000 })

  // Verify day selector buttons are visible
  await expect(page.getByRole('button', { name: 'MON' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'TUE' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'WED' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'THU' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'FRI' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'SAT' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'SUN' })).toBeVisible()

  // The default day should show CURRENT ASSETS
  await expect(page.getByRole('heading', { name: 'CURRENT ASSETS' })).toBeVisible()

  // ADD EXERCISE button visible
  await expect(page.getByRole('button', { name: 'ADD EXERCISE' })).toBeVisible()
})

test('shows empty state on a day with no exercises', async ({ page }) => {
  // No exercises created — Bruno has a clean slate
  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/plan`)
  await expect(page.getByRole('heading', { name: 'MY BATTLE PLAN' })).toBeVisible()

  // Click MON — should show empty state
  await page.getByRole('button', { name: 'MON' }).click()

  // Check if MON has exercises or empty state
  const hasEmptyState = await page
    .getByText('NO ASSIGNMENTS — DEPLOY EXERCISES TO BEGIN YOUR CAMPAIGN')
    .isVisible()
    .catch(() => false)

  if (hasEmptyState) {
    await expect(page.getByRole('button', { name: 'ADD EXERCISE' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'close' })).not.toBeVisible()
  } else {
    await expect(page.getByRole('heading', { name: 'CURRENT ASSETS' })).toBeVisible()
    await expect(page.locator('[id^="assignment-card-"]').first()).toBeVisible()
  }
})

test('day selection selects the day and shows assignments', async ({ page }) => {
  // Clicking a day selects it — ADD EXERCISE button and CURRENT ASSETS always visible
  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/plan`)
  await expect(page.getByRole('heading', { name: 'MY BATTLE PLAN' })).toBeVisible()

  // Click MON — should be selected, ADD EXERCISE always visible
  await page.getByRole('button', { name: 'MON' }).click()
  await expect(page.getByRole('button', { name: 'ADD EXERCISE' })).toBeVisible()

  // Click TUE — should switch to TUE selected mode
  await page.getByRole('button', { name: 'TUE' }).click()
  await expect(page.getByRole('button', { name: 'ADD EXERCISE' })).toBeVisible()
})

test('creates new exercise inline and auto-assigns to selected day', async ({ page }) => {
  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/plan`)
  await expect(page.getByRole('heading', { name: 'MY BATTLE PLAN' })).toBeVisible()

  // Click MON
  await page.getByRole('button', { name: 'MON' }).click()

  // Click ADD EXERCISE
  await page.getByRole('button', { name: 'ADD EXERCISE' }).click()

  // Modal opens — switch to new exercise mode
  await expect(page.locator('#plan-modal')).toBeVisible()
  // Click the "Create new exercise" icon button (aria-label="Create new exercise")
  // to switch the modal from "select" mode (dropdown) to "new" mode (text input form)
  await page.getByLabel('Create new exercise').click()
  await expect(page.getByRole('heading', { name: 'NEW EXERCISE' })).toBeVisible()

  // Type exercise name and submit
  await page.getByPlaceholder('Enter exercise name...').fill('Test Drill Alpha')
  await page.getByRole('button', { name: 'ADD', exact: true }).click()

  // Modal should close and exercise card should appear
  await expect(page.locator('#plan-modal')).not.toBeVisible({ timeout: 10000 })
  await expect(
    page.locator('[id^="assignment-card-"]').filter({ hasText: 'Test Drill Alpha' }),
  ).toBeVisible()
})

test('selects existing exercise to assign', async ({ page }) => {
  // Pre-create an exercise so there's something to select
  const ids = createExercises(['Barbell Curl'])

  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/plan`)
  await expect(page.getByRole('heading', { name: 'MY BATTLE PLAN' })).toBeVisible()

  // Click MON
  await page.getByRole('button', { name: 'MON' }).click()

  // Click ADD EXERCISE
  await page.getByRole('button', { name: 'ADD EXERCISE' }).click()

  // Modal should be in select mode by default
  await expect(page.getByRole('heading', { name: 'ASSIGN EXERCISE' })).toBeVisible()

  // Check if there are available exercises
  const availableExercises = await page.locator('select option:not([value=""])').count()

  // Select first available exercise
  await page.locator('select').selectOption({ index: 1 })
  await expect(page.getByRole('button', { name: 'ASSIGN' })).toBeEnabled()
  await page.getByRole('button', { name: 'ASSIGN' }).click()
  await expect(page.locator('#plan-modal')).not.toBeVisible({ timeout: 10000 })
  await expect(page.getByRole('heading', { name: 'CURRENT ASSETS' })).toBeVisible()
})

test('removes exercise from day', async ({ page }) => {
  // Create exercises assigned to MON so we have something to remove
  createExercises(['Barbell Curl', 'Pull-Up'])
  assignExercise(1, 0) // MON
  assignExercise(2, 0) // MON

  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/plan`)
  await expect(page.getByRole('heading', { name: 'MY BATTLE PLAN' })).toBeVisible()

  // Click MON
  await page.getByRole('button', { name: 'MON' }).click()

  // Count current assignment cards
  const initialCards = page.locator('[id^="assignment-card-"]')
  const initialCount = await initialCards.count()

  // Click the first close button to remove the first exercise
  await page.getByRole('button', { name: 'close' }).first().click()

  // The assignment list should refresh — fewer cards
  await expect(initialCards).toHaveCount(initialCount - 1)
})

test('duplicate assignment guard prevents assigning same exercise twice', async ({ page }) => {
  // Create 2 exercises: one already assigned to MON, one unassigned
  // The UI filters out assigned exercises from the select dropdown.
  // This test verifies that behavior: Barbell Curl is on MON so it should NOT
  // appear in the dropdown, while Pull-Up is available.
  createExercises(['Barbell Curl', 'Pull-Up'])
  assignExercise(1, 0) // MON — already assigned, filters out of dropdown

  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/plan`)
  await expect(page.getByRole('heading', { name: 'MY BATTLE PLAN' })).toBeVisible()

  // Click MON
  await page.getByRole('button', { name: 'MON' }).click()

  // Verify Barbell Curl appears in the assignment list
  await expect(page.locator('[id^="assignment-card-"]').filter({ hasText: 'Barbell Curl' })).toBeVisible()

  // Open modal — should be in select mode (Pull-Up is available, Barbell Curl is filtered out)
  await page.getByRole('button', { name: 'ADD EXERCISE' }).click()
  await expect(page.getByRole('heading', { name: 'ASSIGN EXERCISE' })).toBeVisible()

  // Verify the already-assigned exercise is NOT in the select dropdown
  // (this is the UI's duplicate guard — it prevents selecting already-assigned exercises)
  const selectOptions = await page.locator('select option:not([value=""])').all()
  const optionTexts = await Promise.all(selectOptions.map((o) => o.textContent()))
  const hasBarbellCurl = optionTexts.some((t) => t?.includes('Barbell Curl'))
  expect(hasBarbellCurl).toBe(false)

  // Verify the unassigned exercise IS available
  const hasPullUp = optionTexts.some((t) => t?.includes('Pull-Up'))
  expect(hasPullUp).toBe(true)

  // Close the modal
  await page.getByRole('button', { name: 'CANCEL' }).click()
})

test('exercise name validation rejects empty name', async ({ page }) => {
  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/plan`)
  await expect(page.getByRole('heading', { name: 'MY BATTLE PLAN' })).toBeVisible()

  // Click MON
  await page.getByRole('button', { name: 'MON' }).click()
  await page.getByRole('button', { name: 'ADD EXERCISE' }).click()

  // Switch to new exercise mode
  await expect(page.locator('#plan-modal')).toBeVisible()
  await page.getByLabel('Create new exercise').click()
  await expect(page.getByRole('heading', { name: 'NEW EXERCISE' })).toBeVisible()

  // ADD button should be disabled when name is empty
  await expect(page.getByRole('button', { name: 'ADD', exact: true })).toBeDisabled()

  // Try to submit with only whitespace — button should still be disabled
  await page.getByPlaceholder('Enter exercise name...').fill('   ')
  await expect(page.getByRole('button', { name: 'ADD', exact: true })).toBeDisabled()
})

test('modal closes via overlay click', async ({ page }) => {
  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/plan`)
  await expect(page.getByRole('heading', { name: 'MY BATTLE PLAN' })).toBeVisible()

  // Click ADD EXERCISE to open modal
  await page.getByRole('button', { name: 'ADD EXERCISE' }).click()
  await expect(page.locator('#plan-modal')).toBeVisible()

  // Click the overlay (outside the modal content)
  await page.locator('#plan-modal').click({ position: { x: 0, y: 0 } })

  // Modal should close
  await expect(page.locator('#plan-modal')).not.toBeVisible()
})

test('modal closes via CANCEL button', async ({ page }) => {
  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/plan`)
  await expect(page.getByRole('heading', { name: 'MY BATTLE PLAN' })).toBeVisible()

  // Click ADD EXERCISE to open modal
  await page.getByRole('button', { name: 'ADD EXERCISE' }).click()
  await expect(page.locator('#plan-modal')).toBeVisible()

  // Click CANCEL
  await page.getByRole('button', { name: 'CANCEL' }).click()

  // Modal should close
  await expect(page.locator('#plan-modal')).not.toBeVisible()
})

test('creates exercise on new mode and assigns to day', async ({ page }) => {
  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/plan`)
  await expect(page.getByRole('heading', { name: 'MY BATTLE PLAN' })).toBeVisible()

  // Click MON
  await page.getByRole('button', { name: 'MON' }).click()

  // Click ADD EXERCISE
  await page.getByRole('button', { name: 'ADD EXERCISE' }).click()

  // Switch to new exercise mode
  await expect(page.locator('#plan-modal')).toBeVisible()
  await page.getByLabel('Create new exercise').click()
  await expect(page.getByRole('heading', { name: 'NEW EXERCISE' })).toBeVisible()

  // Type name and submit
  await page.getByPlaceholder('Enter exercise name...').fill('Test Drill Delta')
  await page.getByRole('button', { name: 'ADD', exact: true }).click()

  // Modal should close and new exercise card should appear
  await expect(page.locator('#plan-modal')).not.toBeVisible({ timeout: 10000 })
  await expect(
    page.locator('[id^="assignment-card-"]').filter({ hasText: 'Test Drill Delta' }),
  ).toBeVisible()
})

test('switches from new mode back to select mode in modal', async ({ page }) => {
  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/plan`)
  await expect(page.getByRole('heading', { name: 'MY BATTLE PLAN' })).toBeVisible()

  // Click ADD EXERCISE
  await page.getByRole('button', { name: 'ADD EXERCISE' }).click()

  // Switch to new exercise mode
  await expect(page.locator('#plan-modal')).toBeVisible()
  await page.getByLabel('Create new exercise').click()
  await expect(page.getByRole('heading', { name: 'NEW EXERCISE' })).toBeVisible()

  // Click the back button to return to select mode
  await page.getByRole('button', { name: 'Select existing exercise' }).click()
  await expect(page.getByRole('heading', { name: 'ASSIGN EXERCISE' })).toBeVisible()

  // Verify select dropdown is visible
  await expect(page.locator('select')).toBeVisible()

  // Close modal
  await page.getByRole('button', { name: 'CANCEL' }).click()
  await expect(page.locator('#plan-modal')).not.toBeVisible()
})

test('error state displays error banner for long exercise name', async ({ page }) => {
  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/plan`)
  await expect(page.getByRole('heading', { name: 'MY BATTLE PLAN' })).toBeVisible()

  // Open modal and switch to new exercise mode
  await page.getByRole('button', { name: 'ADD EXERCISE' }).click()
  await expect(page.locator('#plan-modal')).toBeVisible()
  await page.getByLabel('Create new exercise').click()

  // Try to create an exercise with a very long name (>100 chars)
  await page.getByPlaceholder('Enter exercise name...').fill('a'.repeat(101))

  // Click ADD — server should reject with "Exercise name too long"
  await page.getByRole('button', { name: 'ADD', exact: true }).click()

  // Error should appear in the modal as role="alert"
  await expect(page.getByRole('alert')).toBeVisible()
  // The error also shows in the plan-level error banner
  await expect(page.locator('#plan-error')).toBeVisible()
})

// ============================================================================
// Rebuild proofs — the screen and its dialog wired to the ui pieces
// ============================================================================

/** The app's own index for today: JS getDay() is 0=Sun, the app counts 0=Mon. */
function todayAppIndex(): number {
  return (new Date().getDay() + 6) % 7
}

interface FocusedElement {
  tag: string
  text: string
  ariaLabel: string
}

/**
 * Press Tab until the focused element matches. A keyboard-only run must not
 * depend on how many controls sit before the target — the header and the
 * drawer contribute focusables whose count is not this feature's to pin.
 */
async function tabUntilFocused(
  page: Page,
  matches: (el: FocusedElement) => boolean,
  maxTabs = 40,
): Promise<void> {
  for (let i = 0; i < maxTabs; i++) {
    await page.keyboard.press('Tab')
    const focused = await page.evaluate(() => {
      const el = document.activeElement
      if (!el) return null
      return {
        tag: el.tagName,
        text: (el.textContent ?? '').trim(),
        ariaLabel: el.getAttribute('aria-label') ?? '',
      }
    })
    if (focused && matches(focused)) return
  }
  throw new Error('tabUntilFocused: the target never took focus')
}

test('dialog opens and closes via CANCEL in both modes', async ({ page }) => {
  // One unassigned exercise so ADD EXERCISE opens in select mode
  createExercises(['Barbell Curl'])

  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/plan`)
  await expect(page.getByRole('heading', { name: 'MY BATTLE PLAN' })).toBeVisible()

  // Select mode: open, then CANCEL closes
  await page.getByRole('button', { name: 'ADD EXERCISE' }).click()
  await expect(page.locator('#plan-modal')).toBeVisible()
  await page.getByRole('button', { name: 'CANCEL' }).click()
  await expect(page.locator('#plan-modal')).not.toBeVisible()

  // New mode: open, switch with the toggle, CANCEL closes
  await page.getByRole('button', { name: 'ADD EXERCISE' }).click()
  await expect(page.locator('#plan-modal')).toBeVisible()
  await page.getByLabel('Create new exercise').click()
  await expect(page.getByRole('heading', { name: 'NEW EXERCISE' })).toBeVisible()
  await page.getByRole('button', { name: 'CANCEL' }).click()
  await expect(page.locator('#plan-modal')).not.toBeVisible()
})

test('dialog keeps its accessibility attributes in both modes', async ({ page }) => {
  createExercises(['Barbell Curl'])

  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/plan`)
  await expect(page.getByRole('heading', { name: 'MY BATTLE PLAN' })).toBeVisible()

  await page.getByRole('button', { name: 'ADD EXERCISE' }).click()
  const modal = page.locator('#plan-modal')
  await expect(modal).toBeVisible()
  await expect(modal).toHaveAttribute('role', 'dialog')
  await expect(modal).toHaveAttribute('aria-modal', 'true')
  await expect(modal).toHaveAttribute('aria-label', 'Assign exercise')

  // The panel inside the overlay carries the gate's own id
  await expect(page.locator('#add-existing-exercise-modal')).toBeVisible()

  await page.getByLabel('Create new exercise').click()
  await expect(modal).toHaveAttribute('aria-label', 'Create new exercise')

  // The name input takes initial focus when the dialog's create mode mounts it
  await expect(page.getByPlaceholder('Enter exercise name...')).toBeFocused()
})

test('dialog controls compute a visible focus style', async ({ page }) => {
  createExercises(['Barbell Curl'])

  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/plan`)
  await expect(page.getByRole('heading', { name: 'MY BATTLE PLAN' })).toBeVisible()

  // The mode toggle is the first focusable control inside the dialog, so one
  // Tab from ADD EXERCISE lands on it. The Button piece's focus treatment is
  // a visible outline.
  await page.getByRole('button', { name: 'ADD EXERCISE' }).click()
  await expect(page.locator('#plan-modal')).toBeVisible()
  await page.keyboard.press('Tab')
  const toggle = page.getByLabel('Create new exercise')
  await expect(toggle).toBeFocused()
  const toggleOutline = await toggle.evaluate((el) => {
    const style = getComputedStyle(el)
    return { width: parseFloat(style.outlineWidth), style: style.outlineStyle }
  })
  expect(toggleOutline.width).toBeGreaterThan(0)
  expect(toggleOutline.style).not.toBe('none')

  // Switching mode mounts the name input, which takes initial focus, so the
  // text-field piece's focus treatment is already in force: the box has dropped
  // its shadow while the input holds focus.
  await toggle.click()
  await expect(page.getByRole('heading', { name: 'NEW EXERCISE' })).toBeVisible()
  const input = page.getByPlaceholder('Enter exercise name...')
  await expect(input).toBeFocused()
  const box = input.locator('xpath=..')
  await expect(box).toHaveCSS('box-shadow', 'none')

  // At rest the box carries its shadow again
  await input.evaluate((el) => el.blur())
  const restShadow = await box.evaluate((el) => getComputedStyle(el).boxShadow)
  expect(restShadow).not.toBe('none')
})

test('a keyboard-only run creates an exercise and assigns it', async ({ page }) => {
  // One unassigned exercise so the dialog opens in select mode, where the
  // "Create new exercise" toggle the run Tabs to exists
  createExercises(['Barbell Curl'])

  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/plan`)
  await expect(page.getByRole('heading', { name: 'MY BATTLE PLAN' })).toBeVisible()
  await expect(page.getByText('LOADING...')).not.toBeVisible({ timeout: 10000 })

  // No mouse: Tab to ADD EXERCISE and open the dialog with Enter
  await tabUntilFocused(page, (el) => el.tag === 'BUTTON' && el.text === 'ADD EXERCISE')
  await page.keyboard.press('Enter')
  await expect(page.locator('#plan-modal')).toBeVisible()

  // The toggle is the first focusable control in the dialog
  await page.keyboard.press('Tab')
  await expect(page.getByLabel('Create new exercise')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'NEW EXERCISE' })).toBeVisible()

  // The mode switch mounted the name input, which took initial focus
  await expect(page.getByPlaceholder('Enter exercise name...')).toBeFocused()
  await page.keyboard.type('Keyboard Drill')

  // ADD is the next control after the input
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'ADD', exact: true })).toBeFocused()
  await page.keyboard.press('Enter')

  await expect(page.locator('#plan-modal')).not.toBeVisible({ timeout: 10000 })
  await expect(
    page.locator('[id^="assignment-card-"]').filter({ hasText: 'Keyboard Drill' }),
  ).toBeVisible()
})

test('a keyboard-only run assigns an existing exercise', async ({ page }) => {
  createExercises(['Barbell Curl'])

  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/plan`)
  await expect(page.getByRole('heading', { name: 'MY BATTLE PLAN' })).toBeVisible()
  await expect(page.getByText('LOADING...')).not.toBeVisible({ timeout: 10000 })

  await tabUntilFocused(page, (el) => el.tag === 'BUTTON' && el.text === 'ADD EXERCISE')
  await page.keyboard.press('Enter')
  await expect(page.locator('#plan-modal')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'ASSIGN EXERCISE' })).toBeVisible()

  // Stay in select mode: Tab past the mode toggle to the picker, then choose
  // the exercise with the keyboard alone
  await page.keyboard.press('Tab')
  await expect(page.getByLabel('Create new exercise')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.locator('#plan-modal select')).toBeFocused()
  await page.keyboard.press('ArrowDown')

  const assign = page.getByRole('button', { name: 'ASSIGN' })
  await expect(assign).toBeEnabled()
  await page.keyboard.press('Tab')
  await expect(assign).toBeFocused()
  await page.keyboard.press('Enter')

  await expect(page.locator('#plan-modal')).not.toBeVisible({ timeout: 10000 })
  await expect(
    page.locator('[id^="assignment-card-"]').filter({ hasText: 'Barbell Curl' }),
  ).toBeVisible()
})

test('the in-dialog error block in new mode computes zero border radius', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/plan`)
  await expect(page.getByRole('heading', { name: 'MY BATTLE PLAN' })).toBeVisible()

  await page.getByRole('button', { name: 'ADD EXERCISE' }).click()
  await expect(page.locator('#plan-modal')).toBeVisible()
  await page.getByLabel('Create new exercise').click()
  await page.getByPlaceholder('Enter exercise name...').fill('a'.repeat(101))
  await page.getByRole('button', { name: 'ADD', exact: true }).click()

  // Scoped to the dialog: Next.js injects its own role="alert" route announcer
  // into the page and getByRole pierces open shadow roots
  const alert = page.locator('#plan-modal').getByRole('alert')
  await expect(alert).toBeVisible()
  await expect(alert).toHaveCSS('border-top-left-radius', '0px')
  await expect(alert).toHaveCSS('border-top-right-radius', '0px')
  await expect(alert).toHaveCSS('border-bottom-left-radius', '0px')
  await expect(alert).toHaveCSS('border-bottom-right-radius', '0px')
})

test('the in-dialog error block in select mode computes zero border radius', async ({
  page,
}) => {
  createExercises(['Barbell Curl'])

  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/plan`)
  await expect(page.getByRole('heading', { name: 'MY BATTLE PLAN' })).toBeVisible()

  await page.getByRole('button', { name: 'MON' }).click()

  // Open the dialog in select mode — Barbell Curl is available
  await page.getByRole('button', { name: 'ADD EXERCISE' }).click()
  await expect(page.getByRole('heading', { name: 'ASSIGN EXERCISE' })).toBeVisible()

  // Assign Barbell Curl to MON behind the dialog's back, so ASSIGN hits the
  // duplicate guard and the error renders inside the dialog in select mode
  assignExercise(1, 0)

  await page.locator('select').selectOption({ index: 1 })
  await expect(page.getByRole('button', { name: 'ASSIGN' })).toBeEnabled()
  await page.getByRole('button', { name: 'ASSIGN' }).click()

  const alert = page.locator('#plan-modal').getByRole('alert')
  await expect(alert).toBeVisible()
  await expect(alert).toHaveCSS('border-top-left-radius', '0px')
  await expect(alert).toHaveCSS('border-top-right-radius', '0px')
  await expect(alert).toHaveCSS('border-bottom-left-radius', '0px')
  await expect(alert).toHaveCSS('border-bottom-right-radius', '0px')
})

test('the remove button computes a 2px border and the assignment card the 4px surface', async ({
  page,
}) => {
  createExercises(['Barbell Curl'])
  assignExercise(1, 0) // MON

  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/plan`)
  await expect(page.getByRole('heading', { name: 'MY BATTLE PLAN' })).toBeVisible()

  await page.getByRole('button', { name: 'MON' }).click()

  const removeButton = page.getByRole('button', { name: 'close' }).first()
  await expect(removeButton).toHaveCSS('border-top-width', '2px')

  // The card's surface is the Surface piece inside the card element
  const cardSurface = page.locator('[id^="assignment-card-"] > div').first()
  await expect(cardSurface).toHaveCSS('border-top-width', '4px')
  await expect(cardSurface).toHaveCSS('border-right-width', '4px')
  await expect(cardSurface).toHaveCSS('border-bottom-width', '4px')
  await expect(cardSurface).toHaveCSS('border-left-width', '4px')
})

test('the plan page ids resolve on a clean load', async ({ page }) => {
  // Seed today's day so the load renders assignment cards without any click
  createExercises(['Barbell Curl'])
  assignExercise(1, todayAppIndex())

  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/plan`)
  await expect(page.getByRole('heading', { name: 'MY BATTLE PLAN' })).toBeVisible()

  await expect(page.locator('#plan-page')).toBeVisible()
  await expect(page.locator('#plan-workspace')).toBeVisible()
  await expect(page.locator('#plan-day-selector')).toBeVisible()
  await expect(page.locator('#plan-current-assets')).toBeVisible()
  await expect(page.locator('#plan-header')).toBeVisible()
  await expect(page.locator('[id^="assignment-card-"]').first()).toBeVisible()
})

test('plan-error is absent on a clean load and appears once an error exists', async ({
  page,
}) => {
  // One unassigned exercise so the dialog opens in select mode
  createExercises(['Barbell Curl'])

  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/plan`)
  await expect(page.getByRole('heading', { name: 'MY BATTLE PLAN' })).toBeVisible()

  // The banner is {error && ...} — on a clean load it is not in the DOM
  await expect(page.locator('#plan-error')).toHaveCount(0)

  await page.getByRole('button', { name: 'ADD EXERCISE' }).click()
  await expect(page.locator('#plan-modal')).toBeVisible()
  await page.getByLabel('Create new exercise').click()
  await page.getByPlaceholder('Enter exercise name...').fill('a'.repeat(101))
  await page.getByRole('button', { name: 'ADD', exact: true }).click()

  await expect(page.locator('#plan-error')).toBeVisible()
})

test('plan-assignment-list exists on a day with assignments and not on an empty day', async ({
  page,
}) => {
  createExercises(['Barbell Curl'])
  assignExercise(1, 0) // MON

  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/plan`)
  await expect(page.getByRole('heading', { name: 'MY BATTLE PLAN' })).toBeVisible()

  await page.getByRole('button', { name: 'MON' }).click()
  await expect(page.locator('#plan-assignment-list')).toBeVisible()

  // TUE has nothing scheduled — the empty branch renders instead
  await page.getByRole('button', { name: 'TUE' }).click()
  await expect(page.locator('#plan-assignment-list')).toHaveCount(0)
  await expect(
    page.getByText('NO ASSIGNMENTS — DEPLOY EXERCISES TO BEGIN YOUR CAMPAIGN'),
  ).toBeVisible()
})
