import { Fragment } from 'react'

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'

function MetricCard({ label, value, money, className }: {
  label: string
  value: number | null
  money: (value: number) => string
  className?: string
}) {
  return (
    <Card className={className}>
      <CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">{label}</CardTitle></CardHeader>
      <CardContent>
        <p className="text-xl font-semibold tabular-nums">{value === null ? '—' : money(value)}</p>
      </CardContent>
    </Card>
  )
}

export function MetricCards({ values, money, columns = 'sm:grid-cols-3', cardClassName }: {
  values: { label: string; value: number | null }[]
  money: (value: number) => string
  columns?: string
  cardClassName?: string
}) {
  return (
    <div className={`grid gap-3 ${columns}`}>
      {values.map((metric) => <MetricCard key={metric.label} {...metric} money={money} className={cardClassName} />)}
    </div>
  )
}

export function SubtractionCards({ values, money, formula }: {
  values: { label: string; value: number | null }[]
  money: (value: number) => string
  formula: string
}) {
  return (
    <div role="group" aria-label={formula}
      className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto_minmax(0,1fr)]">
      {values.map((metric, index) => (
        <Fragment key={metric.label}>
          {index > 0 && <span aria-hidden="true" className="hidden self-center px-1 text-lg text-muted-foreground sm:block">{index === 1 ? '−' : '='}</span>}
          <MetricCard {...metric} money={money} className={index === 2 ? 'bg-muted/50' : undefined} />
        </Fragment>
      ))}
    </div>
  )
}
