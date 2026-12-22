'use client'

import { toast } from '@/components/ui/sonner'
import { Languages, Moon, Sun } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useSyncExternalStore, useTransition } from 'react'

import { setLocaleAction } from '@/actions/locale'
import { useTheme } from '@/components/layout/ThemeProvider'
import { Button } from '@/components/ui/button'
import type { Dictionary, Locale } from '@/lib/localization'
import { cn } from '@/lib/utils'

const subscribeToHydration = () => () => undefined

export function NavQuickPreferences({
  dictionary,
  locale,
  className,
  onLocaleChange,
}: {
  dictionary: Dictionary
  locale: Locale
  className?: string
  onLocaleChange?: (locale: Locale) => Promise<void>
}) {
  const router = useRouter()
  const { resolvedTheme, setTheme } = useTheme()
  const hydrated = useSyncExternalStore(
    subscribeToHydration,
    () => true,
    () => false,
  )
  const [languagePending, startLanguageTransition] = useTransition()
  const dark = hydrated && resolvedTheme === 'dark'
  const nextThemeLabel = dark ? dictionary.lightTheme : dictionary.darkTheme
  const nextLocale = locale === 'en' ? 'bn' : 'en'
  const nextLocaleLabel = nextLocale === 'bn' ? dictionary.bangla : dictionary.english

  function toggleLanguage() {
    startLanguageTransition(async () => {
      if (onLocaleChange) {
        await onLocaleChange(nextLocale)
        return
      }
      await setLocaleAction(nextLocale)
      toast.success(dictionary.saved)
      router.refresh()
    })
  }

  return (
    <div className={cn('flex shrink-0 items-center gap-1 border-l pl-2', className)}>
      <Button
        type="button"
        size="icon"
        variant="outline"
        disabled={!hydrated}
        aria-label={`${dictionary.appearance}: ${nextThemeLabel}`}
        title={`${dictionary.appearance}: ${nextThemeLabel}`}
        onClick={() => { setTheme(dark ? 'light' : 'dark'); toast.success(dictionary.saved) }}
      >
        {dark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
      </Button>
      <Button
        type="button"
        size="icon"
        variant="outline"
        disabled={languagePending}
        aria-label={`${dictionary.interfaceLanguage}: ${nextLocaleLabel}`}
        title={`${dictionary.interfaceLanguage}: ${nextLocaleLabel}`}
        onClick={toggleLanguage}
      >
        <Languages aria-hidden="true" />
      </Button>
    </div>
  )
}
