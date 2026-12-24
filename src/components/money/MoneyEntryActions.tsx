import { Ellipsis, Pencil, XCircle } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import type { Dictionary } from '@/lib/localization'

export function MoneyEntryActions({ dictionary, label, onEdit, onVoid, payment = false }: {
  dictionary: Dictionary
  label: string
  onEdit?: () => void
  onVoid?: () => void
  payment?: boolean
}) {
  if (!onEdit && !onVoid) return null
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={
        <Button type="button" size="icon" variant="ghost" aria-label={`${dictionary.actions} · ${label}`} title={dictionary.actions} />
      }>
        <Ellipsis aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        {onEdit && <DropdownMenuItem onClick={onEdit}>
          <Pencil aria-hidden="true" />{payment ? dictionary.editPaymentAmount : dictionary.editMoneyRecord}
        </DropdownMenuItem>}
        {onVoid && <DropdownMenuItem onClick={onVoid} className="text-destructive">
          <XCircle aria-hidden="true" />{dictionary.void}
        </DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
