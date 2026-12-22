import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatMarketDateTime } from '@/lib/calendar'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { formatStockRate } from '@/lib/stock-cost-rate'
import { formatMoney } from '@/lib/money'
import { buyingPriceSourceLabel } from '@/lib/product-pricing'
import type { StockCostCorrection } from '@/payload-types'

export function StockCostCorrectionTable({ dictionary, market, rows }: {
  dictionary: Dictionary; market: MarketProfile; rows: StockCostCorrection[]
}) {
  const copy = dictionary.stock
  if (!rows.length) return <p className="rounded-lg bg-muted/30 p-5 text-sm text-muted-foreground">{copy.noCostCorrections}</p>
  return (
    <Table>
      <TableHeader><TableRow>
        <TableHead>{dictionary.date}</TableHead>
        <TableHead>{copy.costUnit}</TableHead>
        <TableHead className="text-right">{copy.remainingPieces}</TableHead>
        <TableHead className="text-right">{copy.currentCost}</TableHead>
        <TableHead className="text-right">{copy.proposedCost}</TableHead>
        <TableHead>{dictionary.reason}</TableHead>
      </TableRow></TableHeader>
      <TableBody>{rows.map((row) => (
        <TableRow key={row.id}>
          <TableCell>{formatMarketDateTime(row.postedAt, market, market.locale)}</TableCell>
          <TableCell>
            <p>{formatStockRate(row.unitCostMinor, row.unitCostSubminor, market, market.locale)} / {row.unitName} ({row.piecesPerUnit} {copy.pieces})</p>
            <p className="text-xs text-muted-foreground">{row.source === 'manual' ? copy.manualPrice : buyingPriceSourceLabel(dictionary.productDetails, row.source)}</p>
          </TableCell>
          <TableCell className="text-right">{row.remainingPieces}</TableCell>
          <TableCell className="text-right">{formatMoney(row.previousCostMinor, market)}</TableCell>
          <TableCell className="text-right font-medium">{formatMoney(row.newCostMinor, market)}</TableCell>
          <TableCell className="whitespace-normal">{row.note || '—'}</TableCell>
        </TableRow>
      ))}</TableBody>
    </Table>
  )
}
