import Link from 'next/link'

import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatMarketDate, formatMarketDateTime } from '@/lib/calendar'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { formatMoney } from '@/lib/money'
import type { BuyingEstimate } from '@/lib/product-pricing'
import { isUnpricedCount } from '@/lib/stock-count-cost'
import { StockCostCorrectionDialog } from './StockCostCorrectionDialog'
import type { Product, StockMovement } from '@/payload-types'

import { StockCountHistoryAction } from './StockCountHistoryAction'

export function StockHistoryTable({ dictionary, market, rows, showProduct, manageProductId, deletedCounts, product, estimates, purgeCandidates }: {
  dictionary: Dictionary; market: MarketProfile; rows: StockMovement[]; showProduct?: boolean
  manageProductId?: string; deletedCounts?: boolean
  product?: Product; estimates?: Record<string, BuyingEstimate>
  purgeCandidates?: { ids: string[]; individual: string[] }
}) {
  const copy = dictionary.stock
  if (!rows.length) return <p className="rounded-lg bg-muted/30 p-5 text-sm text-muted-foreground">{deletedCounts ? copy.countHistory.emptyDeleted : copy.noHistory}</p>
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{dictionary.date}</TableHead>{showProduct && <TableHead>{dictionary.products}</TableHead>}
          <TableHead>{dictionary.type}</TableHead><TableHead>{dictionary.person}</TableHead>
          <TableHead className="text-right">{copy.change}</TableHead><TableHead className="text-right">{copy.balance}</TableHead>
          <TableHead className="text-right">{copy.shopCost}</TableHead>
          {manageProductId && <TableHead className="text-right">{dictionary.actions}</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.id}>
            <TableCell>
              {typeof row.purchase === 'object' && row.purchase?.supplierDate && (
                <p>{copy.supplierDate} · {formatMarketDate(row.purchase.supplierDate, market, market.locale)}</p>
              )}
              <span className={row.purchase ? 'text-xs text-muted-foreground' : undefined}>
                {row.purchase && copy.recordedOn + ' · '}{formatMarketDateTime(row.postedAt, market, market.locale)}
              </span>
            </TableCell>
            {showProduct && <TableCell>
              {typeof row.product === 'string' ? '—' : <Link className="font-medium underline underline-offset-4" href={`/stock/products/${row.product.id}`}>{row.product.nameEnglish}</Link>}
            </TableCell>}
            <TableCell>
              <p className="font-medium">{copy[row.kind]}</p>
              {row.creditNote && <Link className="mr-2 text-xs text-primary underline underline-offset-4" href={`/credit-notes/${typeof row.creditNote === 'string' ? row.creditNote : row.creditNote.id}`}>
                {typeof row.creditNote === 'string' ? dictionary.invoiceCredit.title : row.creditNote.number}
              </Link>}
              {row.invoice && <Link className="text-xs text-primary underline underline-offset-4" href={`/invoices/${typeof row.invoice === 'string' ? row.invoice : row.invoice.id}`}>
                {typeof row.invoice === 'string' ? dictionary.invoices : row.invoice.invoiceNumber}
              </Link>}
              {row.purchase && <Link className="text-xs text-primary underline underline-offset-4" href={`/stock/purchases/${typeof row.purchase === 'string' ? row.purchase : row.purchase.id}`}>
                {typeof row.purchase === 'string' ? copy.purchase : row.purchase.number}
              </Link>}
              {row.note && <p className="max-w-48 truncate text-xs text-muted-foreground" title={row.note}>{row.note}</p>}
            </TableCell>
            <TableCell>{row.personName || '—'}</TableCell>
            <TableCell className="text-right tabular-nums">{row.quantityPieces > 0 ? '+' : ''}{row.quantityPieces}</TableCell>
            <TableCell className="text-right tabular-nums">{row.balancePieces}</TableCell>
            <TableCell className="text-right tabular-nums">
              {row.quantityPieces > 0 && isUnpricedCount(row)
                ? <span className="text-muted-foreground">{copy.costNotSet}</span>
                : <>
                  {formatMoney(row.costMinor, market)}
                  {(!!row.estimatedPieces || (row.countCostSource && row.countCostSource !== 'manual' && row.countCostSource !== 'unpriced')) && <Badge variant="outline" className="ml-2">{copy.estimated}</Badge>}
                </>}
            </TableCell>
            {manageProductId && <TableCell className="text-right">
              {row.kind === 'count' && <div className="flex flex-wrap items-center justify-end gap-2">
                {product && estimates && row.quantityPieces > 0 && row.remainingPieces > 0 &&
                  <StockCostCorrectionDialog product={product} lot={row} estimates={estimates} dictionary={dictionary} market={market} />}
                <StockCountHistoryAction productId={manageProductId} movementId={row.id} restore={deletedCounts} dictionary={dictionary} />
                {deletedCounts && (purgeCandidates?.individual.includes(row.id)
                  ? <StockCountHistoryAction productId={manageProductId} movementId={row.id} purge dictionary={dictionary} />
                  : <span className="max-w-40 whitespace-normal text-xs text-muted-foreground">
                    {purgeCandidates?.ids.includes(row.id) ? copy.purgeGroupOnly : copy.purgeProtected}
                  </span>)}
              </div>}
            </TableCell>}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
