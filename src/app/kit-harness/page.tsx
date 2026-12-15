'use client'

import { useState } from 'react'
import Surface from '@/components/ui/surface'
import Button from '@/components/ui/button'
import TextField from '@/components/ui/text-field'
import SelectField from '@/components/ui/select-field'
import Badge from '@/components/ui/badge'
import EmptyState from '@/components/ui/empty-state'
import ErrorState from '@/components/ui/error-state'
import SetRow from '@/components/ui/set-row'
import Modal from '@/components/ui/modal'

export default function KitHarnessPage() {
  const [labelledOpen, setLabelledOpen] = useState(false)
  const [plainOpen, setPlainOpen] = useState(false)
  const [editable, setEditable] = useState(true)
  const [weight, setWeight] = useState('45')
  const [granularity, setGranularity] = useState('session')
  const [disabledClicks, setDisabledClicks] = useState(0)

  return (
    <div className="flex flex-col gap-6 p-6">
      <section id="kit-surface-slot">
        <Surface tone="container">
          <p>Surface</p>
        </Surface>
      </section>

      <Button id="kit-button" onClick={() => {}}>
        Deploy
      </Button>

      <TextField
        id="kit-text-field"
        label="LB:"
        value={weight}
        onChange={setWeight}
        ariaLabel="Harness weight"
      />

      <SelectField
        id="kit-select"
        value={granularity}
        onChange={setGranularity}
        options={[
          { value: 'session', label: 'SESSION' },
          { value: 'week', label: 'WEEK' },
        ]}
        ariaLabel="Harness granularity"
      />
      <p id="kit-select-readout">{granularity}</p>

      <Badge id="kit-badge">MON</Badge>

      <EmptyState
        id="kit-empty-state"
        icon="fitness_center"
        headline="NO ASSETS"
        subline="Create an exercise to deploy it"
      />

      <ErrorState id="kit-error-state">Something failed</ErrorState>

      <SetRow
        id="kit-set-row"
        editable={editable}
        values={{ count: '1', weight: '45', reps: '5' }}
        exerciseName="Bench Press"
        onFieldChange={() => {}}
        onRemove={() => {}}
      />

      <Button id="kit-toggle-editable" onClick={() => setEditable((value) => !value)}>
        Toggle editable
      </Button>

      <Button id="kit-disabled-button" disabled onClick={() => setDisabledClicks((n) => n + 1)}>
        Locked
      </Button>
      <p id="kit-disabled-clicks">{disabledClicks}</p>

      <Button id="kit-open-labelled" onClick={() => setLabelledOpen(true)}>
        Open labelled
      </Button>
      <Button id="kit-open-plain" onClick={() => setPlainOpen(true)}>
        Open plain
      </Button>

      <Modal
        id="kit-modal-labelled"
        open={labelledOpen}
        onClose={() => setLabelledOpen(false)}
        label="Harness Modal"
        panelClassName="max-w-md max-h-[200px] overflow-y-auto"
      >
        <h2>Panel content</h2>
        <p id="kit-modal-static-text">A plain paragraph that cannot take focus</p>
        <Button id="kit-modal-inner-button" onClick={() => {}}>
          Inside
        </Button>
        {Array.from({ length: 20 }, (_, index) => (
          <p key={index}>Row {index}</p>
        ))}
      </Modal>

      <Modal id="kit-modal-plain" open={plainOpen} onClose={() => setPlainOpen(false)}>
        <p>Plain panel</p>
      </Modal>
    </div>
  )
}