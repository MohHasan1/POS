import { ArrowLeft } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'

import { PageHeader } from '@/components/layout/PageHeader'
import { ProductImportExport } from '@/components/products/ProductImportExport'
import { buttonVariants } from '@/components/ui/button'
import { getDictionary } from '@/lib/localization'
import { requirePosAccess } from '@/lib/require-pos-access'

export const metadata: Metadata = { title: 'Import / Export Products' }

export default async function ProductImportExportPage() {
  await requirePosAccess('/products/import-export')
  const { dictionary } = await getDictionary()

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <PageHeader
        title={dictionary.importExportProducts}
        description={dictionary.importExportProductsDescription}
        navigation={
          <Link href="/products" className={buttonVariants({ variant: 'outline' })}>
            <ArrowLeft aria-hidden="true" />
            {dictionary.backToProducts}
          </Link>
        }
      />
      <ProductImportExport dictionary={dictionary} />
    </div>
  )
}
