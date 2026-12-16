import { SectionNavigation } from '@/components/ui/section-navigation'
import type { Dictionary } from '@/lib/localization'

export function ReportNavigation({ active, dictionary }: {
  active: 'business' | 'cash'
  dictionary: Dictionary
}) {
  return (
    <SectionNavigation label={dictionary.reports} activeHref={active === 'business' ? '/reports' : '/reports/cash'}
      items={[
        { href: '/reports', label: dictionary.cashSummary.businessReport },
        { href: '/reports/cash', label: dictionary.cashSummaryTitle },
      ]} />
  )
}
