import { cn } from '@/lib/class-names'

const MAX_PER_CHAR_WAVE_LENGTH = 60

/** Per-character wave shimmer for short live activity labels, degrading to gradient sweep on long lines. */
export function NativeChatShimmerText({
  text,
  className
}: {
  text: string
  className?: string
}): React.JSX.Element {
  if (text.length === 0 || text.length > MAX_PER_CHAR_WAVE_LENGTH) {
    return <span className={cn('orca-ai-shimmer-line', className)}>{text}</span>
  }
  return (
    <span className={cn('inline', className)} aria-label={text}>
      {Array.from(text).map((char, index) => (
        <span
          key={index}
          aria-hidden="true"
          className="orca-ai-wave-char whitespace-pre"
          style={{ animationDelay: `${(index * 0.045).toFixed(3)}s` }}
        >
          {char}
        </span>
      ))}
    </span>
  )
}

/** Compact three-dot breathing indicator for active turn working status. */
export function NativeChatThinkingDots({ className }: { className?: string }): React.JSX.Element {
  return (
    <span
      aria-hidden="true"
      className={cn('inline-flex shrink-0 items-center gap-[2.5px]', className)}
    >
      <span className="orca-thinking-dot size-1 rounded-full bg-current" />
      <span
        className="orca-thinking-dot size-1 rounded-full bg-current"
        style={{ animationDelay: '0.16s' }}
      />
      <span
        className="orca-thinking-dot size-1 rounded-full bg-current"
        style={{ animationDelay: '0.32s' }}
      />
    </span>
  )
}
