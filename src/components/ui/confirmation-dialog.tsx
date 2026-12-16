'use client'

import { type ComponentProps, type ReactNode, useRef } from 'react'

import { Button } from '@/components/ui/button'
import { DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

export function ConfirmationDialog({
  title,
  description,
  cancelLabel,
  confirmLabel,
  onConfirm,
  children,
  destructive = false,
  confirmDisabled = false,
  closeOnConfirm = false,
  returnFocus,
}: {
  title: string
  description: string
  cancelLabel: string
  confirmLabel: string
  onConfirm: () => void
  children?: ReactNode
  destructive?: boolean
  confirmDisabled?: boolean
  closeOnConfirm?: boolean
  returnFocus?: ComponentProps<typeof DialogContent>['finalFocus']
}) {
  const cancelRef = useRef<HTMLButtonElement>(null)
  const confirmProps = {
    type: 'button',
    variant: destructive ? 'destructive' : 'default',
    disabled: confirmDisabled,
  } as const

  return (
    <DialogContent initialFocus={cancelRef} finalFocus={returnFocus}>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      {children}
      <DialogFooter>
        <DialogClose render={<Button ref={cancelRef} type="button" variant="cancel" />}>
          {cancelLabel}
        </DialogClose>
        {closeOnConfirm ? (
          <DialogClose render={<Button {...confirmProps} />} onClick={onConfirm}>{confirmLabel}</DialogClose>
        ) : (
          <Button {...confirmProps} onClick={onConfirm}>{confirmLabel}</Button>
        )}
      </DialogFooter>
    </DialogContent>
  )
}
