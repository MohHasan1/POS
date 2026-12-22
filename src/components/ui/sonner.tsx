'use client'

import type { CSSProperties } from 'react'
import { Toaster as Sonner, toast } from 'sonner'

import { useTheme } from '@/components/layout/ThemeProvider'

export function Toaster({ label }: { label: string }) {
  const { resolvedTheme } = useTheme()

  return (
    <Sonner
      theme={resolvedTheme}
      position="top-right"
      containerAriaLabel={label}
      duration={4000}
      visibleToasts={3}
      closeButton
      offset={20}
      mobileOffset={12}
      toastOptions={{
        classNames: {
          toast: 'shadow-md',
          success: 'text-foreground',
          icon: 'text-success-text',
          description: 'text-muted-foreground',
        },
      }}
      style={{
        '--normal-bg': 'var(--popover)',
        '--normal-text': 'var(--popover-foreground)',
        '--normal-border': 'var(--border)',
        '--border-radius': 'var(--radius)',
      } as CSSProperties}
    />
  )
}

export { toast }
