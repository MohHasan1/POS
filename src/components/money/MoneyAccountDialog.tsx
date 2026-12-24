'use client'

import { toast } from '@/components/ui/sonner'
import { useRouter } from 'next/navigation'
import { type FormEvent, useState, useTransition } from 'react'

import { createMoneyAccountAction, createMoneyPersonAction, updateMoneyAccountAction } from '@/actions/money'
import { InvoiceVatCollectionField } from '@/components/money/InvoiceVatCollectionField'
import { MoneyPersonCombobox } from '@/components/money/MoneyPersonCombobox'
import { MoneyProductFields, readMoneyProductRow, type MoneyProductRow } from '@/components/money/MoneyProductFields'
import { MoneySupplierInvoicePicker } from '@/components/money/MoneySupplierInvoicePicker'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { toMarketDateInput } from '@/lib/calendar'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { invoiceCollectionAmount, isLoan, moneyKindLabel, moneyKinds, moneyRecordHref, moneyRelationId, supportsPayableProducts } from '@/lib/money-accounts'
import type { CashAccount } from '@/lib/cash'
import type { MoneyAccountView, MoneyRecordSummary, MoneyDirection, MoneyInvoiceOption, MoneyKind } from '@/lib/money-types'
import { LoanCashField } from './LoanCashField'
import { decimalToMinor, minorToDecimal } from '@/lib/money'
import type { MoneyPerson, Product } from '@/payload-types'

export function MoneyAccountDialog({
  accounts,
  dictionary,
  direction,
  invoices,
  initialInvoiceId,
  initialPersonId,
  list,
  market,
  onClose,
  products,
  people: initialPeople,
  today,
  view,
}: {
  accounts: MoneyRecordSummary[]
  dictionary: Dictionary
  direction: MoneyDirection
  invoices: MoneyInvoiceOption[]
  initialInvoiceId?: string
  initialPersonId?: string
  list?: string
  market: MarketProfile
  onClose: () => void
  products: Product[]
  people: MoneyPerson[]
  today: string
  view: MoneyAccountView | null | undefined
}) {
  const router = useRouter()
  const existing = view?.account
  const kinds = moneyKinds[direction]
  const [idempotencyKey] = useState(() => crypto.randomUUID())
  const [people, setPeople] = useState(initialPeople)
  const [kind, setKind] = useState<MoneyKind>(existing?.kind || (initialInvoiceId ? 'unpaidInvoice' : kinds[0]))
  const [personId, setPersonId] = useState(moneyRelationId(existing?.person) || initialPersonId || '')
  const [title, setTitle] = useState(existing?.title || '')
  const [openingCashAccount, setOpeningCashAccount] = useState<CashAccount>()
  const [invoiceId, setInvoiceId] = useState(moneyRelationId(existing?.invoice) || initialInvoiceId || '')
  const [excludeInvoiceVat, setExcludeInvoiceVat] = useState<boolean>()
  const [recordDate, setRecordDate] = useState(existing ? toMarketDateInput(existing.recordDate, market) : today)
  const [dueDate, setDueDate] = useState(existing?.dueDate ? toMarketDateInput(existing.dueDate, market) : '')
  const [amount, setAmount] = useState(existing ? minorToDecimal(existing.originalAmountMinor, market) : '')
  const [reference, setReference] = useState(existing?.reference || '')
  const [note, setNote] = useState(existing?.note || '')
  const [productRows, setProductRows] = useState<MoneyProductRow[]>(
    (existing?.products || []).map((row) => {
      const productId = moneyRelationId(row.product) || ''
      const product = products.find(({ id }) => id === productId)
      return {
        productId,
        quantity: String(row.quantityMilliunits / 1000),
        unitPrice: minorToDecimal(row.unitPriceMinor ?? product?.unitCostMinor ?? 0, market),
      }
    }),
  )
  const [quickPerson, setQuickPerson] = useState(false)
  const [newPersonName, setNewPersonName] = useState('')
  const [newPersonPhone, setNewPersonPhone] = useState('')
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()
  const selectedInvoice = kind === 'unpaidInvoice' ? invoices.find(({ id }) => id === invoiceId) : undefined
  const voidedAccount = selectedInvoice && accounts.find(({ account }) =>
    account.status === 'voided' && moneyRelationId(account.invoice) === selectedInvoice.id,
  )?.account
  const previousPerson = people.find(({ id, active }) => active && id === moneyRelationId(voidedAccount?.person))
  const selectedPersonId = personId || previousPerson?.id || ''
  const invoiceLocked = Boolean(existing?.invoice)
  const hasCashMovement = Boolean(existing?.openingCashAccount || view?.additions.some((entry) => entry.cashAccount))
  const personLocked = Boolean(view && (view.payments.length || view.additions.length || hasCashMovement))
  const linkedInvoice = typeof existing?.invoice === 'object' ? existing.invoice : selectedInvoice
  const canChooseInvoiceVat = Boolean(linkedInvoice && linkedInvoice.vatMinor > 0)
  const savedAccount = existing ?? voidedAccount
  const savedWithoutVat = Boolean(savedAccount && linkedInvoice && savedAccount.originalAmountMinor === invoiceCollectionAmount(linkedInvoice, true))
  const collectWithoutVat = excludeInvoiceVat ?? savedWithoutVat
  const linkedAmount = linkedInvoice && (!existing || excludeInvoiceVat !== undefined)
    ? invoiceCollectionAmount(linkedInvoice, collectWithoutVat)
    : invoiceLocked ? existing?.originalAmountMinor : undefined
  const canAddProducts = supportsPayableProducts(direction, kind)
  const parsedProducts = canAddProducts ? productRows.map((row) => readMoneyProductRow(row, market)) : []
  const calculatedProductTotalMinor = parsedProducts.reduce((total, row) => total + (row?.totalMinor ?? 0), 0)
  const usesProductTotal = parsedProducts.length > 0
  const shownDate = selectedInvoice ? toMarketDateInput(selectedInvoice.issuedAt, market) : recordDate
  const shownAmount = linkedAmount !== undefined
    ? minorToDecimal(linkedAmount, market)
    : usesProductTotal
      ? minorToDecimal(calculatedProductTotalMinor, market)
      : amount

  function addProduct(product: Product) {
    setProductRows((rows) => rows.some(({ productId }) => productId === product.id)
      ? rows
      : [...rows, {
          productId: product.id,
          quantity: '1',
          unitPrice: minorToDecimal(product.unitCostMinor ?? 0, market),
        }])
  }

  function quickCreatePerson() {
    setError('')
    startTransition(async () => {
      const result = await createMoneyPersonAction({ name: newPersonName, phone: newPersonPhone || undefined })
      if (!result.ok) return setError(result.error)
      if (!result.data) return setError(dictionary.genericError)
      toast.success(dictionary.notifications.created)
      const person: MoneyPerson = {
        active: true,
        createdAt: new Date().toISOString(),
        id: result.data.id,
        name: result.data.name,
        phone: newPersonPhone || null,
        updatedAt: new Date().toISOString(),
      }
      setPeople((current) => [...current, person].sort((a, b) => a.name.localeCompare(b.name)))
      setPersonId(person.id)
      setQuickPerson(false)
      setNewPersonName('')
      setNewPersonPhone('')
    })
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const originalAmountMinor = linkedAmount
      ?? (usesProductTotal ? calculatedProductTotalMinor : decimalToMinor(amount, market))
    if (!originalAmountMinor || originalAmountMinor < 1) return setError(dictionary.moneyAmountError)
    if (view && originalAmountMinor + view.totalAddedMinor - view.account.originalAmountMinor < view.paidMinor) {
      return setError(dictionary.amountBelowPaymentsReceived)
    }
    if (!parsedProducts.every((row) => row !== null)) return setError(dictionary.moneyAmountError)
    setError('')
    startTransition(async () => {
      const vatPreference = voidedAccount ? collectWithoutVat : excludeInvoiceVat
      const common = {
        title,
        dueDate: dueDate || undefined,
        excludeInvoiceVat: canChooseInvoiceVat ? vatPreference : undefined,
        kind,
        note: note || undefined,
        originalAmountMinor,
        personId: selectedPersonId,
        products: canAddProducts
          ? parsedProducts.map(({ productId, quantityMilliunits, unitPriceMinor }) => ({ productId, quantityMilliunits, unitPriceMinor }))
          : undefined,
        recordDate: shownDate,
        reference: reference || undefined,
      }
      if (existing) {
        const result = await updateMoneyAccountAction(existing.id, common)
        if (!result.ok) return setError(result.error)
        router.refresh()
      } else {
        const result = await createMoneyAccountAction({
            ...common,
            openingCashAccount: isLoan(kind) ? openingCashAccount : undefined,
            direction,
            idempotencyKey,
            invoiceId: kind === 'unpaidInvoice' ? invoiceId || undefined : undefined,
            restoreRevision: voidedAccount?.voidedAt ?? voidedAccount?.updatedAt,
          })
        if (!result.ok) return setError(result.error)
        if (!result.data) return setError(dictionary.genericError)
        router.push(moneyRecordHref(result.data.id, list))
      }
      toast.success(dictionary.saved)
      onClose()
    })
  }

  return (
    <Dialog open={view !== undefined} onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="wide">
        <DialogHeader>
          <DialogTitle>{existing ? dictionary.editMoneyRecord : direction === 'owedToUs' ? dictionary.addOwedToUs : dictionary.addWeOwe}</DialogTitle>
          <DialogDescription>{existing ? dictionary.moneyLedger.openingHelp : dictionary.moneyLedger.recordHelp}</DialogDescription>
        </DialogHeader>
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={submit}>
          <div className="space-y-1.5">
            <Label htmlFor="money-kind">{dictionary.type} *</Label>
            <Select value={kind} disabled={invoiceLocked || hasCashMovement} onValueChange={(value) => setKind(value as MoneyKind)}>
              <SelectTrigger id="money-kind" className="w-full"><SelectValue>{moneyKindLabel(kind, dictionary)}</SelectValue></SelectTrigger>
              <SelectContent>{kinds.map((value) => <SelectItem key={value} value={value}>{moneyKindLabel(value, dictionary)}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="money-person">{dictionary.person} *</Label>
            {personLocked ? <p className="py-2 text-sm">{existing?.personSnapshot.name}</p> : <div className="flex gap-2">
              <MoneyPersonCombobox dictionary={dictionary} id="money-person" placeholder={dictionary.searchPersonBalances}
                people={people.filter(({ active, id }) => active || id === selectedPersonId)} value={selectedPersonId}
                onChange={(person) => setPersonId(person?.id ?? '')} />
              <Button type="button" variant="add" size="icon" title={dictionary.createPerson} aria-label={dictionary.createPerson}
                aria-expanded={quickPerson} onClick={() => setQuickPerson((value) => !value)} />
            </div>}
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="money-title">{dictionary.moneyLedger.title}</Label>
            <Input id="money-title" value={title} maxLength={160} onChange={(event) => setTitle(event.target.value)} />
          </div>
          {!existing && isLoan(kind) && <LoanCashField dictionary={dictionary} account={openingCashAccount} onChange={setOpeningCashAccount} />}
          {quickPerson && (
            <div className="grid gap-3 rounded-lg bg-muted/50 p-3 sm:col-span-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
              <div className="space-y-1.5"><Label htmlFor="quick-person-name">{dictionary.person} *</Label><Input id="quick-person-name" value={newPersonName} maxLength={160} onChange={(event) => setNewPersonName(event.target.value)} /></div>
              <div className="space-y-1.5"><Label htmlFor="quick-person-phone">{dictionary.phoneOptional}</Label><Input id="quick-person-phone" value={newPersonPhone} maxLength={40} onChange={(event) => setNewPersonPhone(event.target.value)} /></div>
              <Button type="button" variant="add" disabled={pending || !newPersonName.trim()} onClick={quickCreatePerson}>{dictionary.create}</Button>
            </div>
          )}
          {direction === 'owedToUs' && kind === 'unpaidInvoice' && !existing && (
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="money-invoice">{dictionary.selectInvoice} *</Label>
              <Select value={invoiceId} onValueChange={(value) => {
                setInvoiceId(value || '')
                setExcludeInvoiceVat(undefined)
              }}>
                <SelectTrigger id="money-invoice" className="w-full"><SelectValue>{selectedInvoice ? `${selectedInvoice.invoiceNumber}${selectedInvoice.customerName ? ` · ${selectedInvoice.customerName}` : ''}` : dictionary.selectInvoice}</SelectValue></SelectTrigger>
                <SelectContent>{invoices.map((invoice) => <SelectItem key={invoice.id} value={invoice.id}>{invoice.invoiceNumber}{invoice.customerName ? ` · ${invoice.customerName}` : ''} · {minorToDecimal(invoice.totalMinor, market)}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          )}
          {canChooseInvoiceVat && (
            <InvoiceVatCollectionField checked={!collectWithoutVat} dictionary={dictionary}
              onChange={(includeVat) => setExcludeInvoiceVat(!includeVat)} />
          )}
          <div className="space-y-1.5"><Label htmlFor="money-record-date">{dictionary.moneyRecordDate} *</Label><Input id="money-record-date" type="date" required max={today} disabled={Boolean(selectedInvoice || existing?.invoice)} value={shownDate} onChange={(event) => setRecordDate(event.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="money-due-date">{dictionary.dueDateOptional}</Label><Input id="money-due-date" type="date" min={shownDate} value={dueDate} onChange={(event) => setDueDate(event.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="money-amount">{linkedAmount !== undefined ? dictionary.amountToCollect : dictionary.moneyLedger.opening} *</Label><Input id="money-amount" inputMode="decimal" required disabled={linkedAmount !== undefined || usesProductTotal} value={shownAmount} onChange={(event) => setAmount(event.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="money-reference">{kind === 'pastTransaction' ? dictionary.supplierInvoiceNumberOptional : dictionary.reference}</Label><Input id="money-reference" maxLength={120} value={reference} onChange={(event) => setReference(event.target.value)} /></div>
          {kind === 'pastTransaction' && !existing && <MoneySupplierInvoicePicker accounts={accounts} dictionary={dictionary} onOpen={onClose} />}
          {canAddProducts && (
            <MoneyProductFields
              dictionary={dictionary}
              market={market}
              products={products}
              rows={productRows}
              totalMinor={calculatedProductTotalMinor}
              onAdd={addProduct}
              onRemove={(productId) => setProductRows((rows) => rows.filter((row) => row.productId !== productId))}
              onUpdate={(productId, patch) => setProductRows((rows) =>
                rows.map((row) => row.productId === productId ? { ...row, ...patch } : row))}
            />
          )}
          <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="money-note">{dictionary.note}</Label><Textarea id="money-note" maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} /></div>
          {error && <p className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive sm:col-span-2" role="alert">{error}</p>}
          <DialogFooter className="sm:col-span-2">
            <Button type="button" variant="cancel" onClick={onClose}>{dictionary.cancel}</Button>
            <Button type="submit" variant={existing ? 'success' : 'add'} disabled={pending || !selectedPersonId || (kind === 'unpaidInvoice' && !existing && !selectedInvoice)}>
              {pending ? dictionary.saving : voidedAccount ? dictionary.restoreInvoiceBalance : dictionary.save}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
