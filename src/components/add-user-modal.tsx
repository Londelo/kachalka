'use client'

import { useEffect, useState } from 'react'
import { createUserAction } from '@/features/user/user-server-actions'
import Button from '@/components/ui/button'
import ErrorState from '@/components/ui/error-state'
import Modal from '@/components/ui/modal'
import TextField from '@/components/ui/text-field'

interface AddUserModalProps {
  open: boolean
  onClose: () => void
  onCreated?: (user: { id: { value: number }; name: string }) => Promise<void>
}

export default function AddUserModal({ open, onClose, onCreated }: AddUserModalProps) {
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)

  useEffect(() => {
    if (!open) return
    document.querySelector<HTMLInputElement>('#add-user-name-input')?.focus()
  }, [open])

  async function handleCreate() {
    if (!name.trim()) return

    setCreating(true)
    setError(null)

    const result = await createUserAction(name)

    if (result.success && result.user) {
      onClose()
      setName('')
      await onCreated?.({ id: result.user.id, name: result.user.name })
    } else {
      setError(result.error ?? 'Failed to create user')
    }

    setCreating(false)
  }

  return (
    <Modal
      id="add-user-modal-overlay"
      open={open}
      onClose={onClose}
      label="Create new commander"
      panelClassName="max-w-sm"
    >
      <div id="add-user-modal">
        <h3 className="mb-4 font-headline-md text-headline-md font-black uppercase text-on-surface">
          NEW COMMANDER
        </h3>

        {error && (
          <div className="mb-3">
            <ErrorState id="add-user-error">{error}</ErrorState>
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault()
            handleCreate()
          }}
          className="flex flex-col gap-3"
          id="add-user-form"
        >
          <TextField
            id="add-user-name-field"
            inputId="add-user-name-input"
            label="NAME:"
            value={name}
            onChange={(value) => setName(value.slice(0, 100))}
            ariaLabel="Commander name"
            placeholder="Commander name"
          />
          <Button type="submit" disabled={creating || !name.trim()} id="add-user-submit">
            {creating ? '...' : 'ADD COMMANDER'}
          </Button>
        </form>

        <div className="mt-3 flex flex-col">
          <Button variant="secondary" onClick={onClose} id="add-user-cancel">
            CANCEL
          </Button>
        </div>
      </div>
    </Modal>
  )
}