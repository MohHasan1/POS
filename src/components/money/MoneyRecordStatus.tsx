import { Badge } from '@/components/ui/badge'
import type { Dictionary } from '@/lib/localization'
import type { MoneyDerivedStatus } from '@/lib/money-types'

export function MoneyRecordStatus({ status, dictionary }: { status: MoneyDerivedStatus; dictionary: Dictionary }) {
  const labels = {
    open: dictionary.moneyStatusOpen,
    overdue: dictionary.moneyStatusOverdue,
    paid: dictionary.moneyStatusPaid,
    voided: dictionary.voided,
  }
  const variants = { open: 'secondary', overdue: 'warning', paid: 'success', voided: 'destructive' } as const
  return <Badge variant={variants[status]}>{labels[status]}</Badge>
}
