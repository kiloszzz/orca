import { useEffect, useRef } from 'react'
import {
  AccessibilityInfo,
  Keyboard,
  Platform,
  Text,
  useWindowDimensions,
  View
} from 'react-native'
import { LockKeyhole } from 'lucide-react-native'
import { BottomDrawer } from '../../../../components/bottom-drawer/BottomDrawer'
import { ListGroup, LIST_LEADING_INSET, SectionHeader } from '../../../../components/list/ListGroup'
import { SheetHeader } from '../../../../components/nav-bar/SheetHeader'
import { getResponsiveLayoutMetrics } from '../../../../layout/responsive-layout-metrics'
import { colors } from '../../../../theme/mobile-theme'
import { useMobileColorScheme } from '../../../../theme/use-mobile-color-scheme'
import { translate } from '../../../../i18n/mobile-i18n'
import { useMobileTranslation } from '../../../../i18n/use-mobile-translation'
import { useMoreModelsShown } from './use-more-models-shown'
import {
  isReadOnlySessionOptionValue,
  sessionOptionDispatchUnconfirmed,
  type SessionOptionDescriptor,
  type SessionOptionValue
} from '../../../../../../src/shared/native-chat/input/native-chat-session-options'
import {
  nativeChatModelPillLabel,
  nativeChatOptionValuesLabel,
  nativeChatSessionOptionDisabledReason,
  nativeChatSessionOptionLabel
} from '../../../../../../src/shared/native-chat/input/session-options/native-chat-session-option-labels'
import { sayMobileNativeChatSessionOption as say } from './native-chat-session-option-copy'
import {
  mobileDeferredPermissionSummary,
  mobileSessionOptionSummaryValue
} from './mobile-native-chat-session-option-labels'
import {
  descriptorRowElements,
  SessionOptionCaption,
  SessionOptionSummaryRow,
  showsSessionOptionAsSwitch
} from './MobileNativeChatSessionOptionRows'
import { MobileNativeChatSessionOptionTriggerPills } from './MobileNativeChatSessionOptionTriggerPills'
import {
  SessionOptionSegments,
  showsSessionOptionAsSegments
} from './MobileNativeChatSessionOptionSegments'
import { sortNativeChatSessionOptions } from '../../../../../../src/shared/native-chat/input/session-options/native-chat-session-option-snapshot'
import { AGENT_CHAT_PERMISSION_MODE_OPTION_ID } from '../../../../../../src/shared/agent-launch/permissions/agent-chat-permission-mode-option-id'
import {
  permissionChoiceColor,
  permissionChoiceLeading,
  permissionModeIcon
} from './mobile-native-chat-permission-mode-icons'
import type { MobileNativeChatSessionOptionsController } from './use-mobile-native-chat-session-options'
import { sessionOptionPickerStyles as styles } from './mobile-native-chat-session-option-picker-styles'

export type MobileNativeChatPickerPresentation = { page: string | null; refocus: boolean }

export type MobileNativeChatSessionOptionPickersProps = {
  controller: MobileNativeChatSessionOptionsController
  // Mid-turn terminal model commands would interleave with agent output.
  isWorking: boolean
  // Block applies during composer send: the host’s body/Enter delay could submit the setting as prompt text.
  sendInFlight?: boolean
}

type PresentationProps = {
  presentation: MobileNativeChatPickerPresentation | null
  onNavigate: (page: string | null) => void
  onDrawerOpen: (page: string) => void
  onDrawerAfterClose?: () => void
}

function selectedChoice(descriptor: SessionOptionDescriptor | undefined) {
  return descriptor?.kind.type === 'select'
    ? descriptor.kind.choices.find((choice) => choice.value === descriptor.kind.currentValue)
    : undefined
}

export function MobileNativeChatSessionOptionPickers({
  controller,
  isWorking,
  sendInFlight = false,
  presentation,
  onNavigate,
  onDrawerOpen,
  onDrawerAfterClose
}: MobileNativeChatSessionOptionPickersProps & PresentationProps): React.JSX.Element | null {
  useMobileColorScheme()
  const t = useMobileTranslation()
  const { width, height } = useWindowDimensions()
  const { isTabletLayout } = getResponsiveLayoutMetrics(width, height)
  const open = presentation?.page != null
  const wasOpen = useRef(false)
  const openedPageRef = useRef<string | null>(null)
  useEffect(() => {
    if (open && !wasOpen.current) {
      controller.optionSurface?.demandModelCatalog?.()
    }
    wasOpen.current = open
  }, [open, controller.optionSurface])
  const { pendingId } = controller
  const snapshot = controller.snapshot.filter((descriptor) => descriptor.id !== 'interactionMode')
  const hasControls = snapshot.some((descriptor) => descriptor.settable)
  const canOpen = !sendInFlight && pendingId === null && hasControls
  useEffect(() => {
    if (open && !hasControls) {
      onNavigate(null)
    }
  }, [open, hasControls, onNavigate])
  const model = snapshot.find((descriptor) => descriptor.category === 'model')
  const moreModels = useMoreModelsShown(model)
  const permission = snapshot.find(
    (descriptor) => descriptor.id === AGENT_CHAT_PERMISSION_MODE_OPTION_ID
  )
  const activeDescriptor = hasControls
    ? snapshot.find((descriptor) => descriptor.id === presentation?.page)
    : undefined
  const permissionView = activeDescriptor !== undefined && activeDescriptor === permission
  const showWorkingNotice =
    (model !== undefined || permission !== undefined) &&
    activeDescriptor !== undefined &&
    isWorking &&
    activeDescriptor.transport !== 'agent-session' &&
    !permissionView

  useEffect(() => {
    if (Platform.OS === 'ios' && showWorkingNotice) {
      // Queued announcements cannot be canceled when the picker closes or changes pages.
      AccessibilityInfo.announceForAccessibilityWithOptions(
        translate(
          'chat.sessionOptionPickers.workingAnnouncement',
          'Agent is working. Model settings unlock when this turn finishes.'
        ),
        { queue: false }
      )
    }
  }, [showWorkingNotice])

  const options = sortNativeChatSessionOptions(snapshot)
  if (!model && !permission && options.length === 0) {
    return null
  }
  const home = model ?? permission ?? options[0]!
  const homeView = activeDescriptor !== undefined && activeDescriptor === home
  const busy = pendingId !== null || sendInFlight
  // Structured picks and permission mode affect the next send, not the running turn.
  const locked = (descriptor: SessionOptionDescriptor): boolean =>
    busy || (isWorking && descriptor.transport !== 'agent-session' && descriptor !== permission)
  const reason = nativeChatSessionOptionDisabledReason(activeDescriptor?.disabledReason, say)
  const permissionChoice = selectedChoice(permission)
  const permissionColor = permissionChoiceColor(permissionChoice?.value)
  const permissionModeGlyph = permissionChoice
    ? permissionModeIcon(permissionChoice.value)
    : undefined
  const showSeparatePermissionPill =
    isTabletLayout && model !== undefined && permission !== undefined
  const permissionIcon = !model && !isTabletLayout ? permissionModeGlyph : undefined
  const segmentOptions = options.filter(showsSessionOptionAsSegments)
  const rowOptions = options.filter((descriptor) => !segmentOptions.includes(descriptor))
  const primary = model
    ? nativeChatModelPillLabel(model, say)
    : mobileSessionOptionSummaryValue(home)
  const permissionDeferred = permission ? mobileDeferredPermissionSummary(permission) : null
  const permissionLabel = permission
    ? (permissionDeferred?.saved ?? mobileSessionOptionSummaryValue(permission))
    : ''
  const secondary = (model && nativeChatOptionValuesLabel(options, say)) || null
  // The model pill shows permission only as a warning tint on phones, so its name carries a deferred pick.
  const modelValue = [
    primary,
    secondary,
    model && !showSeparatePermissionPill && permissionDeferred?.full
  ]
    .filter(Boolean)
    .join(' ')

  const closePicker = (): void => {
    openedPageRef.current = null
    onNavigate(null)
  }
  const openPickerAt = (page: string): void => {
    if (!canOpen) {
      return
    }
    openedPageRef.current = page
    onDrawerOpen(page)
    Keyboard.dismiss()
  }
  const applyOption = (descriptor: SessionOptionDescriptor, value: SessionOptionValue): void => {
    // A permission report can match a new explicit pick while the saved intent is Own.
    if (
      descriptor !== permission &&
      descriptor.valueSource !== 'unknown' &&
      descriptor.valueSource !== 'default' &&
      descriptor.kind.type === 'select' &&
      (descriptor.fallbackModel ?? descriptor.kind.currentValue) === value
    ) {
      return
    }
    // Close permission selection immediately because its write may wait behind agent startup.
    if (descriptor === permission) {
      const closeDirectly = descriptor === home || openedPageRef.current === descriptor.id
      if (closeDirectly) {
        openedPageRef.current = null
      }
      onNavigate(closeDirectly ? null : home.id)
    }
    void controller.setOption(descriptor.id, value).then((applied) => {
      if (applied && descriptor !== home && descriptor !== permission) {
        onNavigate(home.id)
      }
    })
  }
  const invokeAction = (descriptor: SessionOptionDescriptor): void => {
    void controller.invokeAction(descriptor.id).then((invoked) => {
      if (invoked) {
        closePicker()
      }
    })
  }

  return (
    <View style={styles.pillSlot}>
      <MobileNativeChatSessionOptionTriggerPills
        hasModel={model !== undefined}
        isTabletLayout={isTabletLayout}
        showSeparatePermissionPill={showSeparatePermissionPill}
        primary={primary}
        secondary={secondary}
        modelValue={modelValue}
        permissionId={permission?.id}
        permissionLabel={permissionLabel}
        permissionDeferredFull={permissionDeferred?.full ?? null}
        permissionColor={permissionColor}
        permissionIcon={permissionIcon}
        permissionModeGlyph={permissionModeGlyph}
        heldPick={controller.heldPick === true}
        homeId={home.id}
        disabled={!canOpen}
        onOpenPage={openPickerAt}
      />
      <BottomDrawer
        visible={activeDescriptor !== undefined}
        onClose={closePicker}
        onAfterClose={() => {
          moreModels.reset()
          onDrawerAfterClose?.()
        }}
      >
        {activeDescriptor ? (
          <View style={styles.sheet}>
            <View style={styles.header}>
              <SheetHeader
                title={nativeChatSessionOptionLabel(activeDescriptor, say)}
                subtitle={
                  pendingId !== null
                    ? t('chat.sessionOptionPickers.applying', 'Applying…')
                    : controller.appliesOnAttach
                      ? t('chat.sessionOptionPickers.onAttach', 'Applies when the chat attaches')
                      : undefined
                }
                {...(homeView
                  ? {}
                  : {
                      onBack: {
                        label: t('chat.sessionOptionPickers.backToModels', 'Back to models'),
                        onPress: () => onNavigate(home.id)
                      }
                    })}
                trailing={{ label: t('common.done', 'Done'), onPress: closePicker }}
              />
            </View>
            {showWorkingNotice ? (
              <View style={styles.lockNotice} accessibilityLiveRegion="polite">
                <LockKeyhole size={16} color={colors.textSecondary} />
                <View style={styles.lockNoticeBody}>
                  <Text style={styles.lockNoticeTitle}>
                    {t('chat.sessionOptionPickers.agentWorking', 'Agent is working')}
                  </Text>
                  <Text style={styles.lockNoticeDescription}>
                    {t(
                      'chat.sessionOptionPickers.settingsLocked',
                      'Model settings unlock when this turn finishes.'
                    )}
                  </Text>
                </View>
              </View>
            ) : null}
            {homeView && model ? (
              <SectionHeader title={nativeChatSessionOptionLabel(model, say)} first />
            ) : (
              <View style={styles.pageTop} />
            )}
            <ListGroup separatorInset={permissionView ? LIST_LEADING_INSET : undefined}>
              {descriptorRowElements(
                {
                  descriptor: activeDescriptor,
                  disabled: locked(activeDescriptor),
                  onSetOption: (value) => applyOption(activeDescriptor, value),
                  onInvokeAction: () => invokeAction(activeDescriptor),
                  moreChoices: moreModels,
                  ...(permissionView ? { choiceLeading: permissionChoiceLeading } : {})
                },
                t
              )}
            </ListGroup>
            {sessionOptionDispatchUnconfirmed(activeDescriptor) ? (
              <SessionOptionCaption>
                {t(
                  'chat.sessionOptionPickers.dispatchUnconfirmed',
                  'Sent to the agent — not confirmed'
                )}
              </SessionOptionCaption>
            ) : null}
            {permissionView && permissionDeferred?.full ? (
              <SessionOptionCaption>{permissionDeferred.full}</SessionOptionCaption>
            ) : null}
            {reason ? <SessionOptionCaption>{reason}</SessionOptionCaption> : null}
            {homeView && model ? (
              <>
                {segmentOptions.map((descriptor) => (
                  <SessionOptionSegments
                    key={descriptor.id}
                    descriptor={descriptor}
                    disabled={locked(descriptor)}
                    onSetOption={(value) => applyOption(descriptor, value)}
                  />
                ))}
                <OptionRows
                  descriptors={[...rowOptions, ...(permission ? [permission] : [])]}
                  permission={permission}
                  permissionColor={permissionColor}
                  locked={locked}
                  onNavigate={onNavigate}
                  onSetOption={applyOption}
                />
              </>
            ) : null}
          </View>
        ) : null}
      </BottomDrawer>
    </View>
  )
}

function OptionRows({
  descriptors,
  permission,
  permissionColor,
  locked,
  onNavigate,
  onSetOption
}: {
  descriptors: readonly SessionOptionDescriptor[]
  permission: SessionOptionDescriptor | undefined
  permissionColor: string | undefined
  locked: (descriptor: SessionOptionDescriptor) => boolean
  onNavigate: (page: string) => void
  onSetOption: (descriptor: SessionOptionDescriptor, value: SessionOptionValue) => void
}): React.JSX.Element | null {
  const t = useMobileTranslation()
  if (descriptors.length === 0) {
    return null
  }
  return (
    <>
      <SectionHeader title={t('chat.sessionOptionPickers.optionsSection', 'Options')} />
      <ListGroup>
        {descriptors.flatMap((descriptor) => {
          const isPermission = descriptor === permission
          const deferred = isPermission ? mobileDeferredPermissionSummary(descriptor) : null
          const disabled = locked(descriptor) || !descriptor.settable
          if (showsSessionOptionAsSwitch(descriptor)) {
            return descriptorRowElements(
              {
                descriptor,
                disabled,
                onSetOption: (value) => onSetOption(descriptor, value),
                onInvokeAction: () => onNavigate(descriptor.id)
              },
              t
            )
          }
          return [
            <SessionOptionSummaryRow
              key={descriptor.id}
              label={
                isPermission
                  ? t('chat.sessionOptionPickers.permissions', 'Permissions')
                  : nativeChatSessionOptionLabel(descriptor, say)
              }
              value={deferred?.saved ?? mobileSessionOptionSummaryValue(descriptor)}
              subtitle={deferred?.timing}
              accessibleValue={deferred?.full}
              valueColor={isPermission ? permissionColor : undefined}
              disabled={disabled}
              onPress={
                isReadOnlySessionOptionValue(descriptor)
                  ? undefined
                  : () => onNavigate(descriptor.id)
              }
            />
          ]
        })}
      </ListGroup>
    </>
  )
}
