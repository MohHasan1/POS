'use client'

import { Pencil, Search } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { type FormEvent, useState, useTransition } from 'react'

import { saveProductCategoryAction, setProductCategoryArchivedAction } from '@/actions/product-categories'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { Dictionary } from '@/lib/localization'
import type { ProductCategorySummary } from '@/lib/product-categories'

export function ProductCategoryManager({ dictionary, categories, counts, numberLocale }: {
  dictionary: Dictionary
  categories: ProductCategorySummary[]
  counts: Record<string, number>
  numberLocale: string
}) {
  const router = useRouter()
  const copy = dictionary.productCategories
  const [search, setSearch] = useState('')
  const [editor, setEditor] = useState<ProductCategorySummary | 'new' | null>(null)
  const [archive, setArchive] = useState<ProductCategorySummary | null>(null)
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()
  const filtered = categories.filter(({ name }) => name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()))

  function openEditor(category: ProductCategorySummary | 'new') {
    setError('')
    setEditor(category)
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = String(new FormData(event.currentTarget).get('name') ?? '')
    setError('')
    startTransition(async () => {
      const result = await saveProductCategoryAction({ id: editor && editor !== 'new' ? editor.id : undefined, name })
      if (!result.ok) { setError(result.error); return }
      setEditor(null)
      router.refresh()
    })
  }

  function toggleArchived() {
    if (!archive) return
    setError('')
    startTransition(async () => {
      const result = await setProductCategoryArchivedAction(archive.id, !archive.archived)
      if (!result.ok) { setError(result.error); return }
      setArchive(null)
      router.refresh()
    })
  }

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:max-w-sm">
          <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-2 size-4 text-muted-foreground" />
          <Input type="search" className="pl-8" aria-label={dictionary.search} placeholder={copy.search}
            value={search} onChange={(event) => setSearch(event.target.value)} />
        </div>
        <Button variant="add" size="lg" onClick={() => openEditor('new')}>{copy.create}</Button>
      </div>
      <Table>
        <TableHeader><TableRow>
          <TableHead>{copy.category}</TableHead>
          <TableHead className="text-right">{dictionary.products}</TableHead>
          <TableHead>{dictionary.status}</TableHead>
          <TableHead className="text-right">{dictionary.actions}</TableHead>
        </TableRow></TableHeader>
        <TableBody>
          {filtered.map((category) => (
            <TableRow key={category.id}>
              <TableCell className="font-medium max-w-80 truncate" title={category.name}>{category.name}</TableCell>
              <TableCell className="text-right tabular-nums">{(counts[category.id] ?? 0).toLocaleString(numberLocale)}</TableCell>
              <TableCell><Badge variant={category.archived ? 'outline' : 'success'}>{category.archived ? copy.archived : dictionary.active}</Badge></TableCell>
              <TableCell className="text-right">
                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="outline" onClick={() => openEditor(category)}><Pencil aria-hidden="true" />{dictionary.edit}</Button>
                  <Button size="sm" variant={category.archived ? 'outline' : 'destructive-subtle'}
                    onClick={() => { setError(''); setArchive(category) }}>
                    {category.archived ? copy.restore : copy.archive}
                  </Button>
                </div>
              </TableCell>
            </TableRow>
          ))}
          {!filtered.length && <TableEmpty colSpan={4}>{copy.empty}</TableEmpty>}
        </TableBody>
      </Table>
      <Dialog open={editor !== null} onOpenChange={(open) => { if (!open && !pending) setEditor(null) }}>
        {editor && <DialogContent>
          <DialogHeader>
            <DialogTitle>{editor === 'new' ? copy.create : copy.edit}</DialogTitle>
            <DialogDescription>{copy.description}</DialogDescription>
          </DialogHeader>
          <form onSubmit={save} className="space-y-4">
            <Label className="grid gap-1.5">{copy.name}
              <Input name="name" maxLength={80} required defaultValue={editor === 'new' ? '' : editor.name} />
            </Label>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <DialogFooter>
              <Button type="button" variant="cancel" disabled={pending} onClick={() => setEditor(null)}>{dictionary.cancel}</Button>
              <Button type="submit" variant="success" disabled={pending}>{pending ? dictionary.saving : dictionary.save}</Button>
            </DialogFooter>
          </form>
        </DialogContent>}
      </Dialog>
      <Dialog open={archive !== null} onOpenChange={(open) => { if (!open && !pending) setArchive(null) }}>
        {archive && <ConfirmationDialog
          title={archive.archived ? copy.restore : copy.archive}
          description={(archive.archived ? copy.restoreWarning : copy.archiveWarning).replace('{name}', () => archive.name)}
          cancelLabel={dictionary.cancel} confirmLabel={archive.archived ? copy.restore : copy.archive}
          destructive={!archive.archived} confirmDisabled={pending} onConfirm={toggleArchived}
        >
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </ConfirmationDialog>}
      </Dialog>
    </section>
  )
}
