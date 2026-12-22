import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

export function ActionGroups({ navigation, actions, compact = false, className }: {
  navigation?: ReactNode
  actions?: ReactNode
  compact?: boolean
  className?: string
}) {
  const groupClassName = cn('flex min-w-0 flex-wrap items-center', compact ? 'gap-1' : 'gap-2')
  return (
    <div data-slot="action-groups" className={cn('flex min-w-0 flex-wrap items-center', compact ? 'gap-x-3 gap-y-1' : 'gap-x-4 gap-y-2', className)}>
      {navigation && <div data-slot="navigation-actions" className={groupClassName}>{navigation}</div>}
      {actions && <div data-slot="page-actions" className={groupClassName}>{actions}</div>}
    </div>
  )
}
