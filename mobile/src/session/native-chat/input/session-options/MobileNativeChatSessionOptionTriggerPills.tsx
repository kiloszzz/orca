import { View } from 'react-native'
import { Clock, type LucideIcon } from 'lucide-react-native'
import { useMobileTranslation } from '../../../../i18n/use-mobile-translation'
import { useThemedStyles } from '../../../../theme/themed-styles'
import { ModelPill } from './MobileNativeChatSessionOptionRows'
import { sessionOptionPickerStylesSheet } from './mobile-native-chat-session-option-picker-styles'

type Props = {
  hasModel: boolean
  isTabletLayout: boolean
  showSeparatePermissionPill: boolean
  primary: string
  secondary: string | null
  modelValue: string
  permissionId: string | undefined
  permissionLabel: string
  permissionDeferredFull: string | null
  permissionColor: string | undefined
  permissionIcon: LucideIcon | undefined
  permissionModeGlyph: LucideIcon | undefined
  heldPick: boolean
  homeId: string
  disabled: boolean
  onOpenPage: (page: string) => void
}

export function MobileNativeChatSessionOptionTriggerPills({
  hasModel,
  isTabletLayout,
  showSeparatePermissionPill,
  primary,
  secondary,
  modelValue,
  permissionId,
  permissionLabel,
  permissionDeferredFull,
  permissionColor,
  permissionIcon,
  permissionModeGlyph,
  heldPick,
  homeId,
  disabled,
  onOpenPage
}: Props): React.JSX.Element {
  const styles = useThemedStyles(sessionOptionPickerStylesSheet)
  const t = useMobileTranslation()
  return (
    <>
      {showSeparatePermissionPill && permissionId ? (
        <View style={styles.pillItem}>
          <ModelPill
            primary={permissionLabel}
            secondary={null}
            warning={permissionColor !== undefined}
            tintPrimary={permissionColor !== undefined}
            leading={permissionModeGlyph}
            accessibleName={t(
              'chat.sessionOptionPickers.permissionsLabel',
              'Permissions, {{value}}',
              { value: permissionDeferredFull ?? permissionLabel }
            )}
            disabled={disabled}
            onPress={() => onOpenPage(permissionId)}
          />
        </View>
      ) : null}
      <View style={styles.pillItem}>
        <ModelPill
          primary={primary}
          secondary={secondary}
          warning={!showSeparatePermissionPill && permissionColor !== undefined}
          tintPrimary={!hasModel && isTabletLayout && permissionColor !== undefined}
          icon={permissionIcon}
          leading={!hasModel && isTabletLayout ? permissionModeGlyph : heldPick ? Clock : undefined}
          accessibleName={
            hasModel
              ? !showSeparatePermissionPill && permissionColor && !permissionDeferredFull
                ? t(
                    'chat.sessionOptionPickers.modelFullAccessLabel',
                    'Model, {{value}}, full access',
                    { value: modelValue }
                  )
                : t('chat.sessionOptionPickers.modelLabel', 'Model, {{value}}', {
                    value: modelValue
                  })
              : t('chat.sessionOptionPickers.permissionsLabel', 'Permissions, {{value}}', {
                  value: permissionDeferredFull ?? primary
                })
          }
          disabled={disabled}
          onPress={() => onOpenPage(homeId)}
        />
      </View>
    </>
  )
}
