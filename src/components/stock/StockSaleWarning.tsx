import type { Dictionary } from '@/lib/localization'

export function StockSaleWarning({ dictionary, products }: {
  dictionary: Dictionary
  products: readonly { id: string; nameEnglish: string }[]
}) {
  if (!products.length) return null
  return (
    <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
      {dictionary.stock.shortages.replace('{products}', products.map(({ nameEnglish }) => nameEnglish).join(', '))}
    </p>
  )
}
