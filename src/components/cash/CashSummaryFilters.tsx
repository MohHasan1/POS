'use client'

import { ChevronLeft, ChevronRight, FileDown, Pencil } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useId, useState, type FormEvent } from 'react'

import { Button, buttonVariants } from '@/components/ui/button'
import { ActionGroups } from '@/components/ui/action-groups'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { BusinessReportFilter, BusinessReportPeriod } from '@/lib/business-report-types'
import { shiftCalendarDate } from '@/lib/calendar'
import type { CashShift } from '@/lib/cash-shifts'
import { cashReportParams, cashReportPeriodLabels, cashSummaryDayHref, cashSummaryHref, cashSummaryPath } from '@/lib/cash-summary-view'
import type { Dictionary } from '@/lib/localization'

export function CashSummaryFilters({ filter, day, today, shift, dayLabel, dictionary, onEditOpening }: {
  filter: BusinessReportFilter
  day: string | null
  today: string
  shift: CashShift
  dayLabel: string
  dictionary: Dictionary
  onEditOpening: () => void
}) {
  const copy = dictionary.cashSummary
  const router = useRouter()
  const id = useId()
  const [period, setPeriod] = useState(filter.period)
  const [startDate, setStartDate] = useState(filter.startDate ?? day ?? today)
  const [endDate, setEndDate] = useState(filter.endDate ?? startDate)
  const [error, setError] = useState('')
  const periodLabels = cashReportPeriodLabels(dictionary)
  const options = (Object.keys(periodLabels) as BusinessReportPeriod[])
    .map((value) => ({ label: periodLabels[value], value }))

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (period === 'custom' && (!startDate || !endDate || startDate > endDate)) {
      setError(copy.periodError)
      return
    }
    setError('')
    const isSingleDay = period === 'today' || period === 'yesterday' || (period === 'custom' && startDate === endDate)
    router.push(cashSummaryHref({ period, startDate, endDate }, { shift: isSingleDay ? shift : 'total' }))
  }

  return (
    <form onSubmit={apply} className="flex flex-wrap items-end gap-3">
      <div className="space-y-1">
        <Label htmlFor={id + 'period'}>{dictionary.reportingPeriod}</Label>
        <Select items={options} value={period} onValueChange={(value) => { if (value) setPeriod(value); setError('') }}>
          <SelectTrigger className="min-w-36" id={id + 'period'}><SelectValue /></SelectTrigger>
          <SelectContent>{options.map(({ value, label }) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      {period === 'custom' && (
        <>
          <div className="space-y-1">
            <Label htmlFor={id + 'start'}>{dictionary.startDate}</Label>
            <Input id={id + 'start'} type="date" value={startDate} required onChange={(event) => {
              setStartDate(event.target.value)
              setEndDate(event.target.value)
              setError('')
            }} />
          </div>
          <div className="space-y-1">
            <Label htmlFor={id + 'end'}>{dictionary.endDate}</Label>
            <Input id={id + 'end'} type="date" value={endDate} min={startDate} required onChange={(event) => {
              setEndDate(event.target.value)
              setError('')
            }} />
          </div>
        </>
      )}
      <Button type="submit">{copy.apply}</Button>
      {day && (
        <div role="group" aria-label={dictionary.date} className="flex items-center gap-1">
          <Link className={buttonVariants({ size: 'icon', variant: 'outline' })} prefetch={false}
            href={cashSummaryDayHref(shiftCalendarDate(day, -1), today, shift)} aria-label={copy.previousDay} title={copy.previousDay}>
            <ChevronLeft aria-hidden="true" />
          </Link>
          <time dateTime={day} className="px-1 text-sm tabular-nums">{dayLabel}</time>
          {day < today ? (
            <Link className={buttonVariants({ size: 'icon', variant: 'outline' })} prefetch={false}
              href={cashSummaryDayHref(shiftCalendarDate(day, 1), today, shift)} aria-label={copy.nextDay} title={copy.nextDay}>
              <ChevronRight aria-hidden="true" />
            </Link>
          ) : (
            <Button type="button" size="icon" variant="outline" disabled aria-label={copy.nextDay}>
              <ChevronRight aria-hidden="true" />
            </Button>
          )}
        </div>
      )}
      <ActionGroups navigation={<Link className={buttonVariants({ variant: 'outline' })} href={`${cashSummaryPath}/print?${cashReportParams(filter, shift)}`} target="_blank" rel="noreferrer">
        <FileDown aria-hidden="true" />
        {dictionary.exportPDF}
      </Link>} actions={shift === 'total' && (
        <Button type="button" variant="outline" onClick={onEditOpening}>
          <Pencil aria-hidden="true" />
          {copy.editOpeningBalances}
        </Button>
      )} />
      {error && <p role="alert" className="w-full text-sm text-destructive">{error}</p>}
    </form>
  )
}
