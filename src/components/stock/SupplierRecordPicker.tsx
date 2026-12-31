import { useEffect, useState } from 'react'

import { supplierRecordOptionsAction } from '@/actions/stock'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { formatMoney } from '@/lib/money'

type RecordOption = Awaited<ReturnType<typeof supplierRecordOptionsAction>>[number]

export function SupplierRecordPicker({ personId, recordId, onChange, dictionary, market, disabled }: {
  personId: string
  recordId: string
  onChange: (id: string) => void
  dictionary: Dictionary
  market: MarketProfile
  disabled?: boolean
}) {
  const [records, setRecords] = useState<RecordOption[] | null>(null)
  const [error, setError] = useState(false)
  const copy = dictionary.purchaseDetails
  useEffect(() => {
    let active = true
    supplierRecordOptionsAction(personId).then((items) => {
      if (active) setRecords(items)
    }).catch(() => {
      if (active) setError(true)
    })
    return () => { active = false }
  }, [personId])

  if (error) return <p role="alert" className="text-destructive">{dictionary.genericError}</p>
  if (!records) return <p className="text-sm text-muted-foreground">{dictionary.loading}</p>
  if (!records.length) return <p className="text-sm text-muted-foreground">{copy.noRecords}</p>
  function label(record: RecordOption) {
    return [record.name, record.number, record.remainingMinor ? formatMoney(record.remainingMinor, market) : dictionary.paid]
      .filter(Boolean).join(' · ')
  }
  const picked = records.find(({ id }) => id === recordId)
  return (
    <div className="grid gap-1.5 sm:col-span-2">
      <Label htmlFor="supplier-record">{copy.chooseRecord}</Label>
      <Select disabled={disabled} value={recordId || 'new'} onValueChange={(id) => onChange(id === 'new' ? '' : id ?? '')}>
        <SelectTrigger id="supplier-record" className="w-full">
          <SelectValue>{picked ? label(picked) : copy.newRecord}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="new">{copy.newRecord}</SelectItem>
          {records.map((record) => <SelectItem value={record.id} key={record.id}>{label(record)}</SelectItem>)}
        </SelectContent>
      </Select>
      {picked && <p className="text-xs text-muted-foreground">{copy.newDelivery}</p>}
    </div>
  )
}
