import { ChevronRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { sectionLink } from '../lib/section'

/** Below desktop: the short list a page opens on. Each row opens a screen of its own. */
export function SectionList({ page, rows }: { page: string; rows: { id: string; label: string; value?: string }[] }) {
  return (
    <ul className="card divide-y divide-black/5 lg:hidden dark:divide-white/5">
      {rows.map((r) => (
        <li key={r.id}>
          <Link to={sectionLink(page, r.id)} state={{ listed: true }} className="flex h-11 items-center gap-3 px-3 short:h-10">
            <span className="shrink-0 font-medium">{r.label}</span>
            <span className="min-w-0 flex-1 truncate text-right text-sm text-muted">{r.value}</span>
            <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  )
}
