import Link from 'next/link'

import { ProductInternalInfoButton } from '@/components/products/ProductInternalInfoButton'
import { TableCell } from '@/components/ui/table'
import type { Dictionary } from '@/lib/localization'
import type { ProductSummary } from '@/lib/pos-types'
import { stockProductHref } from '@/lib/stock'

export function ProductNameCell({ product, dictionary, numberLocale }: {
  product: ProductSummary
  dictionary: Dictionary
  numberLocale: string
}) {
  const { nameEnglish, internalInfo, id, trackStock } = product
  const count = product.stockOnHand ?? 0
  const copy = dictionary.stock
  const unit = Math.abs(count) === 1 ? copy.piece : copy.pieces

  return (
    <TableCell>
      <div className="flex max-w-80 items-center gap-1">
        <Link href={`/products/${encodeURIComponent(id)}`} prefetch={false}
          title={nameEnglish} className="min-w-0 truncate font-medium underline underline-offset-4">
          {nameEnglish}
        </Link>
        <ProductInternalInfoButton name={nameEnglish} info={internalInfo} dictionary={dictionary} />
      </div>
      {trackStock && (
        <Link href={stockProductHref(id)} prefetch={false} title={copy.unitEquivalents}
          className="mt-0.5 block w-fit rounded-sm text-xs tabular-nums text-muted-foreground underline-offset-2 hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
          <span className="sr-only">{nameEnglish} · </span>
          {copy.onHand} · {count.toLocaleString(numberLocale)} {unit.toLocaleLowerCase(numberLocale)}
        </Link>
      )}
    </TableCell>
  )
}
