import { spacing } from '../../../../theme/mobile-theme'
import { themedStyleSheet } from '../../../../theme/themed-styles'

export const sessionOptionPickerStylesSheet = themedStyleSheet(() => ({
  // The action row's only shrinkable item: a long label truncates before it pushes Send off.
  pillSlot: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flexShrink: 1,
    minWidth: 0
  },
  pillItem: {
    flexShrink: 1,
    minWidth: 0
  },
  sheet: {
    paddingBottom: spacing.xs
  },
  sheetFill: {
    flex: 1,
    minHeight: 0
  },
  header: {
    marginTop: -spacing.xs
  },
  pageTop: {
    height: spacing.sm
  }
}))
