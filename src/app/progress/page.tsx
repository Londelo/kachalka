'use client'

import { useState, useEffect } from 'react'
import { useLoading } from '@/components/loading-context'
import { useCommanderId } from '@/components/commander-context'
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts'
import {
  getExercisesWithLogsAction,
  getExerciseChartData,
  getAllExerciseChartData,
} from '@/features/chart/chart-server-actions'
import type { ChartDataPoint, RangeFilter, TimeGranularity } from '@/features/chart/chart-entity'
import Button from '@/components/ui/button'
import SelectField from '@/components/ui/select-field'
import EmptyState from '@/components/ui/empty-state'
import { calcExerciseMetrics } from './utils'
import ProgressTooltip from './progress-tooltip'

function toBars(chartData: ChartDataPoint[] | null): ChartDataPoint[] {
  return chartData ?? []
}

function formatDate(dateStr: string): string {
  const d = new Date(dateStr + 'T00:00:00')
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

function formatFullDate(dateStr: string): string {
  const d = new Date(dateStr + 'T00:00:00')
  const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']
  const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
  return `${DAYS[d.getDay()]}, ${String(d.getDate()).padStart(2, '0')} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`
}

export default function ProgressPage() {
  const userId = useCommanderId()
  const [exercises, setExercises] = useState<{ id: number; name: string }[]>([])
  const [selectedExerciseId, setSelectedExerciseId] = useState<number | null>(null)
  const [selectedExerciseName, setSelectedExerciseName] = useState<string>('')
  const [range, setRange] = useState<RangeFilter>('6M')
  const [granularity, setGranularity] = useState<TimeGranularity>('month')
  const [dataPoints, setDataPoints] = useState<ChartDataPoint[]>([])
  const [loading, setLoading] = useState(true)
  const [selectedBar, setSelectedBar] = useState<ChartDataPoint | null>(null)

  const { start, end } = useLoading()

  useEffect(() => {
    start('progress')
    let cancelled = false
    async function loadData() {
      if (userId === null) {
        if (!cancelled) {
          setLoading(false)
          end('progress')
        }
        return
      }

      try {
        if (!selectedExerciseId) {
          const chartData = await getAllExerciseChartData(userId, range, granularity)
          if (!cancelled) {
            setDataPoints(toBars(chartData))
            setLoading(false)
            end('progress')
          }
        } else {
          const chartData = await getExerciseChartData(userId, selectedExerciseId, range, granularity)
          if (!cancelled) {
            setDataPoints(toBars(chartData))
            setLoading(false)
            end('progress')
          }
        }
      } catch (error) {
        console.error('[progress] failed to load chart data:', error)
        if (!cancelled) {
          setDataPoints([])
          setLoading(false)
          end('progress')
        }
      }
    }
    loadData()
    return () => {
      cancelled = true
      end('progress')
    }
  }, [selectedExerciseId, range, granularity, start, end, userId])

  useEffect(() => {
    let cancelled = false
    async function loadExercises() {
      if (userId === null) return

      try {
        const result = await getExercisesWithLogsAction(userId)
        if (!cancelled && result && Array.isArray(result)) {
          setExercises(result)
        }
      } catch (e) {
        console.error('[progress] failed to load exercises:', e)
      }
    }
    loadExercises()
    return () => {
      cancelled = true
    }
  }, [userId])

  function handleExerciseChange(val: string) {
    if (val === '') {
      setSelectedExerciseId(null)
      setSelectedExerciseName('')
      return
    }
    const id = parseInt(val, 10)
    const ex = exercises.find((x) => x.id === id)
    setSelectedExerciseId(id)
    setSelectedExerciseName(ex?.name ?? '')
  }

  const maxVolume = Math.max(...dataPoints.map((dp) => dp.volume), 1)

  return (
    <>
      <main id="progress-page" className="mx-auto flex w-full max-w-4xl flex-col items-center px-6 pt-[24px] pb-[24px]">
        {/* Header */}
        <section id="progress-header" className="space-y-xs pt-md">
          <h1 className="font-headline-xl text-headline-xl font-black italic uppercase text-on-surface">
            FORCE Progression
          </h1>
        </section>

        {/* Exercise Dropdown */}
        <div id="progress-exercise-selector" className="mt-md w-full space-y-4">
          <label className="font-label-bold text-label-bold uppercase block text-on-surface">
            SELECT EXERCISE
          </label>
          <SelectField
            value={selectedExerciseId === null ? '' : String(selectedExerciseId)}
            onChange={handleExerciseChange}
            placeholder="ALL EXERCISES"
            options={exercises.map((ex) => ({ value: String(ex.id), label: ex.name }))}
          />
        </div>

        {/* Time Range Pills */}
        <div id="progress-range-pills" className="mt-4 flex w-full gap-2 [&>button]:flex-1">
          {(['6M', '1Y', 'ALL'] as const).map((r) => (
            <Button
              key={r}
              variant={range === r ? 'action' : 'secondary'}
              onClick={() => setRange(r)}
            >
              {r}
            </Button>
          ))}
        </div>

        {/* Granularity Pills */}
        <div id="progress-granularity-pills" className="mt-2 flex w-full gap-2 [&>button]:flex-1">
          {(['session', 'week', 'month'] as const).map((g) => (
            <Button
              key={g}
              variant={granularity === g ? 'action' : 'secondary'}
              onClick={() => setGranularity(g)}
            >
              {g}
            </Button>
          ))}
        </div>

        {/* Empty State */}
        {!loading && dataPoints.length === 0 && (
          <div className="mt-8 w-full">
            <EmptyState
              id="progress-empty"
              icon="analytics"
              headline="NO DATA YET"
              subline="LOG WORKOUTS TO SEE PROGRESSION"
              boxTone="container-low"
              iconSize="sm"
              iconTone="variant"
              headlineFont="headline-md"
              sublineFont="label-bold"
              textTone="variant"
              sublineGap="tight"
            />
          </div>
        )}

        {/* Recharts Bar Chart */}
        {!loading && dataPoints.length > 0 && (
          <section id="progress-bar-chart" className="mt-6 w-full">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-primary" style={{ fontVariationSettings: "'FILL' 1" }}>
                show_chart
              </span>
              <h3 className="font-headline-md text-headline-md uppercase">
                VOLUME BY {granularity === 'session' ? 'SESSION' : granularity === 'week' ? 'WEEK' : 'MONTH'}
              </h3>
            </div>

            <div className="mt-4 h-[300px] w-full">
              <ResponsiveContainer>
                <BarChart data={dataPoints}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(27,29,14,0.2)" />
                  <XAxis
                    dataKey="date"
                    tick={{ fontSize: 12, fontFamily: 'inherit' }}
                    angle={-45}
                    textAnchor="end"
                    height={60}
                    tickFormatter={formatDate}
                  />
                  <YAxis
                    dataKey="volume"
                    tick={{ fontSize: 12, fontFamily: 'inherit' }}
                  />
                  <Bar
                    dataKey="volume"
                    className="text-primary"
                    fill="currentColor"
                    onClick={(data) => {
                      if (data && data.payload) {
                        setSelectedBar(data.payload)
                      }
                    }}
                  />
                  <Tooltip content={<ProgressTooltip />} cursor={false} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>
        )}

        {/* Detail Modal */}
        {selectedBar && (
          <div
            id="progress-detail-modal"
            className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50"
            onClickCapture={(e) => {
              if (e.target === e.currentTarget) {
                setSelectedBar(null)
              }
            }}
          >
            <div className="w-full max-w-lg border-4 border-on-surface bg-background p-6 neo-shadow-lg overflow-y-auto max-h-[90vh]">
              {/* Date header */}
              <div className="mb-4">
                <div className="mt-1 border-4 border-on-surface bg-primary px-2 py-0.5 neo-shadow inline-block">
                  <span className="font-label-bold text-label-bold uppercase text-on-primary">
                    {formatFullDate(selectedBar.date)}
                  </span>
                </div>
              </div>

              {/* Exercise rows */}
              <div className="mb-6 flex flex-col gap-2">
                {calcExerciseMetrics(selectedBar.exercises).map((ex) => (
                  <div
                    key={ex.name}
                    data-id="progress-exercise-row"
                    className="border-4 border-on-surface bg-surface-container p-3 neo-shadow"
                  >
                    <div data-id="progress-exercise-name" className="font-headline-sm font-black uppercase text-on-surface">
                      {ex.name}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 font-label-bold text-label-bold text-on-surface">
                      <span data-id="progress-exercise-sets">{ex.totalSets} sets</span>
                      <span className="text-secondary">·</span>
                      <span data-id="progress-exercise-reps">{ex.totalReps} reps</span>
                      <span className="text-secondary">·</span>
                      <span data-id="progress-exercise-volume">{ex.totalVolume.toLocaleString()} vol</span>
                      <span className="text-secondary">·</span>
                      <span data-id="progress-exercise-max" className="ml-auto text-primary">{ex.maxWeight} max lb</span>
                    </div>
                  </div>
                ))}
              </div>

              {/* Grand total footer */}
              <div className="border-t-4 border-on-surface pt-4 text-center">
                <p className="font-label-mono text-label-mono uppercase text-secondary">TOTAL VOLUME</p>
                <p data-id="progress-total-volume" className="font-headline-md text-headline-md font-black text-primary">
                  {selectedBar.volume.toLocaleString()}
                </p>
              </div>

              {/* Close button */}
              <button
                type="button"
                onClick={() => setSelectedBar(null)}
                className="mt-6 w-full border-4 border-on-surface bg-primary p-3 font-label-bold text-label-bold uppercase text-on-primary neo-shadow transition-all active-press"
              >
                CLOSE
              </button>
            </div>
          </div>
        )}
      </main>
    </>
  )
}
