import Image from 'next/image'
import Link from 'next/link'
import type { ReactNode } from 'react'

import type { Dictionary, Locale } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { LockNowButton } from '@/components/access/PosAccessBoundary'
import { NavQuickPreferences } from './NavQuickPreferences'
import { PrimaryNavigation } from './PrimaryNavigation'
import { SetupGuard } from './SetupGuard'

export function AppShell({
  children,
  dictionary,
  locale,
  marketConfigured,
  marketProfile,
}: {
  children: ReactNode
  dictionary: Dictionary
  locale: Locale
  marketConfigured: boolean
  marketProfile: MarketProfile
}) {
  return (
    <div className="min-h-screen bg-muted/30 dark:bg-background">
      <header className="no-print sticky top-0 z-40 border-b bg-background dark:bg-card">
        <div className="mx-auto flex min-h-14 max-w-[1600px] flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 sm:h-14 sm:flex-nowrap sm:py-0">
          <Link
            href="/"
            aria-label={dictionary.appName}
            className="flex items-center gap-2 font-semibold"
          >
            <Image
              src="/web-app-manifest-192x192.png"
              alt=""
              width={32}
              height={32}
              priority
              className="size-8 shrink-0 rounded-md"
            />
            <span className="hidden sm:inline">{dictionary.appName}</span>
          </Link>
          <PrimaryNavigation
            dictionary={dictionary}
            marketConfigured={marketConfigured}
            marketProfile={marketProfile}
          />
          <NavQuickPreferences dictionary={dictionary} locale={locale} className={marketConfigured ? 'max-sm:ml-auto' : undefined} />
          <LockNowButton dictionary={dictionary} />
        </div>
      </header>
      <main className="mx-auto max-w-[1600px] p-4 sm:p-6">
        <SetupGuard configured={marketConfigured} dictionary={dictionary}>{children}</SetupGuard>
      </main>
    </div>
  )
}
