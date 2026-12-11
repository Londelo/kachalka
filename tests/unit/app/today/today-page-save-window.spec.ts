import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createElement } from 'react'
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react'
import TodayPage from '@/app/today/page'
import { CommanderProvider } from '@/components/commander-context'

const USER_ID = 7
const EXERCISE_ID = 42
const EXERCISE_NAME = 'SQUAT'

// The rule the epic brief states outright, written down as the number the page
// has to hand its save scheduler: one write per typing burst, five quiet
// seconds after the LAST change. The scheduler's own spec drives the scheduler
// with delayMs values of its own choosing, so it stays green whatever the page
// supplies; only the page, rendered, can prove which number it actually gives.
const CONTRACT_WINDOW_MS = 5000

const mocks = vi.hoisted(() => {
  const push = vi.fn()
  return {
    logWorkoutAction: vi.fn(),
    getTodayExercisesAction: vi.fn(),
    getTodayWorkoutsAction: vi.fn(),
    deleteWorkoutAction: vi.fn(),
    copyTodaySessionsAction: vi.fn(),
    clearTodayAction: vi.fn(),
    start: vi.fn(),
    end: vi.fn(),
    push,
    // The mount effect lists `router` in its deps, so a router minted per render
    // re-fires the whole load forever and every test in the file times out.
    router: { push, replace: vi.fn(), refresh: vi.fn() },
  }
})

vi.mock('@/features/workout/workout-server-actions', () => ({
  logWorkoutAction: mocks.logWorkoutAction,
  getTodayExercisesAction: mocks.getTodayExercisesAction,
  getTodayWorkoutsAction: mocks.getTodayWorkoutsAction,
  deleteWorkoutAction: mocks.deleteWorkoutAction,
  copyTodaySessionsAction: mocks.copyTodaySessionsAction,
  clearTodayAction: mocks.clearTodayAction,
}))

vi.mock('@/components/loading-context', () => ({
  useLoading: () => ({ pages: new Set<string>(), start: mocks.start, end: mocks.end }),
}))

vi.mock('next/navigation', () => ({
  useRouter: () => mocks.router,
}))

function fieldOf(label: string): HTMLElement {
  return screen.getByRole('textbox', { name: label })
}

function typeInto(label: string, value: string): void {
  fireEvent.change(fieldOf(label), { target: { value } })
}

function typeBurst(): void {
  typeInto(`Weight in pounds for ${EXERCISE_NAME}`, '225')
  typeInto(`Reps for ${EXERCISE_NAME}`, '8')
  typeInto(`Set count for ${EXERCISE_NAME}`, '3')
}

async function advance(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

async function openTodayPage(): Promise<void> {
  // Mounted the way the root layout mounts it: the real CommanderProvider, so
  // the id below is one the page read from the real context, not one this spec
  // handed to a stub of the hook the page itself calls.
  await act(async () => {
    render(
      createElement(CommanderProvider, { userId: USER_ID, children: createElement(TodayPage) }),
    )
  })
  await advance(0)

  expect(fieldOf(`Set count for ${EXERCISE_NAME}`)).toBeTruthy()
}

function writtenSets(): Record<string, unknown>[] {
  const calls = mocks.logWorkoutAction.mock.calls
  if (calls.length === 0) return []
  return calls[0][3] as Record<string, unknown>[]
}

describe('Today page save window', () => {
  beforeEach(() => {
    vi.clearAllMocks()

    mocks.logWorkoutAction.mockResolvedValue({ success: true, log: { id: 1 } })
    mocks.getTodayExercisesAction.mockResolvedValue({
      success: true,
      exercises: [{ exerciseId: EXERCISE_ID, exerciseName: EXERCISE_NAME, lastLog: null }],
    })
    mocks.getTodayWorkoutsAction.mockResolvedValue({ success: true, workouts: {}, logIds: {} })

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('writes nothing until the five quiet seconds have passed, then writes the burst exactly once', async () => {
    await openTodayPage()
    typeBurst()

    await advance(CONTRACT_WINDOW_MS - 1)

    expect(mocks.logWorkoutAction).not.toHaveBeenCalled()

    await advance(1)

    expect(mocks.logWorkoutAction).toHaveBeenCalledTimes(1)
    const [userId, exerciseId] = mocks.logWorkoutAction.mock.calls[0]
    expect(userId).toBe(USER_ID)
    expect(exerciseId).toBe(EXERCISE_ID)
    expect(writtenSets()).toHaveLength(1)
    expect(writtenSets()[0]).toMatchObject({ weight: 225, reps: 8, count: 3 })
  })

  it('measures the window from the last change of the burst, not the first', async () => {
    await openTodayPage()

    // The SET keystroke is not decoration: the page refuses to write a draft
    // with a blank field, so a weight-and-reps-only burst never reaches a save
    // at all. It sits before the reps so the last change stays the reps.
    typeInto(`Weight in pounds for ${EXERCISE_NAME}`, '225')
    await advance(4_000)
    typeInto(`Set count for ${EXERCISE_NAME}`, '3')
    typeInto(`Reps for ${EXERCISE_NAME}`, '8')

    await advance(CONTRACT_WINDOW_MS - 1)

    expect(mocks.logWorkoutAction).not.toHaveBeenCalled()

    await advance(1)

    expect(mocks.logWorkoutAction).toHaveBeenCalledTimes(1)
    expect(writtenSets()[0]).toMatchObject({ weight: 225, reps: 8 })
  })
})

type SaveResult = { success: true; log: { id: number; sets: Record<string, unknown>[] } }

type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void }

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((settled) => {
    resolve = settled
  })
  return { promise, resolve }
}

const RELEASED_WRITE: SaveResult = {
  success: true,
  log: { id: 1, sets: [{ id: 'line-1', weight: 225, reps: 8, count: 3 }] },
}

// CLEAR TODAY promises to be the last write of the day. The scheduler can only
// cancel a save still sitting in its pending map, so the one whose five-second
// timer has already fired is the page's alone to hold: forget it and the day the
// lifter just cleared is populated again, marker and all, after the page has
// already announced the day clear.
describe('Today page clear-today race', () => {
  let events: string[]

  beforeEach(() => {
    vi.clearAllMocks()
    events = []

    mocks.getTodayExercisesAction.mockResolvedValue({
      success: true,
      exercises: [{ exerciseId: EXERCISE_ID, exerciseName: EXERCISE_NAME, lastLog: null }],
    })
    mocks.getTodayWorkoutsAction.mockResolvedValue({ success: true, workouts: {}, logIds: {} })
    mocks.copyTodaySessionsAction.mockResolvedValue({ success: true })
    mocks.clearTodayAction.mockImplementation(async () => {
      events.push('clear-committed')
      return { success: true, deletedCount: 1 }
    })

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  // The page reads its commander out of context, so the real provider hands it
  // one and nothing inside the page is substituted.
  async function openUnderCommander(): Promise<void> {
    await act(async () => {
      render(
        createElement(CommanderProvider, {
          userId: USER_ID,
          children: createElement(TodayPage),
        }),
      )
    })
    await advance(0)

    expect(fieldOf(`Set count for ${EXERCISE_NAME}`)).toBeTruthy()
  }

  // A complete draft — weight, reps and set count — so the save is not refused by
  // the incomplete-draft branch, then the full window so the timer hands the write
  // to the page and the scheduler forgets it. The write stays outstanding.
  async function releaseASaveFromTheTimer(): Promise<Deferred<SaveResult>> {
    const save = deferred<SaveResult>()
    mocks.logWorkoutAction.mockImplementation(async () => {
      const result = await save.promise
      events.push('write-landed')
      return result
    })

    await openUnderCommander()
    typeBurst()
    await advance(CONTRACT_WINDOW_MS)

    expect(mocks.logWorkoutAction).toHaveBeenCalledTimes(1)
    expect(mocks.logWorkoutAction.mock.calls[0][3]).toMatchObject([
      { weight: 225, reps: 8, count: 3 },
    ])

    return save
  }

  async function pressClearToday(): Promise<void> {
    const button = document.getElementById('clear-today-button')
    expect(button).toBeTruthy()

    await act(async () => {
      fireEvent.click(button as HTMLElement)
    })
  }

  it('withholds the clear until the save the timer already released has landed', async () => {
    const save = await releaseASaveFromTheTimer()

    await pressClearToday()

    expect(mocks.clearTodayAction).not.toHaveBeenCalled()

    save.resolve(RELEASED_WRITE)
    await advance(0)

    expect(events).toEqual(['write-landed', 'clear-committed'])
    expect(mocks.clearTodayAction).toHaveBeenCalledTimes(1)
    expect(mocks.clearTodayAction.mock.calls[0][0]).toBe(USER_ID)
  })

  it('leaves the day clear on screen when that save lands mid-press', async () => {
    const save = await releaseASaveFromTheTimer()

    await pressClearToday()

    save.resolve(RELEASED_WRITE)
    await advance(0)

    expect(document.getElementById('clear-today-announcement')?.textContent).toBe(
      'Cleared 1 session for today.',
    )
    expect(
      screen.queryByRole('textbox', { name: `Weight in pounds for ${EXERCISE_NAME}` }),
    ).toBeNull()
  })
})
