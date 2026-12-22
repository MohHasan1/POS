import { SectionNavigation } from '@/components/ui/section-navigation'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { stockHref } from '@/lib/stock-query'
import type { BuyingEstimate } from '@/lib/product-pricing'
import type { Product, StockCostCorrection, StockMovement } from '@/payload-types'

import { StockCountHistoryAction } from './StockCountHistoryAction'
import { StockHistoryTable } from './StockHistoryTable'
import { StockCostCorrectionTable } from './StockCostCorrectionTable'
import { StockPagination } from './StockNavigation'

export function StockHistorySection({ dictionary, market, product, rows, page, totalPages, deleted, corrections, correctionRows, visibleCountTotal, estimates, purgeCandidates }: {
  dictionary: Dictionary
  market: MarketProfile
  product: Product
  estimates: Record<string, BuyingEstimate>
  corrections: boolean
  correctionRows: StockCostCorrection[]
  purgeCandidates?: { ids: string[]; individual: string[] }
  rows: StockMovement[]
  page: number
  totalPages: number
  deleted: boolean
  visibleCountTotal: number
}) {
  const productId = product.id
  const copy = dictionary.stock
  const path = `/stock/products/${encodeURIComponent(productId)}`
  const correctionsHref = stockHref(path, { history: 'cost-corrections' })
  const deletedHref = stockHref(path, { history: 'deleted' })

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{copy.history}</h2>
        {deleted && !!purgeCandidates?.ids.length && <StockCountHistoryAction productId={productId} dictionary={dictionary} purge />}
        {!deleted && !corrections && visibleCountTotal > 0 && <StockCountHistoryAction productId={productId} dictionary={dictionary} />}
      </div>
      <SectionNavigation label={copy.history} activeHref={corrections ? correctionsHref : deleted ? deletedHref : path} items={[
        { href: path, label: copy.countHistory.current },
        { href: deletedHref, label: copy.countHistory.deleted },
        { href: correctionsHref, label: copy.costCorrections },
      ]} />
      {corrections ? <StockCostCorrectionTable dictionary={dictionary} market={market} rows={correctionRows} /> :
        <StockHistoryTable dictionary={dictionary} market={market} rows={rows} manageProductId={productId} deletedCounts={deleted}
          product={product} estimates={estimates} purgeCandidates={purgeCandidates} />}
      <StockPagination dictionary={dictionary} page={page} total={totalPages}
        href={(value) => stockHref(path, { page: value, history: corrections ? 'cost-corrections' : deleted ? 'deleted' : undefined })} />
    </section>
  )
}
