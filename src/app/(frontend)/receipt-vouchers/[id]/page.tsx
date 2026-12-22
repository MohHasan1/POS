import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { cache } from 'react'

import { PrintButton } from '@/components/invoices/PrintButton'
import { IssueReceiptVoucherButton } from '@/components/receipt-vouchers/IssueReceiptVoucherButton'
import { ReceiptVoucherForm } from '@/components/receipt-vouchers/ReceiptVoucherForm'
import { ReceiptVoucherStatusBadge } from '@/components/receipt-vouchers/ReceiptVoucherStatusBadge'
import { ReceiptVoucherTemplate } from '@/components/receipt-vouchers/ReceiptVoucherTemplate'
import { BangladeshReceiptVoucherTemplate } from '@/components/receipt-vouchers/BangladeshReceiptVoucherTemplate'
import { VoidReceiptVoucherForm } from '@/components/receipt-vouchers/VoidReceiptVoucherForm'
import { buttonVariants } from '@/components/ui/button'
import { ActionGroups } from '@/components/ui/action-groups'
import { getDictionary } from '@/lib/localization'
import { readPosAccess, requirePosAccess } from '@/lib/require-pos-access'
import { getDocumentMarket } from '@/lib/market'
import { toMarketDateInputValue } from '@/lib/receipt-voucher'
import { cn } from '@/lib/utils'
import { getReceiptVoucher } from '@/services/receipt-vouchers'

const getPageVoucher = cache(getReceiptVoucher)

type ReceiptVoucherPageProps = {
  params: Promise<{ id: string }>
  searchParams: Promise<{ edit?: string }>
}

export async function generateMetadata({ params }: ReceiptVoucherPageProps): Promise<Metadata> {
  if (!(await readPosAccess()).unlocked) return { title: 'Receipt Voucher' }
  const { id } = await params
  const voucher = await getPageVoucher(id)
  return { title: { absolute: voucher?.voucherNumber || 'Receipt Voucher' } }
}

export default async function ReceiptVoucherPage({
  params,
  searchParams,
}: ReceiptVoucherPageProps) {
  const { id } = await params
  await requirePosAccess(`/receipt-vouchers/${encodeURIComponent(id)}`, await searchParams)
  const [{ edit }, voucher, { dictionary }] = await Promise.all([
    searchParams,
    getPageVoucher(id),
    getDictionary(),
  ])
  if (!voucher) notFound()
  const market = getDocumentMarket(voucher)
  const editing = edit === '1' && voucher.status === 'draft'

  return (
    <div className="space-y-4">
      <ActionGroups className="no-print justify-between" navigation={<>
        <Link href="/receipt-vouchers" className={cn(buttonVariants({ variant: 'outline' }))}>
          {dictionary.backToReceiptVouchers}
        </Link>
          {voucher.status === 'draft' && !editing && (
            <Link
              href={`/receipt-vouchers/${voucher.id}?edit=1`}
              className={cn(buttonVariants({ variant: 'outline' }))}
            >
              {dictionary.editVoucher}
            </Link>
          )}
        </>} actions={<>
          <ReceiptVoucherStatusBadge dictionary={dictionary} status={voucher.status} />
          {voucher.status === 'draft' && !editing && (
            <IssueReceiptVoucherButton dictionary={dictionary} id={voucher.id} />
          )}
          {voucher.status !== 'voided' && !editing && (
            <VoidReceiptVoucherForm dictionary={dictionary} id={voucher.id} />
          )}
          {!editing && (
            <PrintButton documentTitle={voucher.voucherNumber} label={dictionary.print} />
          )}
        </>} />
      {editing ? (
        <section className="rounded-lg border bg-background p-4 sm:p-5">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h1 className="font-semibold">
              {dictionary.editVoucher}: {voucher.voucherNumber}
            </h1>
            <Link
              href={`/receipt-vouchers/${voucher.id}`}
              className={cn(buttonVariants({ size: 'sm', variant: 'cancel' }))}
            >
              {dictionary.cancel}
            </Link>
          </div>
          <ReceiptVoucherForm
            defaultDate={toMarketDateInputValue(voucher.voucherDate, market)}
            dictionary={dictionary}
            market={market}
            voucher={voucher}
          />
        </section>
      ) : (
        market.countryCode === 'BD' ? (
          <BangladeshReceiptVoucherTemplate voucher={voucher} />
        ) : (
          <ReceiptVoucherTemplate voucher={voucher} />
        )
      )}
    </div>
  )
}
