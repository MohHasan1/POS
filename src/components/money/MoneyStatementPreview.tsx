'use client'

import { useState, type ReactNode } from 'react'

import { ReportPrintPreview } from '@/components/reports/ReportPrintPreview'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { Dictionary } from '@/lib/localization'
import { validStatementRange, type StatementOptions } from '@/lib/money-statement'

export function MoneyStatementPreview({ dictionary, recordHref, documentTitle, initial, defaults, children }: {
  dictionary: Dictionary
  recordHref: string
  documentTitle: string
  initial: StatementOptions
  defaults: StatementOptions
  children: ReactNode
}) {
  const copy = dictionary.moneyLedger
  const [options, setOptions] = useState(initial)
  const valid = validStatementRange(options)
  const changed = options.from !== initial.from || options.to !== initial.to ||
    options.includeNotes !== initial.includeNotes || options.includeVoided !== initial.includeVoided
  return (
    <ReportPrintPreview dictionary={dictionary} documentTitle={documentTitle} backHref={recordHref} backLabel={copy.backToRecord}
      controls={
        <form className="no-print space-y-3 rounded-lg border bg-card p-4" method="get" action={recordHref + '/print'}>
          <div className="flex flex-wrap items-end gap-3">
            <Label className="grid gap-1.5">
              {dictionary.fromDate}
              <Input name="from" type="date" required value={options.from}
                onChange={(event) => setOptions({ ...options, from: event.target.value })} />
            </Label>
            <Label className="grid gap-1.5">
              {dictionary.toDate}
              <Input name="to" type="date" required value={options.to}
                onChange={(event) => setOptions({ ...options, to: event.target.value })} />
            </Label>
            <Button type="submit" disabled={!valid || !changed}>{copy.updatePreview}</Button>
            <Button type="button" variant="outline" onClick={() => setOptions(defaults)}>{dictionary.resetFilters}</Button>
          </div>
          <div className="flex flex-wrap gap-x-6 gap-y-3">
            <Label className="items-start">
              <Checkbox name="notes" value="1" checked={options.includeNotes}
                onCheckedChange={(includeNotes) => setOptions({ ...options, includeNotes })} />
              <span>{copy.includeNotes}<span className="mt-1 block text-xs font-normal text-muted-foreground">{copy.notesHelp}</span></span>
            </Label>
            <Label className="items-start">
              <Checkbox name="voided" value="1" checked={options.includeVoided}
                onCheckedChange={(includeVoided) => setOptions({ ...options, includeVoided })} />
              <span>{copy.includeVoided}<span className="mt-1 block text-xs font-normal text-muted-foreground">{copy.voidedHelp}</span></span>
            </Label>
          </div>
          {!valid && <p className="text-sm text-destructive" role="alert">{copy.invalidRange}</p>}
          {valid && changed && <p role="status" className="text-sm text-muted-foreground">{copy.previewChanged}</p>}
        </form>
      }>
      {valid && !changed && children}
    </ReportPrintPreview>
  )
}
