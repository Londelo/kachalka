import type { WorkoutLog, WorkoutSet } from '@/features/workout/types'

export interface WorkoutRepository {
  findById(id: number): WorkoutLog | undefined
  findByDateAndExercise(userId: number, date: string, exerciseId: number): WorkoutLog | undefined
  findByDate(userId: number, date: string): WorkoutLog[]
  findAllByUser(userId: number): WorkoutLog[]
  create(log: Omit<WorkoutLog, 'id' | 'createdAt' | 'updatedAt'>): WorkoutLog
  update(id: number, sets: WorkoutSet[]): WorkoutLog | undefined
  delete(id: number): void
  findByDayOfWeek(userId: number, dayOfWeek: number): { exerciseId: number; exerciseName: string; lastLog?: WorkoutLog }[]
  findLatestForExercise(userId: number, exerciseId: number): WorkoutLog | undefined
  findMostRecentSameWeekdayBefore(
    userId: number,
    exerciseId: number,
    beforeDate: string,
    weekday: number,
  ): WorkoutLog | undefined
  findHistoryByDate(userId: number): {
    date: string
    logs: {
      id: number
      exerciseId: number
      exerciseName: string
      sets: WorkoutSet[]
      volume: number
    }[]
  }[]
}
