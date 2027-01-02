import { useBatch } from '../analysis/batch'

/** Reviews these games in the background, or shows how far that has got. `label` is the button's. */
export function ReviewMore({ ids, label, primary }: { ids: string[]; label: string; primary?: boolean }) {
  const batch = useBatch()
  if (batch.total > 0)
    return (
      <div className="flex items-center gap-3 text-sm text-muted" role="status">
        <span className="tabular-nums">
          Reviewing {batch.done} of {batch.total}
        </span>
        <button className="underline" onClick={batch.cancel}>
          Stop
        </button>
      </div>
    )
  if (ids.length === 0) return null
  return (
    <button className={primary ? 'btn-primary' : 'btn-ghost'} onClick={() => batch.enqueue(ids)}>
      {label}
    </button>
  )
}
