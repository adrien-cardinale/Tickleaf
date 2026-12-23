import { Check, Loader, Users } from "lucide-react"
import { Button } from "@/components/ui/button"
import type { ImportProgress, ListProgress } from "@/lib/import"
import { cancelImport } from "@/lib/import-session/import-session"
import { labels } from "@/lib/labels"

const text = labels.importScreen

function phaseText(progress: ImportProgress): string {
  return progress.phase === "waiting" ? text.phases.waiting(progress.seconds) : text.phases[progress.phase]
}

function shareDone(progress: ImportProgress): number | null {
  return progress.phase === "waiting" || !progress.total ? null : Math.min(1, progress.done / progress.total)
}

function ProgressBar({ progress }: { progress: ImportProgress }) {
  const share = shareDone(progress)
  return (
    <div
      role="progressbar"
      aria-label={text.running}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={share === null ? undefined : Math.round(share * 100)}
      className="h-2 overflow-hidden rounded-full bg-border"
    >
      <div
        className={
          share === null
            ? "h-full w-1/3 rounded-full bg-brand motion-safe:animate-pulse"
            : "h-full rounded-full bg-brand transition-[width]"
        }
        style={share === null ? undefined : { width: `${Math.max(4, share * 100)}%` }}
      />
    </div>
  )
}

export function ImportedLists({ lists }: { lists: readonly ListProgress[] }) {
  return (
    <ul className="flex flex-col">
      {lists.map((list) => (
        <li key={list.id} className="flex min-h-11 items-center gap-3 border-t border-border-inner py-2 first:border-0">
          {list.done ? (
            <Check className="size-4 shrink-0 text-status-ok" aria-hidden="true" />
          ) : (
            <Loader className="size-4 shrink-0 text-muted-foreground motion-safe:animate-spin" aria-hidden="true" />
          )}
          <span className="min-w-0 flex-1 truncate font-medium">
            <bdi>{list.name}</bdi>
          </span>
          {list.shared && <Users className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
          <span className="text-sm text-muted-foreground tabular-nums">{list.tasks}</span>
        </li>
      ))}
    </ul>
  )
}

type ImportRunningProps = { progress: ImportProgress; lists: readonly ListProgress[] }

export function ImportRunning({ progress, lists }: ImportRunningProps) {
  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <p role="status" className="font-medium">
          {phaseText(progress)}
        </p>
        <ProgressBar progress={progress} />
      </div>
      <ImportedLists lists={lists} />
      <p className="text-sm text-muted-foreground">{text.keepOpen}</p>
      <Button variant="outline" onClick={cancelImport}>
        {text.stop}
      </Button>
    </div>
  )
}
