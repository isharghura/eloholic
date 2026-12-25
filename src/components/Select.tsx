import { ChevronDown } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'

/**
 * A dropdown that looks the same in every browser. Safari ignores the padding on its own kind, so text
 * ran under the icon and the box came out shorter than the ones beside it; this one draws its own arrow.
 * The list that opens is still the browser's. `className` places the whole thing.
 */
export function Select({ icon, small, className = '', ...select }: { icon?: ReactNode; small?: boolean } & ComponentProps<'select'>) {
  return (
    <span className={`relative inline-flex min-w-0 ${className}`}>
      {icon && <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center">{icon}</span>}
      <select
        {...select}
        className={`input w-full min-w-0 cursor-pointer appearance-none truncate ${small ? 'py-1 pr-7 pl-2 text-xs' : `pr-8 ${icon ? 'pl-8' : ''}`}`}
      />
      <ChevronDown className={`pointer-events-none absolute inset-y-0 my-auto h-4 w-4 text-muted ${small ? 'right-1.5' : 'right-2.5'}`} aria-hidden />
    </span>
  )
}
