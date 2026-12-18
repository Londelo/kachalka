'use client'

import type { ChartDataPoint } from '@/features/chart/chart-entity'
import { calculateVolume } from '@/features/workout/workout-entity'
import Surface from '@/components/ui/surface'
import Badge from '@/components/ui/badge'
import { countTotalReps, countTotalSets } from './utils'

export type ProgressTooltipProps = {
  active?: boolean
  payload?: Array<{ payload: ChartDataPoint }>
  label?: string | number
}

export default function ProgressTooltip({ active, payload, label }: ProgressTooltipProps) {
  if (!active) return null

  const point = payload?.[0]?.payload
  if (!point) return null

  const totalSets = countTotalSets(point.sets)
  const totalReps = countTotalReps(point.sets)
  const totalVolume = calculateVolume(point.sets)
  const date = point.date ?? label ?? ''

  return (
    <div
      id="progress-tooltip"
      data-id="progress-tooltip"
      role="status"
      aria-live="off"
      className="pointer-events-none neo-shadow"
    >
      <Surface>
        <div className="p-3">
          <div className="mb-2">
            <Badge>
              <span data-id="progress-tooltip-date">{date}</span>
            </Badge>
          </div>

          <div className="flex flex-col gap-1 font-label-bold text-label-bold uppercase text-on-surface">
            <div className="flex items-center gap-2">
              <span className="text-on-surface-variant">Sets</span>
              <span data-id="progress-tooltip-sets" className="ml-auto">{totalSets} sets</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-on-surface-variant">Reps</span>
              <span data-id="progress-tooltip-reps" className="ml-auto">{totalReps} reps</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-on-surface-variant">Volume</span>
              <span data-id="progress-tooltip-volume" className="ml-auto text-primary">
                {totalVolume.toLocaleString()}
              </span>
            </div>
          </div>
        </div>
      </Surface>
    </div>
  )
}