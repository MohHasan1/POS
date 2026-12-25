import { ChevronRight, Info } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { DialogTrigger } from '@/components/ui/dialog'
import { FigureHelp, GuideDialog } from '@/components/ui/figure-help'
import type { Dictionary } from '@/lib/localization'

type ReportFigure = {
  key: keyof Dictionary['reportFigureDefinitions']
  label: string
}

export function ReportFigureHelp({ dictionary, figure }: { dictionary: Dictionary; figure: ReportFigure }) {
  const definitions = dictionary.reportFigureDefinitions
  return (
    <FigureHelp dictionary={dictionary} label={figure.label}>
      <p>{definitions[figure.key]}</p>
      {figure.key === 'operatingProfitMinor' && (
        <p><strong className="text-foreground">{dictionary.profitMargin}</strong> · {definitions.profitMarginBps}</p>
      )}
    </FigureHelp>
  )
}

export function ReportFiguresGuide({ dictionary, figures, hasComparison }: {
  dictionary: Dictionary
  figures: ReportFigure[]
  hasComparison: boolean
}) {
  return (
    <GuideDialog
      title={dictionary.reportFiguresGuide}
      close={dictionary.close}
      trigger={(
        <DialogTrigger
          render={<Button type="button" variant="outline" />}
          className="no-print h-auto w-full justify-start gap-2 whitespace-normal px-3 py-2 text-left"
        >
          <Info aria-hidden="true" />
          {dictionary.reportFiguresGuide}
          <ChevronRight className="ml-auto text-muted-foreground" aria-hidden="true" />
        </DialogTrigger>
      )}
    >
      <dl className="divide-y">
        {figures.map(({ key, label }) => (
          <div key={key} className="py-2 first:pt-0 last:pb-0">
            <dt className="font-medium">{label}</dt>
            <dd className="mt-0.5 text-muted-foreground">{dictionary.reportFigureDefinitions[key]}</dd>
          </div>
        ))}
        {hasComparison && (
          <div className="py-2 last:pb-0">
            <dt className="font-medium">{dictionary.reportComparisonBadges}</dt>
            <dd className="mt-0.5 text-muted-foreground">{dictionary.reportComparisonHelp}</dd>
          </div>
        )}
      </dl>
    </GuideDialog>
  )
}
