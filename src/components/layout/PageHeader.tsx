import type { ReactNode } from 'react'

export function PageHeader({ title, description, actions }: {
  title: string
  description?: ReactNode
  actions?: ReactNode
}) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
      <div className="min-w-0">
        <h1 className="text-2xl leading-snug font-semibold tracking-tight wrap-anywhere">{title}</h1>
        {description && <div className="mt-1 space-y-1 text-sm leading-relaxed text-muted-foreground">{description}</div>}
      </div>
      {actions && <div className="flex min-w-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}
