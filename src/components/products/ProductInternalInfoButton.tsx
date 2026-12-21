'use client'

import { Info } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import type { Dictionary } from '@/lib/localization'

export function ProductInternalInfoButton({ name, info, dictionary }: {
  name: string
  info?: string | null
  dictionary: Dictionary
}) {
  if (!info?.trim()) return null
  const copy = dictionary.productInternalInfo
  const label = copy.show.replace('{product}', () => name)
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="ghost" size="icon" type="button" aria-label={label} title={label} />}>
        <Info aria-hidden="true" />
      </DialogTrigger>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>{copy.title}</DialogTitle>
          <DialogDescription className="wrap-anywhere">{name}</DialogDescription>
        </DialogHeader>
        <p className="rounded-lg bg-muted p-3 text-sm wrap-anywhere" dir="auto">{info}</p>
      </DialogContent>
    </Dialog>
  )
}
