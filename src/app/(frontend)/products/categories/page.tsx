import type { Metadata } from 'next'
import Link from 'next/link'

import { PageHeader } from '@/components/layout/PageHeader'
import { ProductCategoryManager } from '@/components/products/ProductCategoryManager'
import { buttonVariants } from '@/components/ui/button'
import { getDictionary } from '@/lib/localization'
import { productCategoryId } from '@/lib/product-categories'
import { requirePosAccess } from '@/lib/require-pos-access'
import { getProductCategories } from '@/services/product-categories'
import { getProducts } from '@/services/products'

export const metadata: Metadata = { title: 'Product Categories' }

export default async function ProductCategoriesPage() {
  await requirePosAccess('/products/categories')
  const [{ dictionary, locale }, categories, products] = await Promise.all([
    getDictionary(), getProductCategories(), getProducts(true),
  ])
  const counts: Record<string, number> = {}
  for (const product of products) {
    const id = productCategoryId(product.category)
    if (id) counts[id] = (counts[id] ?? 0) + 1
  }
  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <PageHeader title={dictionary.productCategories.title} description={dictionary.productCategories.description}
        navigation={<Link href="/products" className={buttonVariants({ variant: 'outline' })}>{dictionary.products}</Link>} />
      <ProductCategoryManager dictionary={dictionary} categories={categories} counts={counts} numberLocale={locale} />
    </div>
  )
}
