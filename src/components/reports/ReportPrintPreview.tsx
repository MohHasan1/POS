import { FileText } from 'lucide-react'
import Link from 'next/link'
import type { ReactNode } from 'react'

import { PrintButton } from '@/components/invoices/PrintButton'
import { DocumentPreview } from '@/components/layout/DocumentPreview'
import { NavigationButtonLink, buttonVariants } from '@/components/ui/button'
import type { Dictionary } from '@/lib/localization'

export function ReportPrintLink({ href, dictionary }: { href: string; dictionary: Dictionary }) {
  return (
    <Link href={href} target="_blank" rel="noreferrer" prefetch={false} className={buttonVariants({ variant: 'outline' })}>
      <FileText aria-hidden="true" />{dictionary.exportPDF}
    </Link>
  )
}

export function ReportPrintPreview({ backHref, backLabel, documentTitle, dictionary, controls, children }: {
  backHref: string
  backLabel: string
  documentTitle: string
  dictionary: Dictionary
  controls?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="report-print mx-auto max-w-[297mm] space-y-4">
      <div className="no-print flex flex-wrap items-center justify-end gap-2">
        <NavigationButtonLink href={backHref}>{backLabel}</NavigationButtonLink>
        {children && <PrintButton documentTitle={documentTitle} label={dictionary.print} />}
      </div>
      {controls}
      {children && <DocumentPreview wide label={documentTitle}>{children}</DocumentPreview>}
    </div>
  )
}
