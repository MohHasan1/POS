import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { Dictionary } from '@/lib/localization'
import type { ProductSummary } from '@/lib/pos-types'

export function ProductOverview({ products, dictionary, numberLocale }: {
  products: ProductSummary[]
  dictionary: Dictionary
  numberLocale: string
}) {
  const active = products.filter((product) => product.active).length
  const metrics = [
    { label: dictionary.productOverview.total, value: products.length },
    { label: dictionary.active, value: active },
    { label: dictionary.inactive, value: products.length - active },
    { label: dictionary.productOverview.stockTracked, value: products.filter((product) => product.trackStock).length },
  ]
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {metrics.map(({ label, value }) => (
        <Card key={label}>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-muted-foreground">{label}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xl font-semibold tabular-nums">{value.toLocaleString(numberLocale)}</p>
          </CardContent>
        </Card>
      ))}
    </div>
  )
}
