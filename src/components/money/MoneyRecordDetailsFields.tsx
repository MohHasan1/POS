import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import type { Dictionary } from '@/lib/localization'
import type { MoneyRecordDetails } from '@/lib/money-record-details'
import type { MoneyAccount } from '@/payload-types'

export function readRecordDetails(form: HTMLFormElement): MoneyRecordDetails {
  const fields = new FormData(form)
  return {
    title: String(fields.get('title') ?? ''),
    reference: String(fields.get('reference') ?? ''),
    note: String(fields.get('note') ?? ''),
  }
}

export function MoneyRecordDetailsFields({ account, dictionary, supplierReference }: {
  account?: MoneyAccount
  dictionary: Dictionary
  supplierReference?: boolean
}) {
  return (
    <>
      <Label className="grid gap-1.5">
        {dictionary.moneyLedger.title}
        <Input id="money-title" name="title" maxLength={160} defaultValue={account?.title ?? ''} />
      </Label>
      <Label className="grid gap-1.5">
        {supplierReference ? dictionary.supplierInvoiceNumberOptional : dictionary.reference}
        <Input id="money-reference" name="reference" maxLength={120} defaultValue={account?.reference ?? ''} />
      </Label>
      <Label className="grid gap-1.5 sm:col-span-2">
        {dictionary.moneyLedger.recordDescription}
        <Textarea id="money-note" name="note" maxLength={500} defaultValue={account?.note ?? ''} />
      </Label>
    </>
  )
}
