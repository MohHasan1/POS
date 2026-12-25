import { Info } from 'lucide-react'
import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import type { Dictionary } from '@/lib/localization'

export function GuideDialog({ title, close, trigger, children }: {
  title: string
  close: string
  trigger: ReactNode
  children: ReactNode
}) {
  return (
    <Dialog>
      {trigger}
      <DialogContent size="xl" showCloseButton={false}>
        <DialogHeader>
          <div className="flex items-center justify-between gap-3">
            <DialogTitle>{title}</DialogTitle>
            <DialogClose render={<Button type="button" size="sm" variant="outline" />}>
              {close}
            </DialogClose>
          </div>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  )
}

export function FigureHelp({ dictionary, label, children }: {
  dictionary: Dictionary
  label: string
  children: ReactNode
}) {
  return (
    <GuideDialog
      title={label}
      close={dictionary.close}
      trigger={(
        <DialogTrigger
          render={<Button type="button" size="icon-sm" variant="ghost" />}
          aria-label={dictionary.reportFigureHelpLabel.replace('{figure}', label)}
          className="no-print text-muted-foreground"
        >
          <Info aria-hidden="true" />
        </DialogTrigger>
      )}
    >
      <div className="space-y-2 text-muted-foreground">{children}</div>
    </GuideDialog>
  )
}
