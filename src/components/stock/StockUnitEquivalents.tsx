import type { Dictionary } from '@/lib/localization'
import { stockUnits } from '@/lib/stock'
import type { Product } from '@/payload-types'

export function StockUnitEquivalents({ product, dictionary, locale }: {
  product: Pick<Product, 'id' | 'trackStock' | 'stockUnits' | 'priceMinor' | 'stockOnHand'>
  dictionary: Dictionary
  locale: string
}) {
  const units = stockUnits(product).filter(({ pieces, buy, sell }) => pieces > 1 && (buy || sell))
  if (!units.length) return null

  const onHand = product.stockOnHand ?? 0
  const absolute = Math.abs(onHand)
  const count = new Intl.NumberFormat(locale)
  const copy = dictionary.stock

  return (
    <ul aria-label={copy.unitEquivalents} className="mt-1 space-y-0.5 text-xs text-muted-foreground tabular-nums">
      {units.map(({ key, name, pieces }) => {
        const whole = Math.floor(absolute / pieces)
        const loose = absolute % pieces
        const packs = `${count.format(whole)} × ${name}`
        const loosePieces = `${count.format(loose)} ${(loose === 1 ? copy.piece : copy.pieces).toLocaleLowerCase(locale)}`
        const quantity = loose ? `${packs} + ${loosePieces}` : packs

        return <li key={key}>{onHand < 0 ? (loose ? `−(${quantity})` : `−${quantity}`) : quantity}</li>
      })}
    </ul>
  )
}
