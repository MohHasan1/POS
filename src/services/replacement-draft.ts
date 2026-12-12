import type { CartItem, ReplacementDraft } from '@/components/checkout/checkout-cart'
import { creditEligible } from '@/lib/invoice-credit'
import { normalizedTranslations } from '@/lib/market'
import { moneyRelationId } from '@/lib/money-accounts'
import { stockUnits } from '@/lib/stock'
import type { Product } from '@/payload-types'

import { getInvoiceCreditContext } from './invoice-credits'
import { getInvoice } from './invoices'

export async function getReplacementDraft(id: string, products: Product[]): Promise<ReplacementDraft | null> {
  const invoice = await getInvoice(id)
  if (!invoice || !creditEligible(invoice)) return null
  const credit = await getInvoiceCreditContext(invoice)
  const creditMinor = credit.available.reduce((sum, { remaining }) => sum + remaining.net + remaining.vat, 0)
  if (!credit.tender.verified || !creditMinor) return null
  let missingItems = false
  const restoredPieces: Record<string, number> = {}
  const cart = credit.available.flatMap(({ item, remaining }) => {
    if (!remaining.quantity) return []
    const id = moneyRelationId(item.product)
    if (id && item.stock?.posted) {
      restoredPieces[id] = (restoredPieces[id] ?? 0) + remaining.quantity * (item.stock.piecesPerUnit ?? 1) / 1_000
    }
    const product = products.find(({ id: productId }) => id === productId)
    const unit = product?.trackStock ? stockUnits(product).find((unit) => unit.sell && unit.key === item.stock?.unitKey) : undefined
    if (id && !product || product?.trackStock && !unit) {
      missingItems = true
      return []
    }
    return [{
      key: item.id!,
      productId: product?.id,
      stockUnitKey: unit?.key,
      stockUnitName: unit?.name,
      piecesPerUnit: unit?.pieces,
      descriptionEnglish: product?.nameEnglish ?? item.descriptionEnglish,
      descriptionArabic: product?.nameArabic || item.descriptionArabic || item.descriptionEnglish,
      descriptionBangla: product?.nameBangla || item.descriptionBangla || undefined,
      translations: normalizedTranslations(product?.translations ?? item.translations),
      quantityMilliunits: remaining.quantity,
      unitPriceMinor: item.unitPriceMinor,
      lineSubtotalMinor: remaining.net,
      vatCategory: product?.vatCategory ?? item.vatCategory,
      priceIncludesVat: product?.priceIncludesVat ?? item.priceIncludesVat,
    } satisfies CartItem]
  })
  return {
    invoiceId: invoice.id, invoiceNumber: invoice.invoiceNumber,
    invoiceType: invoice.invoiceType === 'standard' ? 'standard' : 'simplified',
    buyer: {
      name: invoice.buyer?.name ?? undefined, address: invoice.buyer?.address ?? undefined,
      vatNumber: invoice.buyer?.vatNumber ?? undefined, identification: invoice.buyer?.identification ?? undefined,
    },
    employeeId: moneyRelationId(invoice.employee), personId: moneyRelationId(invoice.customerPerson) ?? credit.tender.personId,
    paidMinor: credit.tender.paidMinor, creditMinor, vatExcluded: credit.tender.vatExcluded,
    missingItems, cart, restoredPieces,
  }
}
