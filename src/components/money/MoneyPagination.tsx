import { Button } from '@/components/ui/button'
import type { Dictionary } from '@/lib/localization'

export function MoneyPagination({ dictionary, page, totalPages, onPageChange }: {
  dictionary: Dictionary
  page: number
  totalPages: number
  onPageChange: (page: number) => void
}) {
  if (totalPages <= 1) return null

  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <span className="text-sm text-muted-foreground">
        {dictionary.pageOf.replace('{page}', String(page)).replace('{total}', String(totalPages))}
      </span>
      <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>
        {dictionary.previous}
      </Button>
      <Button size="sm" variant="outline" disabled={page >= totalPages} onClick={() => onPageChange(page + 1)}>
        {dictionary.next}
      </Button>
    </div>
  )
}
