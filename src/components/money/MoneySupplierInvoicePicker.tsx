'use client'

import Link from 'next/link'
import { useState } from 'react'

import { buttonVariants } from '@/components/ui/button'
import { Combobox, ComboboxContent, ComboboxInput, ComboboxInputGroup, ComboboxItem, ComboboxTrigger } from '@/components/ui/combobox'
import { Label } from '@/components/ui/label'
import type { Dictionary } from '@/lib/localization'
import { moneyRecordHref } from '@/lib/money-accounts'
import type { MoneyRecordSummary } from '@/lib/money-types'

type SupplierInvoice = {
  id: string
  number: string
  person: string
  recordNumber: string
  reference?: string | null
}

export function MoneySupplierInvoicePicker({ accounts, dictionary, onOpen }: {
  accounts: MoneyRecordSummary[]
  dictionary: Dictionary
  onOpen: () => void
}) {
  const [selected, setSelected] = useState<SupplierInvoice | null>(null)
  const invoices = accounts.flatMap(({ account, derivedStatus, remainingMinor }) => {
    const purchase = account.stockPurchase
    if (!purchase || typeof purchase === 'string' || derivedStatus === 'voided' || remainingMinor <= 0) return []
    return [{
      id: account.id,
      number: purchase.number,
      person: account.personSnapshot.name,
      recordNumber: account.recordNumber,
      reference: purchase.reference,
    }]
  })
  if (!invoices.length) return null

  return (
    <div className="space-y-1.5 sm:col-span-2">
      <Label htmlFor="money-supplier-invoice">{dictionary.findSavedSupplierInvoice}</Label>
      <div className="flex flex-wrap gap-2">
        <div className="min-w-48 flex-1">
          <Combobox
            items={invoices}
            value={selected}
            isItemEqualToValue={(item, value) => item.recordNumber === value.recordNumber}
            itemToStringLabel={(item) => item.reference || item.number}
            filter={(item, query) => {
              const search = query.trim().toLocaleLowerCase()
              return [item.number, item.person, item.reference].some((value) => value?.toLocaleLowerCase().includes(search))
            }}
            onValueChange={setSelected}
          >
            <ComboboxInputGroup>
              <ComboboxInput id="money-supplier-invoice" placeholder={dictionary.searchSupplierInvoices} />
              <ComboboxTrigger aria-label={dictionary.findSavedSupplierInvoice} />
            </ComboboxInputGroup>
            <ComboboxContent emptyText={dictionary.noSavedSupplierInvoices}>
              {(item: SupplierInvoice) => (
                <ComboboxItem key={item.recordNumber} value={item}>
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{item.reference || item.number}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {item.person}{item.reference && ` · ${item.number}`}
                    </span>
                  </span>
                </ComboboxItem>
              )}
            </ComboboxContent>
          </Combobox>
        </div>
        {selected && (
          <Link
            className={buttonVariants({ variant: 'outline' })}
            href={moneyRecordHref(selected.id)}
            onClick={onOpen}
          >
            {dictionary.openSupplierBalance}
          </Link>
        )}
      </div>
    </div>
  )
}
