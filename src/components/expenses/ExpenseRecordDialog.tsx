'use client'

import { useRouter } from 'next/navigation'
import { type FormEvent, useState, useTransition } from 'react'

import { confirmExpenseOccurrenceAction, createManualExpenseAction, updateExpenseAction } from '@/actions/expenses'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import { fundingDraft, PaymentFundingFields, registerAmount } from '@/components/cash/PaymentFundingFields'
import { Checkbox } from '@/components/ui/checkbox'
import { Button } from '@/components/ui/button'
import { ChoiceGroup } from '@/components/ui/choice-group'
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

import { ExpensePaymentLink, useQuickExpensePayments } from './ExpensePaymentLink'

export const paymentMethodLabels = { cash: 'payrollCash', bank: 'payrollBank', other: 'payrollOther' } as const

export type RecordMode =
  | { kind: 'create' | 'quick' }
  | { expense: Expense; kind: 'edit' }
  | { kind: 'occurrence'; occurrence: DueExpenseOccurrence }
  | null

export function relationId(value: { id: string } | null | string | undefined) {
  return typeof value === 'string' ? value : value?.id
}

function ExpenseDetails({ quick, dictionary, children }: {
  quick: boolean
  dictionary: Dictionary
  children: React.ReactNode
}) {
  if (!quick) return <>{children}</>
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
  const [affectsProfit, setAffectsProfit] = useState(existing?.affectsProfit ?? occurrence?.affectsProfit ?? true)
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
      affectsProfit: recordType !== 'capital' && affectsProfit,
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
      <DialogContent size={quick ? 'xl' : 'wide'} showCloseButton={!pending}>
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
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={submit} aria-busy={pending}>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="expense-name">{dictionary.expenseName} *</Label>
            <Input
              id="expense-name"
              required
              maxLength={160}
              disabled={mode?.kind === 'occurrence'}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="expense-total">{dictionary.billTotal} ({market.currencyCode}) *</Label>
            <Input
              id="expense-total"
              inputMode="decimal"
              required
              value={total}
              onChange={(event) => {
                if (quick) setCashPaymentId('')
                setTotal(event.target.value)
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="expense-category">{dictionary.category} *</Label>
            <Select
              disabled={mode?.kind === 'occurrence'}
              value={categoryId}
              onValueChange={(value) => setCategoryId(value || '')}
            >
              <SelectTrigger id="expense-category" className="w-full">
                <SelectValue>{selectedCategoryName}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {categories
                  .filter(({ active, id }) => active || id === categoryId)
                  .map((category) => (
                    <SelectItem key={category.id} value={category.id}>
                      {category.name}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="expense-date">{dictionary.billDate} *</Label>
            <Input
              id="expense-date"
              type="date"
              max={quick ? today : undefined}
              required
              disabled={mode?.kind === 'occurrence'}
              value={billDate}
              onChange={(event) => {
                if (quick) setCashPaymentId('')
                setBillDate(event.target.value)
                if (quick || paymentStatus === 'paid') setPaidAt(event.target.value)
              }}
            />
          </div>
          {quick ? (
            <div className="space-y-1.5 sm:col-span-2">
              <Label>{dictionary.paymentMethod}</Label>
              <ChoiceGroup label={dictionary.paymentMethod} disabled={pending} className="grid grid-cols-2 sm:grid-cols-4"
                value={paymentStatus === 'unpaid' ? 'unpaid' : paymentMethod}
                options={[
                  { value: 'cash', label: dictionary.payrollCash },
                  { value: 'bank', label: dictionary.payrollBank },
                  { value: 'unpaid', label: dictionary.unpaid },
                  { value: 'other', label: dictionary.payrollOther },
                ]}
                onChange={(value) => {
                  setCashPaymentId('')
                  setPaymentStatus(value === 'unpaid' ? 'unpaid' : 'paid')
                  if (value !== 'unpaid') setPaymentMethod(value)
                }} />
            </div>
          ) : (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="expense-payment-status">{dictionary.paymentStatus}</Label>
                <Select
                  value={paymentStatus}
                  onValueChange={(value) => setPaymentStatus(value as ExpensePaymentStatus)}
                >
                  <SelectTrigger id="expense-payment-status" className="w-full">
                    <SelectValue>{paymentStatus === 'paid' ? dictionary.paid : dictionary.unpaid}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="unpaid">{dictionary.unpaid}</SelectItem>
                    <SelectItem value="paid">{dictionary.paid}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {paymentStatus === 'paid' && (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="expense-paid-at">{dictionary.paymentDate}</Label>
                    <Input
                      id="expense-paid-at"
                      type="date"
                      required
                      value={paidAt}
                      max={today}
                  onChange={(event) => {
                    setCashPaymentId('')
                    setPaidAt(event.target.value)
                  }}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="expense-payment-method">{dictionary.paymentMethod}</Label>
                    <Select
                      value={paymentMethod}
                      onValueChange={(value) => setPaymentMethod(value as typeof paymentMethod)}
                    >
                      <SelectTrigger id="expense-payment-method" className="w-full">
                        <SelectValue>{dictionary[paymentMethodLabels[paymentMethod]]}</SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="cash">{dictionary.payrollCash}</SelectItem>
                        <SelectItem value="bank">{dictionary.payrollBank}</SelectItem>
                        <SelectItem value="other">{dictionary.payrollOther}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </>
              )}
            </>
          )}
          {matching.pending && <p className="text-sm text-muted-foreground sm:col-span-2" role="status">{dictionary.loading}</p>}
          {matching.error && (
            <div className="flex items-center gap-2 sm:col-span-2" role="alert">
              <p className="text-sm text-destructive">{matching.error}</p>
              <Button type="button" variant="outline" onClick={matching.retry}>{dictionary.retryExpensePayments}</Button>
            </div>
          )}
          {paymentStatus === 'paid' && matchingPayments.length > 0 && (
            <ExpensePaymentLink dictionary={dictionary} payments={matchingPayments} value={cashPaymentId}
              onChange={(id) => { setCashPaymentId(id); setError('') }} required={quick} />
          )}
          {paymentStatus === 'paid' && <PaymentFundingFields dictionary={dictionary} market={market}
            method={paymentMethod} total={amountMinor ?? 0} disabled={pending || !!linked}
            draft={linked ? fundingDraft(market, linked.amountMinor, linked.registerMinor) : funding} onChange={setFunding} />}
          <Label className="flex items-start gap-2 sm:col-span-2">
            <Checkbox checked={recordType !== 'capital' && affectsProfit} disabled={pending || recordType === 'capital'}
              onCheckedChange={(checked) => setAffectsProfit(checked === true)} />
            <span>{dictionary.funding.affectsProfit}
              <span className="mt-1 block text-xs font-normal text-muted-foreground">
                {recordType === 'capital' ? dictionary.capitalExpenseDescription : dictionary.funding.profitHelp}
              </span>
            </span>
          </Label>
          <ExpenseDetails quick={quick} dictionary={dictionary}>
            {market.taxMode === 'saudiVat' && (
              <div className="space-y-1.5">
                <Label htmlFor="expense-vat">{dictionary.vatAmount}</Label>
                <Input
                  id="expense-vat"
                  inputMode="decimal"
                  value={vat}
                  onChange={(event) => setVat(event.target.value)}
                />
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="expense-vendor">{dictionary.vendor}</Label>
              <Input
                id="expense-vendor"
                maxLength={160}
                value={vendor}
                onChange={(event) => setVendor(event.target.value)}
              />
            </div>
            {(mode?.kind === 'create' || quick ||
              (mode?.kind === 'edit' && mode.expense.recordType !== 'fixed')) && (
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="expense-record-type">{dictionary.type} *</Label>
                <Select
                  value={recordType}
                  onValueChange={(value) => setRecordType(value as ManualExpenseRecordType)}
                >
                  <SelectTrigger id="expense-record-type" className="w-full">
                    <SelectValue>
                      {recordType === 'capital'
                        ? dictionary.capitalExpenses
                        : dictionary.variableExpenses}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="variable">{dictionary.variableExpenses}</SelectItem>
                    <SelectItem value="capital">{dictionary.capitalExpenses}</SelectItem>
                  </SelectContent>
                </Select>
                {recordType === 'capital' && (
                  <p className="text-xs text-muted-foreground">
                    {dictionary.capitalExpenseDescription}
                  </p>
                )}
              </div>
            )}
            {quick && paymentStatus === 'paid' && (
              <div className="space-y-1.5">
                <Label htmlFor="expense-paid-at">{dictionary.paymentDate}</Label>
                <Input
                  id="expense-paid-at"
                  type="date"
                  required
                  value={paidAt}
                  max={today}
                  onChange={(event) => {
                    setCashPaymentId('')
                    setPaidAt(event.target.value)
                  }}
                />
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="expense-reference">{dictionary.reference}</Label>
              <Input
                id="expense-reference"
                maxLength={120}
                value={reference}
                onChange={(event) => setReference(event.target.value)}
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="expense-note">{dictionary.note}</Label>
              <Textarea
                id="expense-note"
                maxLength={500}
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
            </div>
          </ExpenseDetails>
          {!categoryId && <p className="text-sm text-destructive sm:col-span-2" role="alert">{dictionary.noActiveExpenseCategory}</p>}
          {error && (
            <p className="text-sm text-destructive sm:col-span-2" role="alert">
              {error}
            </p>
          )}
          <DialogFooter className="sm:col-span-2">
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
