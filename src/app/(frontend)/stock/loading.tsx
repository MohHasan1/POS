import { Skeleton } from '@/components/ui/skeleton'

export default function LoadingStock() {
  return (
    <div aria-busy="true" className="space-y-4">
      <Skeleton className="h-8 w-44" />
      <Skeleton className="h-10 w-72 max-w-full" />
      <Skeleton className="h-48 w-full rounded-xl" />
    </div>
  )
}
