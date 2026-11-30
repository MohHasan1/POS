import type { SecondaryLanguage } from '@/lib/market'
import { cn } from '@/lib/utils'

export function CheckoutProductNames({ english, secondary, language, className }: {
  english: string
  secondary?: string | null
  language: SecondaryLanguage
  className?: string
}) {
  const translated = secondary && secondary.trim() !== english.trim()
  return (
    <span className={cn('grid min-w-0 items-baseline gap-2', translated && 'grid-cols-2', className)}>
      <span dir="ltr" lang="en" title={english} className="truncate font-semibold">{english}</span>
      {translated && (
        <span dir={language === 'ar' ? 'rtl' : 'ltr'} lang={language === 'none' ? undefined : language} title={secondary}
          className="truncate text-right text-muted-foreground">{secondary}</span>
      )}
    </span>
  )
}
