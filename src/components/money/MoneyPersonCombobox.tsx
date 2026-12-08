'use client'

import { Combobox, ComboboxContent, ComboboxInput, ComboboxInputGroup, ComboboxItem, ComboboxTrigger } from '@/components/ui/combobox'
import type { Dictionary } from '@/lib/localization'
import type { MoneyPerson } from '@/payload-types'

export function MoneyPersonCombobox({ dictionary, id, onChange, people, placeholder, value }: {
  dictionary: Dictionary
  id: string
  onChange: (person: MoneyPerson | null) => void
  people: MoneyPerson[]
  placeholder?: string
  value: string
}) {
  return (
    <Combobox
      items={people}
      value={people.find((person) => person.id === value) ?? null}
      itemToStringLabel={(person: MoneyPerson) => person.name}
      filter={(person: MoneyPerson, query) => {
        const search = query.trim().toLocaleLowerCase()
        return person.name.toLocaleLowerCase().includes(search) || Boolean(person.phone?.toLocaleLowerCase().includes(search))
      }}
      onValueChange={onChange}
    >
      <ComboboxInputGroup className="min-w-0 flex-1 bg-background">
        <ComboboxInput id={id} placeholder={placeholder ?? dictionary.selectPerson} />
        <ComboboxTrigger aria-label={dictionary.selectPerson} />
      </ComboboxInputGroup>
      <ComboboxContent emptyText={dictionary.noPeople}>
        {(person: MoneyPerson) => (
          <ComboboxItem key={person.id} value={person}>
            <span className="min-w-0">
              <span className="block truncate font-medium">{person.name}</span>
              {person.phone && <span className="block truncate text-xs text-muted-foreground">{person.phone}</span>}
            </span>
          </ComboboxItem>
        )}
      </ComboboxContent>
    </Combobox>
  )
}
