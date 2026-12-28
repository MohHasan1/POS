'use client'

import { notifySuccess } from '@/components/ui/sonner'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'

import { startEveningShiftAction } from '@/actions/cash'
import { Button, buttonVariants } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import type { BusinessReportFilter } from '@/lib/business-report-types'
import { cashSummaryHref } from '@/lib/cash-summary-view'
import type { Dictionary } from '@/lib/localization'
import type { CashReport } from '@/services/cash-report'

export function CashShiftNavigation({ view, filter, dictionary, formatDate }: {
  view: CashReport['view']
  filter: BusinessReportFilter
  dictionary: Dictionary
  formatDate: (value: string) => string
}) {
  const copy = dictionary.cashSummary
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()
  const shifts = [
    { key: 'total', label: copy.shiftTotal },
    { key: 'morning', label: copy.shiftMorning },
    { key: 'evening', label: copy.shiftEvening },
  ] as const

  if (!view.available) return null

  function startEvening() {
    if (!view.day) return
    const day = view.day
    setError('')
    startTransition(async () => {
      const result = await startEveningShiftAction(day)
      if (!result.ok) {
        setError(result.error)
        return
      }
      notifySuccess(dictionary, 'eveningStarted')
      setOpen(false)
      router.push(cashSummaryHref(filter, { shift: 'evening' }))
    })
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <nav className="flex flex-wrap gap-1" aria-label={copy.shiftViews}>
        {shifts.map(({ key, label }) => key === 'evening' && !view.handoverAt ? (
          <Button key={key} variant="outline" disabled>{label}</Button>
        ) : (
          <Link key={key} href={cashSummaryHref(filter, { shift: key })} prefetch={false}
            aria-current={view.shift === key ? 'page' : undefined}
            className={buttonVariants({ variant: view.shift === key ? 'default' : 'outline' })}>
            {label}
          </Link>
        ))}
      </nav>
      {view.handoverAt && <p className="text-sm text-muted-foreground">
        {copy.eveningStartedAt.replace('{date}', formatDate(view.handoverAt))}
      </p>}
      {view.canStartEvening && (
        <Dialog open={open} onOpenChange={(next) => {
          if (!pending) {
            setOpen(next)
            setError('')
          }
        }}>
          <DialogTrigger render={<Button variant="success" size="lg" />}>{copy.startEvening}</DialogTrigger>
          <DialogContent showCloseButton={!pending}>
            <DialogHeader>
              <DialogTitle>{copy.startEvening}</DialogTitle>
              <DialogDescription>{copy.startEveningHelp}</DialogDescription>
            </DialogHeader>
            {error && <p role="alert" className="text-destructive">{error}</p>}
            <DialogFooter>
              <Button variant="cancel" disabled={pending} onClick={() => setOpen(false)}>{dictionary.cancel}</Button>
              <Button variant="success" disabled={pending} onClick={startEvening}>
                {pending ? dictionary.saving : copy.startEvening}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
