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
      <a href="#pos-content"
        className="no-print sr-only z-[60] rounded-lg bg-popover px-4 py-2 text-popover-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus-visible:outline-2 focus-visible:outline-ring">
        {dictionary.skipToContent}
      </a>
      <header className="no-print sticky top-0 z-40 border-b bg-background dark:bg-card">
        <div className="mx-auto flex min-h-14 max-w-[1600px] flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 sm:h-14 sm:flex-nowrap sm:py-0">
          <Link
            href="/"
            aria-label={dictionary.appName}
            className="flex items-center gap-2 rounded-md font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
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
      <main id="pos-content" tabIndex={-1} className="mx-auto max-w-[1600px] scroll-mt-28 p-4 outline-none sm:scroll-mt-16 sm:p-6">
        <SetupGuard configured={marketConfigured} dictionary={dictionary}>{children}</SetupGuard>
      </main>
    </div>
  )
}
