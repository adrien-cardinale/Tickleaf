import { formatNumber } from "@/lib/format"
import { labels } from "@/lib/labels"
import { cn } from "@/lib/utils"

export type DistributionEntry = { id: string; name: string; count: number }

type Segment = DistributionEntry & { tone: string }

const SEGMENT_TONES = ["bg-brand", "bg-foreground", "bg-neutral-mid"]

function toneAt(index: number): string {
  return SEGMENT_TONES[index % SEGMENT_TONES.length] ?? "bg-neutral-mid"
}

function distributionSegments(entries: readonly DistributionEntry[]): Segment[] {
  return entries.filter((entry) => entry.count > 0).map((entry, index) => ({ ...entry, tone: toneAt(index) }))
}

function entryText({ name, count }: DistributionEntry): string {
  return `${name} ${formatNumber(count)}`
}

export function DistributionBar({ entries }: { entries: readonly DistributionEntry[] }) {
  const segments = distributionSegments(entries)
  if (segments.length === 0) return null
  return (
    <div className="flex w-full flex-col gap-2 md:w-[260px] md:max-w-full">
      <div
        role="img"
        aria-label={labels.views.project.distribution(segments.map(entryText))}
        className="flex h-2 gap-[3px]"
      >
        {segments.map((segment) => (
          <span
            key={segment.id}
            className={cn("basis-0 rounded-[4px]", segment.tone)}
            style={{ flexGrow: segment.count }}
          />
        ))}
      </div>
      <div
        aria-hidden="true"
        className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-xs text-foreground-secondary"
      >
        {segments.map((segment) => (
          <span key={segment.id} className="flex min-w-0 gap-1">
            <span className="truncate">
              <bdi>{segment.name}</bdi>
            </span>
            <span className="tabular-nums">{formatNumber(segment.count)}</span>
          </span>
        ))}
      </div>
    </div>
  )
}
