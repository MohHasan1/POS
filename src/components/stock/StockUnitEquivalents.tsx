import type { Dictionary } from '@/lib/localization'
import { stockUnits } from '@/lib/stock'
import { stockUnitLabel } from '@/lib/stock-unit-definitions'
import { cn } from '@/lib/utils'
import type { Product } from '@/payload-types'

export function StockUnitEquivalents({ product, dictionary, locale, includeSinglePieceUnits, className }: {
  product: Pick<Product, 'id' | 'trackStock' | 'stockUnits' | 'priceMinor' | 'stockOnHand'>
  dictionary: Dictionary
  locale: string
  includeSinglePieceUnits?: boolean
  className?: string
}) {
  const units = stockUnits(product)
    .filter(({ pieces, buy, sell }) => (includeSinglePieceUnits || pieces > 1) && (buy || sell))
    .sort((a, b) => a.pieces - b.pieces || a.name.localeCompare(b.name, locale))
  if (!units.length) return null

  const onHand = product.stockOnHand ?? 0
  const absolute = Math.abs(onHand)
  const count = new Intl.NumberFormat(locale)
  const copy = dictionary.stock

  return (
    <ul aria-label={copy.unitEquivalents} className={cn('mt-1 space-y-0.5 text-xs text-muted-foreground tabular-nums', className)}>
      {units.map(({ key, name, pieces }) => {
        const whole = Math.floor(absolute / pieces)
        const loose = absolute % pieces
        const packs = `${count.format(whole)} × ${stockUnitLabel(name, pieces, copy.pieces)}`
        const loosePieces = `${count.format(loose)} ${(loose === 1 ? copy.piece : copy.pieces).toLocaleLowerCase(locale)}`
        const quantity = loose ? `${packs} + ${loosePieces}` : packs

        return <li key={key}>{onHand < 0 ? (loose ? `−(${quantity})` : `−${quantity}`) : quantity}</li>
      })}
    </ul>
  )
}
