import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

export function DocumentPreview({ label, wide, children }: {
  label: string
  wide?: boolean
  children: ReactNode
}) {
  return (
    <div role="region" aria-label={label} tabIndex={0}
      className="max-w-full overflow-x-auto rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring print:contents">
      <div className={cn(wide ? 'min-w-[48rem]' : 'min-w-[32rem]', 'print:contents')}>
        {children}
      </div>
    </div>
  )
}
