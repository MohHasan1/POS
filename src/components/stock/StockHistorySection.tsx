import { SectionNavigation } from '@/components/ui/section-navigation'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { stockHref } from '@/lib/stock-query'
import type { StockMovement } from '@/payload-types'

import { StockCountHistoryAction } from './StockCountHistoryAction'
import { StockHistoryTable } from './StockHistoryTable'
import { StockPagination } from './StockNavigation'

export function StockHistorySection({ dictionary, market, productId, rows, page, totalPages, deleted, visibleCountTotal }: {
  dictionary: Dictionary
  market: MarketProfile
  productId: string
  rows: StockMovement[]
  page: number
  totalPages: number
  deleted: boolean
  visibleCountTotal: number
}) {
  const copy = dictionary.stock
  const path = `/stock/products/${encodeURIComponent(productId)}`
  const deletedHref = stockHref(path, { history: 'deleted' })

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{copy.history}</h2>
        {!deleted && visibleCountTotal > 0 && <StockCountHistoryAction productId={productId} dictionary={dictionary} />}
      </div>
      <SectionNavigation label={copy.history} activeHref={deleted ? deletedHref : path} items={[
        { href: path, label: copy.countHistory.current },
        { href: deletedHref, label: copy.countHistory.deleted },
      ]} />
      <StockHistoryTable dictionary={dictionary} market={market} rows={rows} manageProductId={productId} deletedCounts={deleted} />
      <StockPagination dictionary={dictionary} page={page} total={totalPages}
        href={(value) => stockHref(path, { page: value, history: deleted ? 'deleted' : undefined })} />
    </section>
  )
}
