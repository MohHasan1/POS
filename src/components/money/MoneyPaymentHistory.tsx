import { Receipt } from 'lucide-react'
import Link from 'next/link'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import type { Dictionary } from '@/lib/localization'
import { moneyRelationId } from '@/lib/money-accounts'
import type { MoneyPayment } from '@/payload-types'

export function MoneyPaymentHistory({ payments, dictionary, date, money, onEditAmount, onVoid }: {
  payments: MoneyPayment[]
  dictionary: Dictionary
  date: (value: string) => string
  money: (amount: number) => string
  onEditAmount?: (payment: MoneyPayment) => void
  onVoid?: (payment: MoneyPayment) => void
}) {
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">{dictionary.paymentHistory}</p>
      {payments.map((payment) => {
        const confirmed = payment.status === 'confirmed'
        const receiptId = moneyRelationId(payment.receiptVoucher)
        return (
          <div key={payment.id} className="flex flex-wrap items-center gap-3 rounded-lg bg-background p-2 text-sm">
            <span>{date(payment.paymentDate)}</span>
            <strong className="tabular-nums">{money(payment.amountMinor)}</strong>
            <span className="text-muted-foreground">{dictionary[`payment_${payment.paymentMethod}`]}</span>
            <Badge variant={confirmed ? 'secondary' : 'outline'}>{confirmed ? dictionary.confirmed : dictionary.voided}</Badge>
            {receiptId && (
              <Link href={`/receipt-vouchers/${receiptId}`} className="inline-flex items-center gap-1 text-primary underline underline-offset-4">
                <Receipt className="size-3" />{dictionary.receiptVouchers}
              </Link>
            )}
            <span className="flex-1" />
            {confirmed && onEditAmount && <Button size="sm" variant="outline" onClick={() => onEditAmount(payment)}>{dictionary.editPaymentAmount}</Button>}
            {confirmed && onVoid && <Button size="sm" variant="destructive" onClick={() => onVoid(payment)}>{dictionary.void}</Button>}
          </div>
        )
      })}
      {!payments.length && <p className="text-sm text-muted-foreground">{dictionary.noPayments}</p>}
    </div>
  )
}
