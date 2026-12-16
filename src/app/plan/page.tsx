"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import {
  assignExerciseAction,
  removeAssignmentAction,
  getUserRoutineAction,
} from "@/features/routine/routine-server-actions";
import {
  listExercisesAction,
  createExerciseAction,
} from "@/features/exercise/exercise-server-actions";
import type { RoutineAssignment } from "@/features/routine/routine-entity";
import { numberToDayOfWeek, DAY_NAMES } from "@/features/routine/routine-entity";
import { getAssignmentsForDay, getDayLabel, isDaySelected } from './utils'
import { useLoading } from '@/components/loading-context'
import { useCommanderId } from '@/components/commander-context'
import Button from '@/components/ui/button'
import Surface from '@/components/ui/surface'
import Modal from '@/components/ui/modal'
import ErrorState from '@/components/ui/error-state'
import TextField from '@/components/ui/text-field'
import SelectField from '@/components/ui/select-field'

const DAYS = DAY_NAMES;

interface ExerciseOption {
  id: number;
  name: string;
}

type ModalMode = "select" | "new";

export default function PlanPage() {
  const router = useRouter();
  const userId = useCommanderId();
  const [selectedDay, setSelectedDay] = useState<number>(
    () => (new Date().getDay() + 6) % 7,
  );
  const [showModal, setShowModal] = useState(false);
  const [modalMode, setModalMode] = useState<ModalMode>("select");
  const [routine, setRoutine] = useState<Record<
    string,
    RoutineAssignment[]
  > | null>(null);
  const [exercises, setExercises] = useState<ExerciseOption[]>([]);
  const [selectedExerciseId, setSelectedExerciseId] = useState<number | null>(
    null,
  );
  const [newExerciseName, setNewExerciseName] = useState("");
  const [creatingExercise, setCreatingExercise] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const isSubmitting = useRef(false);

  useEffect(() => {
    if (userId === null) {
      router.push("/");
    }
  }, [router, userId]);

  const { start, end } = useLoading()
  const loadData = useCallback(async () => {
    start('plan')
    setLoading(true)
    if (userId === null) {
      setLoading(false);
      return false;
    }

    const [routineResult, exercisesResult] = await Promise.all([
      getUserRoutineAction(userId),
      listExercisesAction(),
    ]);

    if (routineResult.success && routineResult.routine) {
      setRoutine(routineResult.routine);
    } else {
      setError(routineResult.error ?? "Failed to load routine");
    }

    if (exercisesResult.success && exercisesResult.exercises) {
      setExercises(
        exercisesResult.exercises.map((ex) => ({
          id: ex.id.value,
          name: ex.name,
        })),
      );
    }

    setLoading(false)
    end('plan')
    return true
  }, [start, end, userId])

  useEffect(() => {
    loadData();
    return () => {
      end('plan');
    };
  }, [loadData, end]);

  // Task 1: Filter exercises to exclude already-assigned ones for the selected day
  const assignedExerciseIds = useMemo(() => {
    if (!routine) return new Set<number>();
    const assignments = getAssignmentsForDay(routine, selectedDay);
    return new Set(assignments.map((a) => a.exerciseId));
  }, [routine, selectedDay]);

  const availableExercises = useMemo(() => {
    return exercises.filter((ex) => !assignedExerciseIds.has(ex.id));
  }, [exercises, assignedExerciseIds]);

  async function handleModalAddExercise() {
    if (isSubmitting.current) return;
    if (selectedExerciseId === null) return;

    if (userId === null) return;

    isSubmitting.current = true;
    const result = await assignExerciseAction(
      userId,
      selectedExerciseId,
      numberToDayOfWeek(selectedDay),
    );
    isSubmitting.current = false;

    // selectedDay is always set when a day is clicked (no toggle mode)
    // so selectedDay is the correct assignment target
    if (result.success && result.assignment) {
      const refreshed = await loadData();
      if (!refreshed) {
        setError(
          "Exercise assigned but failed to refresh data. Please try again.",
        );
      } else {
        setShowModal(false);
        setSelectedExerciseId(null);
        setError(null);
      }
    } else {
      setError(result.error ?? "Failed to add exercise");
    }
  }

  // Task 3: New exercise form handler
  async function handleCreateExercise() {
    if (!newExerciseName.trim()) return;
    if (isSubmitting.current) return;
    setError(null);

    if (userId === null) return;

    isSubmitting.current = true;
    setCreatingExercise(true);
    const result = await createExerciseAction(newExerciseName.trim(), userId);
    if (result.success && result.exercise) {
      // Auto-assign to selected day
      const assignResult = await assignExerciseAction(
        userId,
        result.exercise.id.value,
        numberToDayOfWeek(selectedDay),
      );
      if (assignResult.success) {
        const refreshed = await loadData();
        if (!refreshed) {
          setError(
            "Exercise created but failed to refresh data. Please try again.",
          );
        } else {
          setNewExerciseName("");
          setShowModal(false);
        }
      } else {
        setError(assignResult.error ?? "Failed to assign exercise");
      }
    } else {
      setError(result.error ?? "Failed to create exercise");
    }
    setCreatingExercise(false);
    isSubmitting.current = false;
  }

  async function handleRemoveExercise(assignmentId: number) {
    if (userId === null) return;
    const result = await removeAssignmentAction(userId, assignmentId);
    if (result.success) {
      await loadData();
    } else {
      setError(result.error ?? "Failed to remove exercise");
    }
  }

  function handleDayClick(dayIndex: number) {
    // Always just select the day — no toggle between viewing/adding modes
    setSelectedDay(dayIndex);
  }

  function handleModalClose() {
    setShowModal(false);
    setSelectedExerciseId(null);
    setNewExerciseName("");
    setError(null);
  }

  function handleAddExistingClick() {
    setSelectedExerciseId(null);
    setNewExerciseName('');
    setError(null);
    // Task 2: Default to 'select' mode; if no exercises available, default to 'new'
    if (availableExercises.length > 0) {
      setModalMode("select");
    } else {
      setModalMode("new");
    }
    setShowModal(true);
  }

  const assignments = getAssignmentsForDay(routine, selectedDay)

  return (
    <>
      <main
        id="plan-page"
        className="mx-auto flex w-full flex-col items-center px-6 pt-[24px] pb-[24px]"
      >
        {/* Hero Header */}
        <section
          id="plan-header"
          className="mb-6 flex flex-wrap items-start justify-between pt-md"
        >
          <h1 className="font-headline-xl text-headline-xl font-black uppercase text-on-surface">
            MY BATTLE PLAN
          </h1>
        </section>

        {/* Error */}
        {error && (
          <div
            id="plan-error"
            className="mb-4 w-full border-2 border-error bg-error-container p-3"
          >
            <p className="font-label-bold text-label-bold text-error">
              {error}
            </p>
          </div>
        )}

        {/* Unified workspace: day selector + exercise display */}
        <div id="plan-workspace" className="mx-auto w-full max-w-3xl">
          {/* Day Selector */}
          <section id="plan-day-selector" className="mb-6 flex flex-wrap gap-2">
            {DAYS.map((_, dayIndex) => {
              const selected = isDaySelected(selectedDay, dayIndex);
              return (
                <Button
                  key={DAYS[dayIndex]}
                  variant={selected ? "action" : "secondary"}
                  onClick={() => handleDayClick(dayIndex)}
                >
                  {getDayLabel(dayIndex)}
                </Button>
              );
            })}
          </section>

          {/* Exercise Display — Selected Day Only */}
          {isDaySelected(selectedDay, selectedDay) && (
            <section id="plan-current-assets" className="mb-6 space-y-3">
              <div className="flex items-center gap-1">
                <span
                  className="material-symbols-outlined text-primary"
                  style={{ fontVariationSettings: "'FILL' 1" }}
                >
                  emoji_events
                </span>
                <h3 className="font-headline-md text-headline-md uppercase">
                  CURRENT ASSETS
                </h3>
              </div>

              {assignments.length > 0 ? (
                <div id="plan-assignment-list" className="w-full space-y-3">
                  {assignments.map((a, idx) => (
                    <div
                      key={a.id.value}
                      id={`assignment-card-${a.id.value}`}
                      className="relative w-full overflow-hidden"
                    >
                      <Surface tone="container">
                        <div className="flex justify-between items-start py-3 px-4">
                          <div
                            className={`absolute top-1 bottom-1 left-1 w-2 ${idx % 2 === 0 ? "bg-primary" : "bg-secondary"}`}
                          />
                          <div className="pl-2 flex flex-1 flex-col">
                            <p className="font-label-mono text-label-mono text-on-surface-variant uppercase">
                              EXERCISE
                            </p>
                            <h4 className="break-words flex-1 font-headline-md text-headline-md leading-none">
                              {exercises.find((ex) => ex.id === a.exerciseId)
                                ?.name ?? "UNKNOWN EXERCISE"}
                            </h4>
                          </div>
                          <Button
                            variant="icon"
                            size="sm"
                            onClick={() => handleRemoveExercise(a.id.value)}
                            ariaLabel="close"
                          >
                            <span className="material-symbols-outlined">
                              close
                            </span>
                          </Button>
                        </div>
                      </Surface>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="w-full opacity-40 grayscale border-2 border-on-surface p-xl flex flex-col items-center text-center gap-3">
                  <span className="material-symbols-outlined text-[64px]">
                    block
                  </span>
                  <p className="font-headline-md text-headline-md uppercase leading-tight">
                    NO ASSIGNMENTS — DEPLOY EXERCISES TO BEGIN YOUR CAMPAIGN
                  </p>
                </div>
              )}
            </section>
          )}

          {/* Add Exercise button — opens modal in select mode */}
          {isDaySelected(selectedDay, selectedDay) && (
            <div className="mt-4 flex justify-center">
              <Button onClick={handleAddExistingClick}>ADD EXERCISE</Button>
            </div>
          )}
        </div>

        <Modal
          id="plan-modal"
          panelId="add-existing-exercise-modal"
          open={showModal}
          onClose={handleModalClose}
          label={
            modalMode === "select" ? "Assign exercise" : "Create new exercise"
          }
          panelClassName="max-w-md sm:max-w-sm flex flex-col bg-surface-container-high"
        >
          {modalMode === "select" ? (
            <>
              <div className="mb-4 flex items-center justify-between">
                <h3 className="font-headline-md text-headline-md font-black uppercase text-on-surface">
                  ASSIGN EXERCISE
                </h3>
                <Button
                  variant="icon"
                  onClick={() => setModalMode("new")}
                  ariaLabel="Create new exercise"
                >
                  <span className="material-symbols-outlined">add</span>
                </Button>
              </div>

              {error && (
                <div className="mb-3">
                  <ErrorState>{error}</ErrorState>
                </div>
              )}

              <label className="mb-1 block font-label-bold text-label-bold uppercase">
                SELECT EXERCISE
              </label>
              <div className="mb-4">
                <SelectField
                  value={String(selectedExerciseId ?? "")}
                  onChange={(value) =>
                    setSelectedExerciseId(value ? parseInt(value, 10) : null)
                  }
                  options={availableExercises.map((ex) => ({
                    value: String(ex.id),
                    label: ex.name,
                  }))}
                  placeholder={
                    availableExercises.length === 0
                      ? "NO EXERCISES AVAILABLE"
                      : "CHOOSE DRILL..."
                  }
                  placeholderDisabled={availableExercises.length === 0}
                />
              </div>

              {availableExercises.length === 0 && (
                <p className="mb-3 text-center text-sm opacity-60">
                  All exercises are already assigned to this day.
                </p>
              )}

              <Button
                onClick={handleModalAddExercise}
                disabled={selectedExerciseId === null}
              >
                ASSIGN
              </Button>

              <div className="mt-3 grid">
                <Button variant="secondary" onClick={handleModalClose}>
                  CANCEL
                </Button>
              </div>
            </>
          ) : (
            <>
              <div className="mb-4 flex items-center justify-between">
                <h3 className="font-headline-md text-headline-md font-black uppercase text-on-surface">
                  NEW EXERCISE
                </h3>
                <Button
                  variant="icon"
                  onClick={() => setModalMode("select")}
                  ariaLabel="Select existing exercise"
                >
                  <span className="material-symbols-outlined">arrow_back</span>
                </Button>
              </div>

              {error && (
                <div className="mb-3">
                  <ErrorState>{error}</ErrorState>
                </div>
              )}

              <div className="mb-4">
                <TextField
                  label="EXERCISE NAME"
                  value={newExerciseName}
                  onChange={setNewExerciseName}
                  ariaLabel="Exercise name"
                  placeholder="Enter exercise name..."
                  autoFocus
                />
              </div>

              <Button
                onClick={handleCreateExercise}
                disabled={!newExerciseName.trim() || creatingExercise}
              >
                {creatingExercise ? "..." : "ADD"}
              </Button>

              <div className="mt-3 grid">
                <Button variant="secondary" onClick={handleModalClose}>
                  CANCEL
                </Button>
              </div>
            </>
          )}
        </Modal>
      </main>
    </>
  );
}
