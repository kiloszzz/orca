import { useCallback, useRef, useState } from 'react'
import { useNativeChatPaneLifetimeEffect } from '../../pane/ownership/native-chat-pane-lifetime'
import { Check, Copy } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { toCodeClipboardText } from '@/lib/clipboard/clipboard-line-endings'

/** Use Electron clipboard IPC for reliable copying in renderer contexts; show inline success without a toast. */
export function NativeChatCopyButton({
  text,
  label: copyLabel,
  platformLineEndings = false,
  className
}: {
  text: string
  /** What this button copies, when it is not the whole message. */
  label?: string
  platformLineEndings?: boolean
  className?: string
}): React.JSX.Element {
  const t = useTranslate()
  const [copied, setCopied] = useState(false)
  const resetTimerRef = useRef<number | null>(null)

  useNativeChatPaneLifetimeEffect(
    useCallback(() => {
      return () => {
        if (resetTimerRef.current !== null) {
          window.clearTimeout(resetTimerRef.current)
        }
      }
    }, [])
  )

  const handleCopy = useCallback(async () => {
    try {
      await window.api.ui.writeClipboardText(platformLineEndings ? toCodeClipboardText(text) : text)
      setCopied(true)
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current)
      }
      resetTimerRef.current = window.setTimeout(() => {
        resetTimerRef.current = null
        setCopied(false)
      }, 1500)
    } catch {
      /* best-effort: clipboard can reject when unfocused */
    }
  }, [platformLineEndings, text])

  const label = copied
    ? t('components.native-chat.copyMessage.copied', 'Copied')
    : (copyLabel ?? t('components.native-chat.copyMessage.copy', 'Copy message'))

  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label={label}
      title={label}
      className={cn(
        'relative flex size-6 shrink-0 items-center justify-center rounded-md text-chat-foreground-faint transition-[background-color,color,transform] duration-150 hover:bg-accent hover:text-accent-foreground active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none motion-reduce:active:scale-100',
        copied &&
          'bg-status-success/12 text-status-success hover:bg-status-success/15 hover:text-status-success',
        className
      )}
    >
      <Copy
        aria-hidden="true"
        className={cn(
          'size-3.5 transition-[transform,opacity,filter] duration-200 ease-[cubic-bezier(0.22,1.12,0.36,1)] motion-reduce:transition-none',
          copied ? 'scale-50 rotate-12 opacity-0 blur-[1px]' : 'scale-100 rotate-0 opacity-100'
        )}
      />
      <Check
        aria-hidden="true"
        className={cn(
          'absolute size-3.5 transition-[transform,opacity,filter] duration-200 ease-[cubic-bezier(0.22,1.12,0.36,1)] motion-reduce:transition-none',
          copied ? 'scale-100 rotate-0 opacity-100' : 'scale-50 -rotate-12 opacity-0 blur-[1px]'
        )}
      />
    </button>
  )
}
