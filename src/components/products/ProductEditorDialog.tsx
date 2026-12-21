'use client'

import { Pencil } from 'lucide-react'
import { type ComponentProps, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'

import { ProductForm, type ProductFormProps } from './ProductForm'

export function ProductEditorDialog({ open, onOpenChange, showTrigger, returnFocus, ...form }: Omit<ProductFormProps, 'onDone' | 'createAction'> & {
  open?: boolean
  onOpenChange?: (open: boolean) => void
  showTrigger?: boolean
  returnFocus?: ComponentProps<typeof DialogContent>['finalFocus']
}) {
  const [internalOpen, setInternalOpen] = useState(false)
  const changeOpen = onOpenChange ?? setInternalOpen
  const { product, dictionary } = form
  return (
    <Dialog open={open ?? internalOpen} onOpenChange={changeOpen}>
      {showTrigger && (
        <DialogTrigger render={<Button type="button" size="sm" variant="outline" />}>
          <Pencil aria-hidden="true" />
          {dictionary.editProduct}
        </DialogTrigger>
      )}
      <DialogContent size="xl" finalFocus={returnFocus}>
        <DialogHeader>
          <DialogTitle>{product ? dictionary.editProduct : dictionary.addProduct}</DialogTitle>
          <DialogDescription>{dictionary.productDescription}</DialogDescription>
        </DialogHeader>
        <ProductForm {...form} key={product?.id ?? 'new'} onDone={() => changeOpen(false)} />
      </DialogContent>
    </Dialog>
  )
}
