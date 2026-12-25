import { useEffect, useRef, useState } from 'react'

import { Combobox, ComboboxContent, ComboboxItem, ComboboxMenuTrigger } from '@/components/ui/combobox'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { Dictionary } from '@/lib/localization'
import { allCategories } from '@/lib/product-categories'

type CategoryOption = { id: string; name: string }

export function CheckoutCategoryTabs({ options, value, onChange, dictionary }: {
  options: CategoryOption[]
  value: string
  onChange: (value: string) => void
  dictionary: Dictionary
}) {
  const container = useRef<HTMLDivElement>(null)
  const [limit, setLimit] = useState(4)
  useEffect(() => {
    const element = container.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width
      setLimit(width < 420 ? 1 : width < 550 ? 2 : width < 670 ? 3 : 4)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const more = options.slice(limit)
  const selected = more.find(({ id }) => id === value)
  const copy = dictionary.productSearch
  const tabs = [{ id: allCategories, name: dictionary.productCategories.all }, ...options.slice(0, limit)]
  return (
    <div ref={container} className="flex min-w-0 items-center gap-1.5">
      <Tabs value={value} onValueChange={(next) => onChange(String(next))} className="min-w-0">
        <TabsList className="flex flex-nowrap bg-transparent p-0" aria-label={dictionary.productCategories.category}>
          {tabs.map(({ id, name }) => (
            <TabsTrigger key={id} value={id} title={name} className="min-w-0 px-2.5">
              <span className="truncate">{name}</span>
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {more.length > 0 && (
        <Combobox items={more} value={selected ?? null} itemToStringLabel={(option) => option.name}
          isItemEqualToValue={(a, b) => a.id === b.id} onValueChange={(next) => onChange(next?.id ?? allCategories)}>
          <ComboboxMenuTrigger className="h-9 max-w-[40%] min-w-0" title={selected?.name ?? copy.more}
            aria-label={selected ? `${dictionary.productCategories.category} · ${selected.name}` : copy.more}
            active={!!selected}>
            <span className="truncate">{selected?.name ?? copy.more}</span>
          </ComboboxMenuTrigger>
          <ComboboxContent className="w-64" searchLabel={copy.searchCategories} emptyText={copy.noCategories}>
            {(item: CategoryOption) => <ComboboxItem key={item.id} value={item}>
              <span className="wrap-anywhere">{item.name}</span>
            </ComboboxItem>}
          </ComboboxContent>
        </Combobox>
      )}
    </div>
  )
}
