import Link from 'next/link'
import { notFound } from 'next/navigation'
import { z } from 'zod'

import { PrintButton } from '@/components/invoices/PrintButton'
import { StockLabelDocument } from '@/components/stock/StockLabelDocument'
import { Button, buttonVariants } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { getDictionary } from '@/lib/localization'
import { requirePosAccess } from '@/lib/require-pos-access'
import { stockUnits } from '@/lib/stock'
import { stockUnitLabel } from '@/lib/stock-unit-definitions'
import { getStockProduct } from '@/services/stock'

export default async function StockLabelPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ unit?: string; format?: string; copies?: string }>
}) {
  const { id } = await params
  const query = await searchParams
  const productPath = `/stock/products/${id}`
  const path = productPath + '/label'
  await requirePosAccess(path, query)
  const [{ dictionary }, product] = await Promise.all([getDictionary(), getStockProduct(id)])
  if (!product) notFound()
  const unit = stockUnits(product).find(({ key }) => key === query.unit)
  if (!unit || (!unit.buy && !unit.sell)) notFound()
  const copy = dictionary.stock
  const unitLabel = stockUnitLabel(unit.name, unit.pieces, copy.pieces)
  const format = query.format === 'qr' ? 'qr' : 'barcode'
  const copies = z.coerce.number().int().min(1).max(30).catch(1).parse(query.copies)
  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap items-end justify-between gap-3">
        <Link href={productPath} className={buttonVariants({ variant: 'outline' })}>{product.nameEnglish}</Link>
        <form action={path} className="flex flex-wrap items-end gap-2">
          <Input type="hidden" name="unit" value={unit.key} />
          <Label className="grid gap-1.5">{copy.labelCopies}<Input type="number" name="copies" min={1} max={30} defaultValue={copies} className="w-20" /></Label>
          <Button type="submit" name="format" value="barcode" variant={format === 'barcode' ? 'secondary' : 'outline'}>{copy.barcode}</Button>
          <Button type="submit" name="format" value="qr" variant={format === 'qr' ? 'secondary' : 'outline'}>{copy.qr}</Button>
        </form>
        <PrintButton label={copy.printLabel} documentTitle={product.nameEnglish + ' - ' + unitLabel} />
      </div>
      <StockLabelDocument code={unit.code} name={product.nameEnglish} label={product.trackStock ? unitLabel : ''} copies={copies} format={format} />
    </div>
  )
}
