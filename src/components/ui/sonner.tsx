'use client'

import { useLayoutEffect, useRef, type CSSProperties } from 'react'
import { Toaster as Sonner, toast } from 'sonner'

import { useTheme } from '@/components/layout/ThemeProvider'
import type { Dictionary, Locale } from '@/lib/localization'

export type SuccessNotice = Exclude<keyof Dictionary['notifications'], 'title'>

export function notifySuccess(dictionary: Dictionary, notice: SuccessNotice, description?: string) {
  toast.success(dictionary.notifications[notice], { description })
}

export function dismissNotifications() {
  toast.dismiss()
}

export function Toaster({ label, locale }: { label: string; locale: Locale }) {
  const { theme, resolvedTheme } = useTheme()
  const preferences = `${locale}:${theme}:${resolvedTheme}`
  const previous = useRef(preferences)
  useLayoutEffect(() => {
    if (previous.current !== preferences) dismissNotifications()
    previous.current = preferences
  }, [preferences])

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
