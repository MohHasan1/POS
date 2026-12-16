'use client'

import { Tabs as TabsPrimitive } from '@base-ui/react/tabs'
import { cn } from 'cn'

export function Tabs({ className, ...props }: TabsPrimitive.Root.Props) {
  return <TabsPrimitive.Root data-slot="tabs" className={cn('min-w-0', className)} {...props} />
}

export function TabsList({ className, ...props }: TabsPrimitive.List.Props) {
  return (
    <TabsPrimitive.List data-slot="tabs-list" className={cn(
      'inline-flex max-w-full flex-wrap items-center gap-1 rounded-lg bg-muted p-1 text-muted-foreground data-[orientation=vertical]:flex-col',
      className,
    )} {...props} />
  )
}

export function TabsTrigger({ className, ...props }: TabsPrimitive.Tab.Props) {
  return (
    <TabsPrimitive.Tab data-slot="tabs-trigger" className={cn(
      'inline-flex min-h-9 items-center justify-center rounded-md border border-input bg-card px-3 py-1 text-sm font-medium whitespace-normal text-foreground outline-none motion-safe:transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring data-active:border-primary data-active:bg-primary data-active:text-primary-foreground data-disabled:pointer-events-none data-disabled:opacity-50',
      className,
    )} {...props} />
  )
}

export function TabsContent({ className, ...props }: TabsPrimitive.Panel.Props) {
  return <TabsPrimitive.Panel data-slot="tabs-content" className={cn('outline-none', className)} {...props} />
}
