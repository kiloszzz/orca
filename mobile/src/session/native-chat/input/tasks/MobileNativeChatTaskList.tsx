import { useEffect, useRef } from 'react'
import { Animated, Easing, Pressable, Text, View } from 'react-native'
import { Check, ChevronRight, Circle, CircleDot, ListChecks } from 'lucide-react-native'
import {
  diffNativeChatTaskLists,
  nativeChatCompletedTaskCount,
  nativeChatTaskChangeWords,
  nativeChatTaskLabel,
  type NativeChatTask,
  type NativeChatTaskList as TaskList
} from '../../../../../../src/shared/native-chat/input/task-lists/native-chat-task-list'
import { nativeChatTaskListCopy } from './native-chat-task-list-copy'
import { useMobileTranslation } from '../../../../i18n/use-mobile-translation'
import { pressedStyle } from '../../../../theme/mobile-theme'
import { useMobileNativeChatOpenedDetail } from '../../visual/mobile-native-chat-opened-detail'
import {
  toolStylesSheet,
  toolType
} from '../../transcript/tool-results/mobile-native-chat-tool-styles'
import { useMobileNativeChatDisclosure } from '../../transcript/viewport/mobile-native-chat-disclosure-store'
import { useMobileColors } from '../../../../theme/use-mobile-color-scheme'
import { useThemedStyles } from '../../../../theme/themed-styles'

/** Content plus occurrence is the only identity the providers give these entries. */
function occurrenceKeyed<T>(items: readonly T[], content: (item: T) => string): [T, string][] {
  const seen = new Map<string, number>()
  return items.map((item) => {
    const signature = content(item)
    const occurrence = seen.get(signature) ?? 0
    seen.set(signature, occurrence + 1)
    return [item, `${signature}:${occurrence}`]
  })
}

function TaskRow({
  task,
  label,
  fontScale,
  animateOnMount = false
}: {
  task: NativeChatTask
  label?: string
  fontScale: number
  animateOnMount?: boolean
}): React.JSX.Element {
  const styles = useThemedStyles(toolStylesSheet)
  const colors = useMobileColors()
  const t = useMobileTranslation()
  const copy = nativeChatTaskListCopy(t)
  const statusWord = {
    completed: copy.completed,
    in_progress: copy.inProgress,
    pending: copy.pending
  }
  const active = task.status === 'in_progress'
  const completed = task.status === 'completed'
  const iconSize = 14 * fontScale
  const checkScale = useRef(new Animated.Value(animateOnMount && completed ? 0.72 : 1)).current
  const prevStatusRef = useRef(task.status)

  useEffect(() => {
    const becameCompleted =
      (prevStatusRef.current !== 'completed' && completed) || (animateOnMount && completed)
    prevStatusRef.current = task.status
    if (!becameCompleted) {
      return
    }
    checkScale.setValue(0.72)
    Animated.sequence([
      Animated.timing(checkScale, {
        toValue: 1.15,
        duration: 160,
        easing: Easing.out(Easing.back(1.8)),
        useNativeDriver: true
      }),
      Animated.timing(checkScale, {
        toValue: 1,
        duration: 120,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true
      })
    ]).start()
  }, [animateOnMount, checkScale, completed, task.status])

  return (
    <View
      style={styles.taskRow}
      accessibilityLabel={t('chat.taskList.taskStatus', '{{status}}: {{task}}', {
        status: statusWord[task.status],
        task: label ?? nativeChatTaskLabel(task)
      })}
    >
      <View style={[styles.taskIcon, { height: toolType(fontScale).row.lineHeight }]}>
        {completed ? (
          <Animated.View
            style={{
              width: iconSize,
              height: iconSize,
              borderRadius: iconSize / 2,
              backgroundColor: colors.choiceSelectedFill,
              alignItems: 'center',
              justifyContent: 'center',
              transform: [{ scale: checkScale }]
            }}
          >
            <Check size={10 * fontScale} color={colors.statusGreen} strokeWidth={2.6} />
          </Animated.View>
        ) : active ? (
          <CircleDot size={iconSize} color={colors.textPrimary} strokeWidth={2} />
        ) : (
          <Circle size={iconSize} color={colors.textMuted} strokeWidth={2} />
        )}
      </View>
      <Text
        style={[
          styles.taskText,
          toolType(fontScale).row,
          active && styles.taskActive,
          !label && completed && styles.struck
        ]}
      >
        {label ?? nativeChatTaskLabel(task)}
      </Text>
    </View>
  )
}

export function MobileNativeChatChecklist({
  list,
  fontScale
}: {
  list: TaskList
  fontScale: number
}): React.JSX.Element {
  const styles = useThemedStyles(toolStylesSheet)
  const t = useMobileTranslation()
  return list.tasks.length === 0 ? (
    <Text style={[styles.lineMeta, toolType(fontScale).meta]}>
      {nativeChatTaskListCopy(t).empty}
    </Text>
  ) : (
    <View style={styles.taskList}>
      {occurrenceKeyed(list.tasks, (task) => task.content).map(([task, key]) => (
        <TaskRow key={key} task={task} fontScale={fontScale} />
      ))}
    </View>
  )
}

function FullList({
  list,
  fontScale,
  disclosureKey
}: {
  list: TaskList
  fontScale: number
  disclosureKey?: string
}) {
  const styles = useThemedStyles(toolStylesSheet)
  const colors = useMobileColors()
  const t = useMobileTranslation()
  const [open, setOpen] = useMobileNativeChatDisclosure(disclosureKey, false)
  return (
    <View>
      <Pressable
        style={({ pressed }) => [styles.taskDisclosure, pressed && pressedStyle]}
        onPress={() => setOpen(!open)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
      >
        <View style={open ? styles.caretOpen : undefined}>
          <ChevronRight size={14 * fontScale} color={colors.textMuted} strokeWidth={2} />
        </View>
        <Text style={[styles.lineMeta, toolType(fontScale).meta]}>
          {nativeChatTaskListCopy(t).showAll}
        </Text>
      </Pressable>
      {open ? <OpenedChecklist list={list} fontScale={fontScale} /> : null}
    </View>
  )
}

function OpenedChecklist({ list, fontScale }: { list: TaskList; fontScale: number }) {
  const onLayout = useMobileNativeChatOpenedDetail()
  return (
    <View onLayout={onLayout}>
      <MobileNativeChatChecklist list={list} fontScale={fontScale} />
    </View>
  )
}

export function MobileNativeChatTaskList({
  list,
  previous,
  fontScale,
  disclosureKey
}: {
  list: TaskList
  previous?: TaskList
  fontScale: number
  disclosureKey?: string
}): React.JSX.Element {
  const styles = useThemedStyles(toolStylesSheet)
  const colors = useMobileColors()
  const t = useMobileTranslation()
  const completed = nativeChatCompletedTaskCount(list)
  const copy = nativeChatTaskListCopy(t, { completed, total: list.tasks.length })
  const changes = previous ? diffNativeChatTaskLists(previous, list) : null
  const type = toolType(fontScale)
  return (
    <View style={styles.taskCard}>
      <View style={styles.taskHeader} accessibilityLabel={copy.progress}>
        <ListChecks size={15 * fontScale} color={colors.textMuted} strokeWidth={2} />
        <Text style={[styles.lineMeta, styles.taskTitle, type.meta]}>{copy.title}</Text>
        <Text style={[styles.lineMeta, type.meta]}>{`${completed}/${list.tasks.length}`}</Text>
      </View>
      {changes ? (
        <>
          {changes.length > 0 ? (
            <View style={styles.taskList}>
              {occurrenceKeyed(changes, (change) => `${change.kind}:${change.task.content}`).map(
                ([change, rowKey]) => {
                  const { key, task } = nativeChatTaskChangeWords(change)
                  return (
                    <TaskRow
                      key={rowKey}
                      task={change.task}
                      label={nativeChatTaskListCopy(t, { task })[key]}
                      fontScale={fontScale}
                      animateOnMount={change.kind === 'completed'}
                    />
                  )
                }
              )}
            </View>
          ) : (
            <Text style={[styles.lineMeta, type.meta]}>{copy.unchanged}</Text>
          )}
          <FullList list={list} fontScale={fontScale} disclosureKey={disclosureKey} />
        </>
      ) : (
        <MobileNativeChatChecklist list={list} fontScale={fontScale} />
      )}
      {list.explanation ? (
        <Text style={[styles.lineMeta, type.meta]}>{list.explanation}</Text>
      ) : null}
    </View>
  )
}
