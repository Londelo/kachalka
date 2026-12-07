import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createElement } from 'react'
import { render, fireEvent, waitFor, within, act, type RenderResult } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'

import TodayPage from '@/app/today/page'
import { LoadingProvider } from '@/components/loading-context'
import {
  getTodayExercisesAction,
  getTodayWorkoutsAction,
  logWorkoutAction,
  deleteWorkoutAction,
} from '@/features/workout/workout-server-actions'
import type { WorkoutLog } from '@/features/workout/types'

// The composition suite for the Today page's PAST SESSION / CURRENT SESSION control.
//
// Everything below proves a connection the unit tier cannot see: the toggle's
// click handler, the page's per-exercise Maps, and the card's rendered inputs are
// three separately-tested pieces, and the defect this suite exists for lived in
// the seam between them — `handleToggleView` destroying the very state `getSets`
// reads back. No unit spec renders the page, so none of them could have failed on
// it.
//
// The pieces it composes are mocked only at the feature's outer edge: the four
// workout server actions (the network boundary) and Next's router. The collapse
// rule, the save filter, the scheduler, the draft reducers and the card are the
// real ones, because deleting the wiring is precisely what would make this suite
// worthless.
//
// The branch matrix of `buildPastSessionLines` lives in past-session-lines.spec.ts,
// the collapse arithmetic in the counted-set domain specs, the debounce in
// save-scheduler.spec.ts and the field parsing in set-field.spec.ts. None is
// restated here; each case below is one pass over a path the toggle exposes.

vi.mock('@/features/workout/workout-server-actions', () => ({
  getTodayExercisesAction: vi.fn(),
  getTodayWorkoutsAction: vi.fn(),
  logWorkoutAction: vi.fn(),
  deleteWorkoutAction: vi.fn(),
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
}))

const USER_ID = 1
const EXERCISE_ID = 77
const STORED_LOG_ID = 4242
const EXERCISE_NAME = 'Bench Press'
const DEBOUNCE_MS = 500

type StoredLine = { id: string; weight: number; reps: number; count?: number }

// Two distinct lines, deliberately: a card the toggle wipes falls back to a
// single blank row, and a seed of one row would let that broken card still
// render one row. Two rows make the collapse to one blank row observable.
const STORED_LINES: StoredLine[] = [
  { id: 'line-135x5', weight: 135, reps: 5, count: 3 },
  { id: 'line-225x3', weight: 225, reps: 3, count: 2 },
]

type Figures = { weight: string[]; reps: string[]; count: string[] }

function labelFor(field: keyof Figures): string {
  if (field === 'weight') return `Weight in pounds for ${EXERCISE_NAME}`
  if (field === 'reps') return `Reps for ${EXERCISE_NAME}`
  return `Set count for ${EXERCISE_NAME}`
}

function storedLog(): WorkoutLog {
  return {
    id: STORED_LOG_ID,
    userId: USER_ID,
    exerciseId: EXERCISE_ID,
    date: '2026-12-01',
    sets: STORED_LINES.map(({ weight, reps, count }) => ({
      id: `saved-${weight}x${reps}`,
      weight,
      reps,
      count,
    })),
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  }
}

// The two read doors answer independently: getTodayExercisesAction feeds the card
// list and the past view's lastLog, getTodayWorkoutsAction feeds the current
// view's pre-fill and the log id the card owns. `workouts` holding no entry for
// the exercise is what a card with no stored log looks like.
function armServerActions(reads: {
  workouts: Record<number, StoredLine[]> | null
  logIds?: Record<number, number>
}): void {
  vi.mocked(getTodayExercisesAction).mockResolvedValue({
    success: true,
    exercises: [
      { exerciseId: EXERCISE_ID, exerciseName: EXERCISE_NAME, lastLog: STORED_LINES },
    ],
  })
  vi.mocked(getTodayWorkoutsAction).mockResolvedValue({
    success: true,
    workouts: reads.workouts,
    logIds: reads.logIds ?? {},
  })
  vi.mocked(logWorkoutAction).mockResolvedValue({ success: true, log: storedLog() })
  vi.mocked(deleteWorkoutAction).mockResolvedValue({ success: true })
}

function renderTodayPage(): RenderResult {
  document.cookie = `kachalka.userId=${USER_ID}`
  return render(createElement(LoadingProvider, null, createElement(TodayPage)))
}

async function cardWithOneExercise(): Promise<HTMLElement> {
  const selector = `[data-id="exercise-card-${EXERCISE_ID}"]`
  await waitFor(() =>
    expect(document.querySelector(selector)).not.toBeNull(),
  )
  return document.querySelector<HTMLElement>(selector)!
}

function figureInputs(card: HTMLElement, field: keyof Figures): HTMLInputElement[] {
  return within(card)
    .getAllByLabelText(labelFor(field))
    .filter((element): element is HTMLInputElement => element instanceof HTMLInputElement)
}

function figuresOf(card: HTMLElement): Figures {
  return {
    weight: figureInputs(card, 'weight').map((input) => input.value),
    reps: figureInputs(card, 'reps').map((input) => input.value),
    count: figureInputs(card, 'count').map((input) => input.value),
  }
}

function allFigureInputs(card: HTMLElement): HTMLInputElement[] {
  return (Object.keys(figuresOf(card)) as (keyof Figures)[]).flatMap((field) =>
    figureInputs(card, field),
  )
}

function toggleButton(card: HTMLElement, name: 'PAST SESSION' | 'CURRENT SESSION') {
  return within(card).getByRole('button', { name })
}

// The click handler flushes any pending save, and that save is async, so the
// click is drained inside act rather than left to settle after the assertions.
async function clickToggle(
  card: HTMLElement,
  name: 'PAST SESSION' | 'CURRENT SESSION',
): Promise<void> {
  await act(async () => {
    fireEvent.click(toggleButton(card, name))
  })
}

function typeInto(card: HTMLElement, field: keyof Figures, value: string): void {
  const [input] = figureInputs(card, field)
  if (!input) throw new Error(`no ${field} input rendered on the card`)
  fireEvent.change(input, { target: { value } })
}

// Rows are reordered by the live collapse rule as fields go blank, so every pass
// re-queries the DOM and clears whatever still holds a figure.
function clearEveryField(card: HTMLElement): void {
  for (let attempt = 0; attempt < 24; attempt += 1) {
    const filled = allFigureInputs(card).filter((input) => input.value !== '')
    if (filled.length === 0) return
    fireEvent.change(filled[0], { target: { value: '' } })
  }
  throw new Error('clearEveryField emptied no card')
}

describe('Today page — PAST SESSION / CURRENT SESSION toggle', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    document.cookie = 'kachalka.userId=; expires=Thu, 01 Jan 1970 00:00:00 GMT'
  })

  it('renders the same stored rows, figure for figure, after a PAST then CURRENT round-trip', async () => {
    armServerActions({ workouts: { [EXERCISE_ID]: STORED_LINES }, logIds: { [EXERCISE_ID]: STORED_LOG_ID } })
    renderTodayPage()

    const card = await cardWithOneExercise()

    const beforeToggle = figuresOf(card)
    expect(beforeToggle).toEqual({ weight: ['135', '225'], reps: ['5', '3'], count: ['3', '2'] })

    await clickToggle(card, 'PAST SESSION')

    expect(within(card).getByText('VIEWING LAST SESSION')).toBeInTheDocument()
    expect(within(card).getByRole('list').children).toHaveLength(2)

    await clickToggle(card, 'CURRENT SESSION')

    expect(within(card).queryByText('VIEWING LAST SESSION')).not.toBeInTheDocument()
    expect(figuresOf(card)).toEqual(beforeToggle)
    expect(figuresOf(card)).toEqual({ weight: ['135', '225'], reps: ['5', '3'], count: ['3', '2'] })
  })

  it('keeps un-saved typing in the inputs across a PAST then CURRENT round-trip', async () => {
    armServerActions({ workouts: {} })
    renderTodayPage()

    const card = await cardWithOneExercise()

    typeInto(card, 'weight', '185')
    typeInto(card, 'reps', '8')
    typeInto(card, 'count', '2')

    const typed = figuresOf(card)
    expect(typed).toEqual({ weight: ['185'], reps: ['8'], count: ['2'] })

    await clickToggle(card, 'PAST SESSION')

    // The toggle flushes the save the typing armed, and it flushes it against
    // the drafts that typing produced — the payload is the connection between
    // the keystrokes and the boundary, not merely proof a save happened.
    expect(logWorkoutAction).toHaveBeenCalledTimes(1)
    expect(logWorkoutAction).toHaveBeenCalledWith(USER_ID, EXERCISE_ID, expect.any(String), [
      { id: expect.any(String), weight: 185, reps: 8, count: 2 },
    ])

    await clickToggle(card, 'CURRENT SESSION')

    expect(figuresOf(card)).toEqual(typed)
    expect(figuresOf(card)).toEqual({ weight: ['185'], reps: ['8'], count: ['2'] })
  })

  it('still deletes its stored log when the card is cleared after a round-trip', async () => {
    armServerActions({ workouts: { [EXERCISE_ID]: STORED_LINES }, logIds: { [EXERCISE_ID]: STORED_LOG_ID } })
    renderTodayPage()

    const card = await cardWithOneExercise()
    await waitFor(() => expect(figuresOf(card).weight).toEqual(['135', '225']))

    await clickToggle(card, 'PAST SESSION')
    await clickToggle(card, 'CURRENT SESSION')

    clearEveryField(card)

    await waitFor(
      () => expect(deleteWorkoutAction).toHaveBeenCalledWith(USER_ID, STORED_LOG_ID),
      { timeout: DEBOUNCE_MS * 4 },
    )
    expect(logWorkoutAction).not.toHaveBeenCalled()
  })
})
