'use client'

import { useRouter } from 'next/navigation'
import { type FormEvent, useState, useTransition } from 'react'

import { confirmExpenseOccurrenceAction, createManualExpenseAction, updateExpenseAction } from '@/actions/expenses'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import { fundingDraft, registerAmount } from '@/components/cash/PaymentFundingFields'
import { ProfitChoice } from '@/components/cash/ProfitChoice'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { notifySuccess } from '@/components/ui/sonner'
import { Textarea } from '@/components/ui/textarea'
import { toMarketDateInput } from '@/lib/calendar'
import type { DueExpenseOccurrence, ExpensePaymentStatus, ManualExpenseRecordType } from '@/lib/expense-types'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { decimalToMinor, minorToDecimal } from '@/lib/money'
import type { Expense, ExpenseCategory } from '@/payload-types'
import type { ExpenseCashLink } from '@/services/cash-report'

import { ExpensePaymentFields } from './ExpensePaymentFields'
import { useQuickExpensePayments } from './ExpensePaymentLink'

export const paymentMethodLabels = { cash: 'payrollCash', bank: 'payrollBank', other: 'payrollOther' } as const

export type RecordMode =
  | { kind: 'create' | 'quick' }
  | { expense: Expense; kind: 'edit' }
  | { kind: 'occurrence'; occurrence: DueExpenseOccurrence }
  | null

export function relationId(value: { id: string } | null | string | undefined) {
  return typeof value === 'string' ? value : value?.id
}

function ExpenseDetails({ dictionary, children }: {
  dictionary: Dictionary
  children: React.ReactNode
}) {
  return (
    <Accordion className="sm:col-span-2">
      <AccordionItem value="details">
        <AccordionTrigger className="px-0 sm:px-0">{dictionary.moreExpenseDetails}</AccordionTrigger>
        <AccordionContent keepMounted className="grid gap-3 pt-2 sm:grid-cols-2">
          {children}
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  )
}

export function ExpenseRecordDialog({
  categories,
  cashLinks,
  dictionary,
  market,
  mode,
  onClose,
  today,
}: {
  categories: Pick<ExpenseCategory, 'id' | 'name' | 'active'>[]
  cashLinks?: ExpenseCashLink[]
  dictionary: Dictionary
  market: MarketProfile
  mode: RecordMode
  onClose: () => void
  today: string
}) {
  const router = useRouter()
  const quick = mode?.kind === 'quick'
  const existing = mode?.kind === 'edit' ? mode.expense : undefined
  const occurrence = mode?.kind === 'occurrence' ? mode.occurrence : undefined
  const [name, setName] = useState(existing?.name || occurrence?.name || '')
  const [categoryId, setCategoryId] = useState(
    relationId(existing?.category) ||
      occurrence?.categoryId ||
      (quick && categories.find(({ active, name }) => active && name === 'Other')?.id) ||
      categories.find(({ active }) => active)?.id || '',
  )
  const [vendor, setVendor] = useState(existing?.vendor || occurrence?.vendor || '')
  const [billDate, setBillDate] = useState(
    existing ? toMarketDateInput(existing.billDate, market) : occurrence?.dueDate || today,
  )
  const [total, setTotal] = useState(
    quick ? '' : minorToDecimal(existing?.totalMinor ?? occurrence?.totalMinor ?? 0, market),
  )
  const [vat, setVat] = useState(minorToDecimal(existing?.vatMinor ?? occurrence?.vatMinor ?? 0, market))
  const [paymentStatus, setPaymentStatus] = useState<ExpensePaymentStatus>(
    existing?.paymentStatus || (quick ? 'paid' : 'unpaid'),
  )
  const [recordType, setRecordType] = useState<ManualExpenseRecordType>(
    existing?.recordType === 'capital' ? 'capital' : 'variable',
  )
  const [paidAt, setPaidAt] = useState(
    existing?.paidAt ? toMarketDateInput(existing.paidAt, market) : billDate,
  )
  const [paymentMethod, setPaymentMethod] = useState<'bank' | 'cash' | 'other'>(
    existing?.paymentMethod || 'cash',
  )
  const [affectsProfit, setAffectsProfit] = useState<boolean | null>(existing ? existing.affectsProfit ?? true : null)
  const [funding, setFunding] = useState(() =>
    fundingDraft(market, existing?.totalMinor ?? 0, existing?.registerMinor, existing?.excludeFromCash))
  const [cashPaymentId, setCashPaymentId] = useState(relationId(existing?.cashPayment) ?? '')
  const [idempotencyKey] = useState(() => crypto.randomUUID())
  const amountMinor = decimalToMinor(total, market)
  const matching = useQuickExpensePayments(
    quick && paymentStatus === 'paid', paidAt, paymentMethod, amountMinor, dictionary.genericError,
  )
  const matchingPayments = (quick ? matching.links : cashLinks ?? []).filter((payment) =>
    payment.id === cashPaymentId ||
    ((!payment.claimedBy || payment.claimedBy === existing?.id) &&
      payment.method === paymentMethod && payment.date === paidAt &&
      payment.amountMinor === amountMinor),
  )

  const linked = matchingPayments.find((payment) => payment.id === cashPaymentId)
  const registerMinor = linked?.registerMinor ?? registerAmount(funding, paymentMethod, amountMinor ?? 0, market)
  const [reference, setReference] = useState(existing?.reference || '')
  const [note, setNote] = useState(existing?.note || occurrence?.note || '')
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()
  const selectedCategoryName = categories.find((category) => category.id === categoryId)?.name || ''

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || matching.pending || matching.error) return
    const totalMinor = amountMinor
    if (!categoryId) {
      setError(dictionary.noActiveExpenseCategory)
      return
    }
    if (recordType !== 'capital' && affectsProfit === null) return setError(dictionary.funding.chooseProfit)
    if (quick && matchingPayments.length && !cashPaymentId) {
      setError(dictionary.chooseExpensePayment)
      return
    }
    if (paymentStatus === 'paid' && registerMinor === null) return setError(dictionary.funding.invalidSplit)
    const vatMinor = market.taxMode === 'none' ? 0 : decimalToMinor(vat, market)
    if (totalMinor === null || totalMinor < 1 || vatMinor === null || vatMinor > totalMinor) {
      setError(dictionary.expenseAmountError)
      return
    }
    setError('')
    const common = {
      idempotencyKey,
      affectsProfit: recordType !== 'capital' && affectsProfit === true,
      registerMinor: paymentStatus === 'paid' && !existing?.excludeFromCash ? registerMinor ?? undefined : undefined,
      cashPaymentId: paymentStatus === 'paid' && cashPaymentId !== 'separate' ? cashPaymentId || null : null,
      note: note || undefined,
      paidAt: paymentStatus === 'paid' ? paidAt : undefined,
      paymentMethod: paymentStatus === 'paid' ? paymentMethod : undefined,
      paymentStatus,
      reference: reference || undefined,
      totalMinor,
      vatMinor,
      vendor: vendor || undefined,
    }
    startTransition(async () => {
      const result =
        mode?.kind === 'edit'
          ? await updateExpenseAction(mode.expense.id, {
              ...common,
              billDate,
              categoryId,
              name,
              recordType: mode.expense.recordType === 'fixed' ? undefined : recordType,
            })
          : mode?.kind === 'occurrence'
            ? await confirmExpenseOccurrenceAction({
                dueDate: mode.occurrence.dueDate,
                record: common,
                templateId: mode.occurrence.templateId,
              })
            : await createManualExpenseAction({
                ...common,
                billDate,
                categoryId,
                name,
                recordType,
              })
      if (!result.ok) setError(result.error)
      else {
        notifySuccess(dictionary, existing ? 'expenseUpdated' : occurrence ? 'billConfirmed' : 'expenseRecorded')
        onClose()
        router.refresh()
      }
    })
  }

  return (
    <Dialog open={Boolean(mode)} onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent size="xl" showCloseButton={!pending}>
        <DialogHeader>
          <DialogTitle>
            {mode?.kind === 'edit'
              ? dictionary.editExpense
              : mode?.kind === 'occurrence'
                ? dictionary.confirmBill
                : dictionary.addExpense}
          </DialogTitle>
          <DialogDescription>{quick ? dictionary.quickExpenseDescription : dictionary.expenseFormDescription}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={submit} aria-busy={pending}>
          <section className="grid gap-3 sm:grid-cols-2">
            <h3 className="text-sm font-medium sm:col-span-2">{dictionary.funding.expenseDetails}</h3>
            <div className="space-y-1.5">
              <Label htmlFor="expense-name">{dictionary.expenseName} *</Label>
              <Input id="expense-name" required maxLength={160} disabled={!!occurrence || pending}
                value={name} onChange={(event) => setName(event.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="expense-total">{dictionary.billTotal} ({market.currencyCode}) *</Label>
              <Input id="expense-total" inputMode="decimal" required value={total} disabled={pending}
                onChange={(event) => { setCashPaymentId(''); setTotal(event.target.value) }} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="expense-category">{dictionary.category} *</Label>
              <Select disabled={!!occurrence || pending} value={categoryId} onValueChange={(value) => setCategoryId(value || '')}>
                <SelectTrigger id="expense-category" className="w-full">
                  <SelectValue>{selectedCategoryName}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {categories.filter(({ active, id }) => active || id === categoryId).map((category) => (
                    <SelectItem key={category.id} value={category.id}>{category.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="expense-date">{dictionary.billDate} *</Label>
              <Input id="expense-date" type="date" max={quick ? today : undefined}
                required disabled={!!occurrence || pending} value={billDate} onChange={(event) => {
                  if (paidAt === billDate) {
                    setPaidAt(event.target.value)
                    setCashPaymentId('')
                  }
                  setBillDate(event.target.value)
                }} />
            </div>
            <ExpenseDetails dictionary={dictionary}>
              {!occurrence && existing?.recordType !== 'fixed' && <div className="space-y-1.5">
                <Label htmlFor="expense-record-type">{dictionary.type}</Label>
                <Select value={recordType} onValueChange={(value) => {
                  if (value) setRecordType(value as ManualExpenseRecordType)
                }}>
                  <SelectTrigger id="expense-record-type" className="w-full">
                    <SelectValue>{recordType === 'capital' ? dictionary.capitalExpenses : dictionary.variableExpenses}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="variable">{dictionary.variableExpenses}</SelectItem>
                    <SelectItem value="capital">{dictionary.capitalExpenses}</SelectItem>
                  </SelectContent>
                </Select>
              </div>}
              {market.taxMode === 'saudiVat' && <div className="space-y-1.5">
                <Label htmlFor="expense-vat">{dictionary.vatAmount}</Label>
                <Input id="expense-vat" inputMode="decimal" value={vat} onChange={(event) => setVat(event.target.value)} />
              </div>}
              <div className="space-y-1.5">
                <Label htmlFor="expense-vendor">{dictionary.vendor}</Label>
                <Input id="expense-vendor" maxLength={160} value={vendor} onChange={(event) => setVendor(event.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="expense-reference">{dictionary.reference}</Label>
                <Input id="expense-reference" maxLength={120} value={reference} onChange={(event) => setReference(event.target.value)} />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="expense-note">{dictionary.note}</Label>
                <Textarea id="expense-note" rows={2} maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} />
              </div>
            </ExpenseDetails>
          </section>
          <section className="border-t pt-4">
            <ProfitChoice dictionary={dictionary} value={affectsProfit} onChange={setAffectsProfit}
              disabled={pending} fixed={recordType === 'capital' ? dictionary.capitalExpenseDescription : undefined} />
          </section>
          <ExpensePaymentFields dictionary={dictionary} market={market} today={today} status={paymentStatus}
            method={paymentMethod} paidAt={paidAt} total={amountMinor ?? 0} pending={pending}
            funding={funding} linked={linked} linkId={cashPaymentId} matches={matchingPayments}
            lookup={matching} quick={quick} onFundingChange={setFunding} onLinkChange={setCashPaymentId}
            onStatusChange={(status) => { setPaymentStatus(status); setCashPaymentId('') }}
            onDateChange={(date) => { setPaidAt(date); setCashPaymentId('') }}
            onMethodChange={(method) => { setPaymentMethod(method); setCashPaymentId('') }} />
          {!categoryId && <p className="text-sm text-destructive sm:col-span-2" role="alert">{dictionary.noActiveExpenseCategory}</p>}
          {error && (
            <p className="text-sm text-destructive sm:col-span-2" role="alert">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="cancel" disabled={pending} onClick={onClose}>
              {dictionary.cancel}
            </Button>
            <Button type="submit" variant={mode?.kind === 'create' || quick ? 'add' : 'success'}
              disabled={pending || matching.pending || Boolean(matching.error) || !categoryId}>
              {pending ? dictionary.saving : dictionary.save}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
