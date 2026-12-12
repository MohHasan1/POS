import Link from 'next/link'

export function CashInvoiceLink({ invoiceId, children }: { invoiceId: string; children: string }) {
  return (
    <Link
      href={`/invoices/${encodeURIComponent(invoiceId)}`}
      target="_blank"
      rel="noopener noreferrer"
      className="font-medium text-primary underline underline-offset-4"
    >
      {children}
    </Link>
  )
}
