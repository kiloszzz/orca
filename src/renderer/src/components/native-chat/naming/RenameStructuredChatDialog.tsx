import React, { useRef, useState, useSyncExternalStore } from 'react'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useTranslate } from '@/i18n/use-translate'
import { isImeCompositionKeyDown } from '@/lib/text-input/ime/ime-composition-keyboard-event'
import { renameOrcaChat } from '@/lib/agent-session/chat-renaming/orca-chat-rename'
import {
  clearOrcaChatRenameRequest,
  getOrcaChatRenameRequest,
  subscribeOrcaChatRenameRequest
} from '@/lib/agent-session/chat-renaming/orca-chat-rename-dialog-store'

type RenameStructuredChatDialogProps = {
  open: boolean
  currentName: string
  onOpenChange: (open: boolean) => void
  onSubmit: (name: string) => Promise<boolean>
}

async function submitRenameDialog(
  onSubmit: (name: string) => Promise<boolean>,
  value: string,
  onOpenChange: (open: boolean) => void,
  setSubmitting: (submitting: boolean) => void
): Promise<void> {
  setSubmitting(true)
  try {
    const saved = await onSubmit(value)
    if (saved) {
      onOpenChange(false)
    }
  } finally {
    setSubmitting(false)
  }
}

export function RenameStructuredChatDialog({
  open,
  currentName,
  onOpenChange,
  onSubmit
}: RenameStructuredChatDialogProps): React.JSX.Element {
  const t = useTranslate()
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [value, setValue] = useState(currentName)
  const [submitting, setSubmitting] = useState(false)

  // Seed the latest saved title whenever the dialog opens for a row.
  const [seededFor, setSeededFor] = useState({ open, currentName })
  if (seededFor.open !== open || seededFor.currentName !== currentName) {
    setSeededFor({ open, currentName })
    if (open) {
      setValue(currentName)
      setSubmitting(false)
    }
  }

  const handleSubmit = async (): Promise<void> => {
    if (submitting) {
      return
    }
    await submitRenameDialog(onSubmit, value, onOpenChange, setSubmitting)
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !submitting && onOpenChange(next)}>
      <DialogContent
        className="sm:max-w-md"
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          // Defer one frame so a closing ContextMenu or DropdownMenu cannot steal focus back.
          requestAnimationFrame(() => {
            const input = inputRef.current
            if (input) {
              input.focus()
              input.select()
            }
          })
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('chats.rename.title', 'Rename chat')}</DialogTitle>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="structured-chat-rename-input">
            {t('chats.rename.nameLabel', 'Chat name')}
          </Label>
          <Input
            id="structured-chat-rename-input"
            ref={inputRef}
            value={value}
            disabled={submitting}
            placeholder={t('chats.rename.placeholder', 'Enter a name for this chat')}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !isImeCompositionKeyDown(event)) {
                event.preventDefault()
                void handleSubmit()
              }
            }}
          />
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={submitting}
            onClick={() => onOpenChange(false)}
          >
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button
            type="button"
            disabled={submitting || value.trim().length === 0}
            onClick={() => void handleSubmit()}
          >
            {t('chats.rename.save', 'Save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Single app-level host for chat rename requests from sidebar rows and Session History. */
export function OrcaChatRenameDialogHost(): React.JSX.Element | null {
  const request = useSyncExternalStore(
    subscribeOrcaChatRenameRequest,
    getOrcaChatRenameRequest,
    () => null
  )
  if (!request) {
    return null
  }
  return (
    <RenameStructuredChatDialog
      open
      currentName={request.target.currentName}
      onOpenChange={(open) => {
        if (!open) {
          clearOrcaChatRenameRequest()
        }
      }}
      onSubmit={async (name) => {
        const saved = await renameOrcaChat(request.target, name)
        if (saved) {
          request.onRenamed?.(name)
        }
        return saved
      }}
    />
  )
}
