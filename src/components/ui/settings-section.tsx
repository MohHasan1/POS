'use client'

import { Collapsible } from '@base-ui/react/collapsible'
import { ChevronDown } from 'lucide-react'
import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export function SettingsSection({ children, className, defaultOpen, onOpenChange, open, title }: {
  children: ReactNode
  className?: string
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  open?: boolean
  title: string
}) {
  return (
    <Collapsible.Root defaultOpen={defaultOpen} open={open} onOpenChange={onOpenChange}
      className={cn('rounded-lg border bg-background', className)}>
      <h2>
        <Collapsible.Trigger
          render={<Button type="button" variant="ghost" />}
          className="group/section h-auto w-full justify-between rounded-lg px-4 text-left whitespace-normal py-3 font-semibold sm:px-5"
        >
          {title}
          <ChevronDown className="transition-transform group-data-panel-open/section:rotate-180" aria-hidden="true" />
        </Collapsible.Trigger>
      </h2>
      <Collapsible.Panel keepMounted className="overflow-hidden motion-safe:h-[var(--collapsible-panel-height)] motion-safe:transition-[height] motion-safe:duration-200 motion-safe:data-starting-style:h-0 motion-safe:data-ending-style:h-0">
        <div className="space-y-3 px-4 pt-2 pb-4 sm:px-5 sm:pb-5">{children}</div>
      </Collapsible.Panel>
    </Collapsible.Root>
  )
}
