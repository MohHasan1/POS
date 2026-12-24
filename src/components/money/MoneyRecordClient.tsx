'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'

import type { Dictionary, Locale } from '@/lib/localization'
import { marketLocale, type MarketProfile } from '@/lib/market'
import { formatMoney } from '@/lib/money'
import type { MoneyAccountView, MoneyLedgerRow } from '@/lib/money-types'
import type { MoneyPayment, MoneyPerson, Product } from '@/payload-types'
import { MoneyAccountDialog } from './MoneyAccountDialog'
import { MoneyAdditionDialog } from './MoneyAdditionDialog'
import { MoneyLedgerTable } from './MoneyLedgerTable'
import { MoneyPaymentAmountDialog } from './MoneyPaymentAmountDialog'
import { MoneyPaymentDialog } from './MoneyPaymentDialog'
import { MoneyRecordHeader } from './MoneyRecordHeader'
import { VoidMoneyEntryDialog } from './VoidMoneyEntryDialog'

type DialogState =
  | { kind: 'payment' | 'addition' | 'edit' }
  | { kind: 'editPayment'; payment: MoneyPayment }
  | { kind: 'void'; row: MoneyLedgerRow }

export function MoneyRecordClient({ view, rows, dictionary, locale, market, people, products, today }: {
  view: MoneyAccountView
  rows: MoneyLedgerRow[]
  dictionary: Dictionary
  locale: Locale
  market: MarketProfile
  people: MoneyPerson[]
  products: Product[]
  today: string
}) {
  const router = useRouter()
  const [dialog, setDialog] = useState<DialogState>()
  const onClose = () => setDialog(undefined)
  const { account, remainingMinor } = view
  const { direction } = account
  const editable = account.status === 'confirmed' && !account.stockPurchase && !view.credit
  const canVoid = editable && !view.paidMinor && !view.additions.some(({ status }) => status === 'confirmed')
  const displayLocale = marketLocale(market, locale)
  const money = (value: number) => formatMoney(value, market, displayLocale)

  return (
    <div className="space-y-5">
      <MoneyRecordHeader view={view} dictionary={dictionary} market={market} locale={displayLocale} money={money}
        onAdd={() => setDialog({ kind: 'addition' })}
        onPayment={() => setDialog({ kind: 'payment' })}
        onEdit={editable ? () => setDialog({ kind: 'edit' }) : undefined}
        onVoid={canVoid ? () => setDialog({ kind: 'void', row: rows[0] }) : undefined} />
      <MoneyLedgerTable rows={rows} account={account} dictionary={dictionary} market={market} locale={displayLocale} money={money}
        onEdit={editable && direction === 'owedToUs' ? (payment) => setDialog({ kind: 'editPayment', payment }) : undefined}
        onVoid={(row) => setDialog({ kind: 'void', row })} />
      {dialog?.kind === 'payment' && <MoneyPaymentDialog records={[view]} dictionary={dictionary} market={market} today={today} onClose={onClose} />}
      {dialog?.kind === 'addition' && <MoneyAdditionDialog view={view} dictionary={dictionary} market={market} today={today} onClose={onClose} />}
      {dialog?.kind === 'edit' && <MoneyAccountDialog accounts={[view]} view={view} direction={direction} dictionary={dictionary}
        invoices={[]} people={people} products={products} market={market} today={today} onClose={onClose} />}
      {dialog?.kind === 'editPayment' && <MoneyPaymentAmountDialog payment={dialog.payment} remainingMinor={remainingMinor}
        dictionary={dictionary} market={market} money={money} onClose={onClose} onSaved={() => { onClose(); router.refresh() }} />}
      {dialog?.kind === 'void' && <VoidMoneyEntryDialog row={dialog.row} dictionary={dictionary} onClose={onClose} />}
    </div>
  )
}
