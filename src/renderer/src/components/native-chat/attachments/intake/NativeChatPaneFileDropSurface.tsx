import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import { Check, Paperclip } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { toast } from 'sonner'
import {
  createOsFileDropSequence,
  useOsFileDropOwner
} from '@/lib/files/drop/use-os-file-drop-owner'
import { getNativeFileDropRejectionMessage } from '@/lib/files/drop/native-file-drop-rejection-message'
import {
  makeNativeChatPaneFileDropHandlers,
  type NativeChatPaneDropClaim,
  type CapturedNativeChatDrop
} from './native-chat-pane-file-drop'

/** Read the mounted composer’s claim at event time so guard changes apply to the current drag. */
export type NativeChatPaneDropRegistration = {
  getClaim: () => NativeChatPaneDropClaim
  destinationKey: string
  focusScopeKey?: string
}

type RegisterPaneDropClaim = ((registration: NativeChatPaneDropRegistration) => () => void) & {
  clearHover?: () => void
}

const NativeChatPaneFileDropContext = createContext<RegisterPaneDropClaim | null>(null)

/** Publish the composer’s claim so the whole pane accepts its file drops. */
export function useNativeChatPaneFileDropClaim(claim: NativeChatPaneDropClaim): void {
  const register = useContext(NativeChatPaneFileDropContext)
  const claimRef = useRef(claim)
  useLayoutEffect(() => {
    claimRef.current = claim
  })
  useLayoutEffect(() => {
    if (claim.disabled) {
      register?.clearHover?.()
    }
  }, [claim.disabled, register])
  const { destinationKey, focusScopeKey } = claim
  const registration = useMemo<NativeChatPaneDropRegistration>(
    () => ({ getClaim: () => claimRef.current, destinationKey, focusScopeKey }),
    [destinationKey, focusScopeKey]
  )
  // A guard transition ends the current hover before the next paint.
  useLayoutEffect(() => register?.(registration), [register, registration])
}

export function NativeChatPaneFileDropSurface({
  className,
  children
}: {
  className: string
  children: React.ReactNode
}): React.JSX.Element {
  const [registrations, setRegistrations] = useState<NativeChatPaneDropRegistration[]>([])
  const [activeScope, setActiveScope] = useState<string | null>(null)
  const registration =
    registrations.find((entry) => entry.focusScopeKey === activeScope) ??
    registrations.find((entry) => !entry.focusScopeKey?.startsWith('queued-edit:')) ??
    registrations[0] ??
    null
  const claimForTarget = useCallback(
    (target: EventTarget | null): NativeChatPaneDropClaim | null => {
      const scope =
        target instanceof Element
          ? target.closest<HTMLElement>('[data-native-chat-composer-scope]')?.dataset
              .nativeChatComposerScope
          : undefined
      return (
        (scope
          ? registrations.find((entry) => entry.focusScopeKey === scope)
          : registration
        )?.getClaim() ?? null
      )
    },
    [registration, registrations]
  )
  const [isDragActive, setIsDragActive] = useState(false)
  const [dropAcceptedKey, setDropAcceptedKey] = useState(0)
  const dropFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const ownerRef = useRef<HTMLElement | null>(null)
  useEffect(
    () => () => {
      if (dropFeedbackTimerRef.current !== null) {
        clearTimeout(dropFeedbackTimerRef.current)
      }
    },
    []
  )
  const [sequence] = useState(createOsFileDropSequence)
  const attachOwner = useOsFileDropOwner<CapturedNativeChatDrop | undefined>(ownerRef, {
    consumer: (destination) => destination?.preparationConsumer ?? 'agent',
    // A paired server's chat uploads the bytes; any other owner refuses with a notice.
    acceptsBrowserFiles: true,
    sequence,
    canAccept: (event) => {
      const claim = claimForTarget(event.target)
      return Boolean(claim && !claim.disabled)
    },
    captureDestination: (event) => claimForTarget(event.target)?.captureExternalDrop(),
    onDrop: async (prepared, { destination }) => {
      setIsDragActive(false)
      for (const failure of prepared.failures) {
        const message = getNativeFileDropRejectionMessage(failure)
        toast.error(message.title, { description: message.description })
      }
      await destination?.(prepared.paths)
      if (prepared.paths.length > 0 && prepared.failures.length === 0) {
        if (dropFeedbackTimerRef.current !== null) {
          clearTimeout(dropFeedbackTimerRef.current)
        }
        setDropAcceptedKey((key) => key + 1)
        dropFeedbackTimerRef.current = setTimeout(() => {
          dropFeedbackTimerRef.current = null
          setDropAcceptedKey(0)
        }, 680)
      }
    }
  })
  const register = useMemo<RegisterPaneDropClaim>(
    () =>
      Object.assign(
        (next: NativeChatPaneDropRegistration) => {
          setRegistrations((current) => [...current, next])
          return () => {
            setRegistrations((current) => current.filter((entry) => entry !== next))
            setIsDragActive(false)
          }
        },
        { clearHover: () => setIsDragActive(false) }
      ),
    []
  )
  const handlers = useMemo(
    () =>
      makeNativeChatPaneFileDropHandlers({
        getClaim: (event) => claimForTarget(event.target ?? null),
        setDragActive: setIsDragActive
      }),
    [claimForTarget]
  )
  // End hover even when the gesture finishes outside this pane.
  useLayoutEffect(() => {
    if (!registration) {
      return
    }
    const clear = (): void => setIsDragActive(false)
    document.addEventListener('drop', clear, true)
    document.addEventListener('dragend', clear, true)
    return () => {
      document.removeEventListener('drop', clear, true)
      document.removeEventListener('dragend', clear, true)
    }
  }, [registration])

  return (
    <NativeChatPaneFileDropContext.Provider value={register}>
      <div
        className={className}
        ref={attachOwner}
        {...handlers}
        onFocusCapture={(event) => {
          const field = event.target.closest<HTMLElement>('[data-native-chat-composer-scope]')
          if (field) {
            setActiveScope(field.dataset.nativeChatComposerScope ?? null)
          }
        }}
        onPointerDownCapture={(event) => {
          const field =
            event.target instanceof Element
              ? event.target.closest<HTMLElement>('[data-native-chat-composer-scope]')
              : null
          if (field) {
            setActiveScope(field.dataset.nativeChatComposerScope ?? null)
          }
        }}
      >
        {children}
        {isDragActive ? <NativeChatPaneFileDropOverlay /> : null}
        {!isDragActive && dropAcceptedKey > 0 ? (
          <div
            key={dropAcceptedKey}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center"
          >
            <span className="orca-drop-confirm-pop flex size-11 items-center justify-center rounded-full border border-status-success-border bg-card/95 text-status-success shadow-floating backdrop-blur-sm">
              <Check className="size-5" />
            </span>
          </div>
        ) : null}
      </div>
    </NativeChatPaneFileDropContext.Provider>
  )
}

export function NativeChatPaneFileDropOverlay({
  queuedMessage = false
}: {
  queuedMessage?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div
      data-native-chat-drop-overlay="true"
      className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-chat-canvas/80 backdrop-blur-[2px]"
    >
      <div className="orca-drop-card-enter orca-drop-border-pulse flex flex-col items-center gap-1 rounded-xl border border-dashed border-primary/55 bg-card px-8 py-5 text-center shadow-floating">
        <span className="orca-drop-badge-float mb-1 flex size-9 items-center justify-center rounded-full bg-primary/12 text-primary">
          <Paperclip className="size-4.5" />
        </span>
        <span className="text-sm font-medium">
          {queuedMessage
            ? t('components.native-chat.drop.messageTitle', 'Drop to attach to this message')
            : t('components.native-chat.drop.title', 'Drop to attach to this chat')}
        </span>
        <span className="text-xs text-muted-foreground">
          {t(
            'components.native-chat.drop.subtitle',
            'Files are added to your message as paths the agent can read.'
          )}
        </span>
      </div>
    </div>
  )
}
