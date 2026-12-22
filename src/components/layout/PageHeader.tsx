import type { ReactNode } from 'react'
import { ActionGroups } from '@/components/ui/action-groups'

export function PageHeader({ title, description, navigation, actions }: {
  title: string
  description?: ReactNode
  navigation?: ReactNode
  actions?: ReactNode
}) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
      <div className="min-w-0">
        <h1 className="text-2xl leading-snug font-semibold tracking-tight wrap-anywhere">{title}</h1>
        {description && <div className="mt-1 space-y-1 text-sm leading-relaxed text-muted-foreground">{description}</div>}
      </div>
      {(navigation || actions) && <ActionGroups navigation={navigation} actions={actions} />}
    </header>
  )
}
