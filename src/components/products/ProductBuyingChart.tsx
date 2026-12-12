'use client'

import { useId, useState } from 'react'
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from 'recharts'

import { ChartContainer, ChartTooltip } from '@/components/ui/chart'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { formatMarketDate } from '@/lib/calendar'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { formatMoney } from '@/lib/money'
import type { BuyingUnitPrices, PurchasePricePoint } from '@/lib/product-pricing'
import { stockUnitLabel } from '@/lib/stock-unit-definitions'

export function ProductBuyingChart({ units, chart, dictionary, market, locale }: {
  units: BuyingUnitPrices[]
  chart: Record<string, PurchasePricePoint[]>
  dictionary: Dictionary
  market: MarketProfile
  locale: string
}) {
  const selectId = useId()
  const copy = dictionary.productDetails
  const chartUnits = units.filter(({ key }) => chart[key]?.length)
  const [selected, setSelected] = useState<string>()
  const unit = chartUnits.find(({ key }) => key === selected) ?? chartUnits[0]
  if (!unit) return null

  const points = chart[unit.key]
  const unitName = ({ name, pieces }: BuyingUnitPrices) => stockUnitLabel(name, pieces, dictionary.stock.pieces)
  const priceLabel = market.taxMode === 'saudiVat' ? copy.buyingCostExVat : copy.buyingCost
  const money = (minor: number) => formatMoney(minor, market, locale)
  const shortDate = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', timeZone: market.timeZone })
  const tickLabels = new Map(points.map(({ id, date }) => [id, shortDate.format(new Date(date))]))

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{copy.buyingPriceHistory}</h3>
        <div className="flex items-center gap-2">
          <Label htmlFor={selectId} className="text-xs text-muted-foreground">{copy.chartUnit}</Label>
          <Select value={unit.key} onValueChange={(key) => setSelected(key ?? undefined)}>
            <SelectTrigger id={selectId}><SelectValue>{unitName(unit)}</SelectValue></SelectTrigger>
            <SelectContent align="end" alignItemWithTrigger={false}>
              {chartUnits.map((choice) => <SelectItem key={choice.key} value={choice.key}>{unitName(choice)}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>
      <ChartContainer className="h-64" role="group" aria-label={`${copy.buyingPriceHistory} · ${unitName(unit)}`}>
        <LineChart data={points} margin={{ right: 14, top: 12 }} accessibilityLayer>
          <CartesianGrid vertical={false} strokeDasharray="3 3" className="stroke-border" />
          <XAxis dataKey="id" tickFormatter={(id: string) => tickLabels.get(id) ?? ''}
            tickLine={false} axisLine={false} minTickGap={24} />
          <YAxis width="auto" domain={[0, 'auto']} tickFormatter={money} tickLine={false} axisLine={false} />
          <ChartTooltip content={({ active, payload }) => {
            const point = payload?.[0]?.payload as PurchasePricePoint | undefined
            if (!active || !point) return null
            return (
              <div className="rounded-lg border bg-popover p-2.5 text-xs text-popover-foreground shadow-md">
                <p className="font-medium">{formatMarketDate(point.date, market, locale)} · {point.number}</p>
                <p>{priceLabel} · {money(point.priceMinor)}</p>
              </div>
            )
          }} />
          <Line dataKey="priceMinor" name={priceLabel} stroke="var(--chart-1)" strokeWidth={2}
            dot={{ r: 3, fill: 'var(--chart-1)' }} isAnimationActive={false} />
        </LineChart>
      </ChartContainer>
    </div>
  )
}
