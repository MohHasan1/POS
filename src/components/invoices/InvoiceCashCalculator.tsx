'use client'

import { useId, useState } from 'react'

import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SettingsSection } from '@/components/ui/settings-section'
import type { Dictionary, Locale } from '@/lib/localization'
import { marketLocale, type MarketProfile } from '@/lib/market'
import { formatMoney, invoiceCashChange, minorToDecimal } from '@/lib/money'

export function InvoiceCashCalculator({ totalMinor, vatMinor, market, dictionary, locale }: {
  totalMinor: number
  vatMinor: number
  market: MarketProfile
  dictionary: Dictionary
  locale: Locale
}) {
  const id = useId()
  const [received, setReceived] = useState('')
  const moneyLocale = marketLocale(market, locale)
  const results = invoiceCashChange(received, totalMinor, vatMinor, market)
  const invalid = results[0].result.status === 'invalid'

  return (
    <SettingsSection title={dictionary.cashCalculator} className="no-print bg-card shadow-sm">
      <div className="flex flex-wrap items-start gap-x-8 gap-y-4">
        <div className="w-full space-y-1.5 sm:w-48">
          <Label htmlFor={id}>{dictionary.cashCalculatorReceived}</Label>
          <Input id={id} inputMode="decimal" autoComplete="off"
            value={received} onChange={(event) => setReceived(event.target.value)}
            placeholder={minorToDecimal(totalMinor, market)}
            aria-invalid={invalid || undefined}
            aria-describedby={id + '-result'} />
        </div>
        <div id={id + '-result'} aria-live="polite" className="flex flex-wrap gap-x-8 gap-y-3">
          {invalid ? (
            <p className="text-sm text-destructive">{dictionary.cashSummary.amountError}</p>
          ) : results.map(({ label, amount, result }) => (
            <div key={label} className="space-y-1 text-sm">
              <p className="text-muted-foreground">
                {dictionary[label]} <span className="font-medium text-foreground tabular-nums">{formatMoney(amount, market, moneyLocale)}</span>
              </p>
              <p className={result.status === 'short' ? 'text-destructive' : 'text-foreground'}>
                {result.status === 'short' ? dictionary.cashCalculatorStillDue : dictionary.cashCalculatorChange}{' '}
                <strong className="text-base tabular-nums">
                  {result.status === 'ready' || result.status === 'short' ? formatMoney(result.amountMinor, market, moneyLocale) : '—'}
                </strong>
              </p>
            </div>
          ))}
        </div>
      </div>
    </SettingsSection>
  )
}
