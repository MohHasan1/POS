'use client'

import { Accordion as AccordionPrimitive } from '@base-ui/react/accordion'
import { ChevronDown } from 'lucide-react'
import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

const Accordion = AccordionPrimitive.Root
const AccordionItem = AccordionPrimitive.Item
const AccordionContent = AccordionPrimitive.Panel

function AccordionTrigger({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <AccordionPrimitive.Header>
      <AccordionPrimitive.Trigger
        render={<Button type="button" variant="ghost" />}
        className={cn('group/trigger h-auto w-full justify-between gap-3 rounded-none px-4 py-3 text-left whitespace-normal focus-visible:-outline-offset-2 sm:px-5', className)}
      >
        {children}
        <ChevronDown aria-hidden="true" className="shrink-0 text-muted-foreground motion-safe:transition-transform group-data-panel-open/trigger:rotate-180" />
      </AccordionPrimitive.Trigger>
    </AccordionPrimitive.Header>
  )
}

export { Accordion, AccordionItem, AccordionTrigger, AccordionContent }
