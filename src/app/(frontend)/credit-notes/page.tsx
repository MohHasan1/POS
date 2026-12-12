import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { Button, buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatMarketDateTime } from '@/lib/calendar'
import { getDictionary } from '@/lib/localization'
import { marketLocale } from '@/lib/market'
import { formatMoney } from '@/lib/money'
import { requirePosAccess } from '@/lib/require-pos-access'
import { getCreditHistory } from '@/services/invoice-credits'
import { getMarketContext } from '@/services/settings'

export const metadata: Metadata = { title: 'Credit Notes' }

export default async function CreditNotesPage({ searchParams }: { searchParams: Promise<{ page?: string; q?: string }> }) {
  const params = await searchParams
  await requirePosAccess('/credit-notes', params)
  const [{ dictionary, locale }, { profile }] = await Promise.all([getDictionary(), getMarketContext()])
  if (profile.countryCode !== 'SA') notFound()
  const copy = dictionary.invoiceCredit
  const query = typeof params.q === 'string' ? params.q.trim().slice(0, 120) : ''
  const requested = Number(params.page)
  const page = Number.isSafeInteger(requested) ? Math.max(1, requested) : 1
  const { docs, hasPrevPage, hasNextPage } = await getCreditHistory(page, query)
  const displayLocale = marketLocale(profile, locale)
  return (
    <section className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{copy.titlePlural}</h1>
        <Link href="/invoices" className={buttonVariants({ variant: 'outline' })}>{dictionary.invoices}</Link>
      </header>
      <Card>
        <form className="flex gap-2 p-3" role="search">
          <Input name="q" defaultValue={query} aria-label={copy.title} placeholder={copy.title} className="max-w-sm" />
          <Button type="submit" variant="outline">{dictionary.search}</Button>
        </form>
        <Table>
          <TableHeader><TableRow>
            <TableHead>{copy.title}</TableHead><TableHead>{copy.original}</TableHead><TableHead>{dictionary.date}</TableHead>
            <TableHead>{dictionary.type}</TableHead><TableHead className="text-right">{dictionary.total}</TableHead>
          </TableRow></TableHeader>
          <TableBody>
            {docs.map((note) => <TableRow key={note.id}>
              <TableCell><Link href={`/credit-notes/${note.id}`} className="text-primary underline underline-offset-4">{note.number}</Link></TableCell>
              <TableCell>{typeof note.invoice === 'string' ? '—' : <Link href={`/invoices/${note.invoice.id}`} className="underline underline-offset-4">{note.invoice.invoiceNumber}</Link>}</TableCell>
              <TableCell>{formatMarketDateTime(note.issuedAt, profile, displayLocale)}</TableCell>
              <TableCell>{copy[note.kind]}</TableCell>
              <TableCell className="text-right tabular-nums">{formatMoney(note.totalMinor, profile, displayLocale)}</TableCell>
            </TableRow>)}
            {!docs.length && <TableRow><TableCell colSpan={5} className="py-8 text-center text-muted-foreground">{copy.empty}</TableCell></TableRow>}
          </TableBody>
        </Table>
      </Card>
      {(hasPrevPage || hasNextPage) && <nav className="flex gap-2" aria-label={copy.titlePlural}>
        {hasPrevPage && <Link href={{ pathname: '/credit-notes', query: { page: page - 1, q: query } }} className={buttonVariants({ variant: 'outline', size: 'sm' })}>{dictionary.previous}</Link>}
        {hasNextPage && <Link href={{ pathname: '/credit-notes', query: { page: page + 1, q: query } }} className={buttonVariants({ variant: 'outline', size: 'sm' })}>{dictionary.next}</Link>}
      </nav>}
    </section>
  )
}
