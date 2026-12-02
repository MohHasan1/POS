import type { SecondaryLanguage } from '@/lib/market'
import { cn } from '@/lib/utils'

export function CheckoutProductNames({ english, secondary, language, className }: {
  english: string
  secondary?: string | null
  language: SecondaryLanguage
  className?: string
}) {
  const translation = secondary?.trim()
  return (
    <span className={cn('block min-w-0 wrap-anywhere', className)} dir="ltr">
      <span lang="en" className="font-semibold">{english}</span>
      {language !== 'none' && translation && translation !== english.trim() && (
        <span className="text-muted-foreground"> (<bdi lang={language}>{translation}</bdi>)</span>
      )}
    </span>
  )
}
