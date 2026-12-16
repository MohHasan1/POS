import { Badge } from '@/components/ui/badge'
import type { Dictionary } from '@/lib/localization'
import type { InvoicePaymentStatus } from '@/lib/money-types'

const paymentStyles = {
  paid: { variant: 'success', label: 'paymentStatusPaid' },
  partial: { variant: 'warning', label: 'paymentStatusPartial' },
  unpaid: { variant: 'destructive', label: 'paymentStatusUnpaid' },
} as const

export function InvoicePaymentBadge({ status, dictionary, creditLabel }: {
  status: InvoicePaymentStatus
  dictionary: Dictionary
  creditLabel?: string
}) {
  const { variant, label } = paymentStyles[status]
  return <Badge variant={creditLabel ? 'secondary' : variant}>{creditLabel ?? dictionary[label]}</Badge>
}
