import { Bot, Hourglass, Sun, Timer, Zap } from 'lucide-react'
import type { TimeClass } from '../db/db'

/** A bullet flying right, in the same line style as the other icons. */
function Bullet({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      <path d="M3 7h9c4.5 0 7.5 2.2 9 5-1.5 2.8-4.5 5-9 5H3z" />
      <path d="M7.5 7v10" />
    </svg>
  )
}

const ICONS = { bullet: Bullet, blitz: Zap, rapid: Timer, classical: Hourglass, daily: Sun }

/** What kind of game it was: its speed, or a robot for one against a computer. Nothing when neither is known. */
export function TimeIcon({ timeClass, bot, className }: { timeClass: TimeClass; bot?: boolean; className?: string }) {
  const Icon = bot ? Bot : timeClass === 'unknown' ? null : ICONS[timeClass]
  return Icon && <Icon className={className} aria-hidden />
}

/** A dropdown of time controls, with the chosen one's icon in it. `className` places the whole thing. */
export function TimeSelect({ timeClass, className = '', ...select }: { timeClass: TimeClass | 'all' } & React.ComponentProps<'select'>) {
  const icon = timeClass !== 'all' && timeClass !== 'unknown'
  return (
    <span className={`relative inline-flex min-w-0 ${className}`}>
      {icon && (
        <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center">
          <TimeIcon timeClass={timeClass} className="h-4 w-4" />
        </span>
      )}
      <select {...select} className={`input w-full min-w-0 ${icon ? 'pl-8' : ''}`} />
    </span>
  )
}
