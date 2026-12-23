import { Link } from "@tanstack/react-router"
import { ancestorsOf, type Project } from "@tickleaf/core"
import { ChevronRight, CircleCheck } from "lucide-react"
import { type ReactNode, useState } from "react"
import { ListLinks } from "@/components/sharing/list-links"
import { MergeOffers } from "@/components/sharing/merge-offer"
import { ShareForm } from "@/components/sharing/share-form"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { useWorkspace } from "@/components/workspace-context"
import { useOwnCopies } from "@/lib/groups/group-queries"
import { type ImportReport, notSharedText } from "@/lib/import"
import { type ReportLine, reportSections, totalOf } from "@/lib/import-session/report-sections"
import { labels } from "@/lib/labels"
import { useProjects } from "@/lib/queries"

const text = labels.importScreen
const MAX_ITEMS = 50

function Details({ title, count, children }: { title: string; count: number | null; children: ReactNode }) {
  return (
    <details className="group border-t border-border-inner first:border-0">
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 rounded-sm py-2 font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <ChevronRight
          className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90 rtl:rotate-180 rtl:group-open:rotate-90"
          aria-hidden="true"
        />
        <span className="flex-1">{title}</span>
        {count !== null && <span className="text-sm text-muted-foreground tabular-nums">{text.concerned(count)}</span>}
      </summary>
      <div className="ps-6 pb-4 text-sm">{children}</div>
    </details>
  )
}

function Line({ line }: { line: ReportLine }) {
  const shown = line.items.slice(0, MAX_ITEMS)
  const hidden = line.items.length - shown.length
  return (
    <li className="space-y-1">
      <p>
        {line.text} <span className="text-muted-foreground tabular-nums">({line.count})</span>
      </p>
      {shown.length > 0 && (
        <ul className="space-y-0.5 text-muted-foreground">
          {shown.map((item, index) => (
            // The same task can be named twice for one reason, with two values.
            // biome-ignore lint/suspicious/noArrayIndexKey: the report never changes once shown
            <li key={index} className="[overflow-wrap:anywhere]">
              <bdi>{item.title || labels.task.untitled}</bdi>
              {item.list !== "" && item.list !== item.title && (
                <>
                  {" · "}
                  <bdi>{item.list}</bdi>
                </>
              )}
            </li>
          ))}
          {hidden > 0 && <li>{text.more(hidden)}</li>}
        </ul>
      )}
    </li>
  )
}

function Lines({ title, lines }: { title: string; lines: readonly ReportLine[] }) {
  if (lines.length === 0) return null
  return (
    <Details title={title} count={totalOf(lines)}>
      <ul className="space-y-3">
        {lines.map((line) => (
          <Line key={line.text} line={line} />
        ))}
      </ul>
    </Details>
  )
}

function ReportDetails({ report }: { report: ImportReport }) {
  const { converted, lost, kept, technical } = reportSections(report)
  const isPerfect = converted.length + lost.length + kept.length === 0
  return (
    <section aria-label={text.details}>
      {isPerfect && <p className="pb-3 text-sm text-muted-foreground">{text.nothingLost}</p>}
      <Lines title={text.lost} lines={lost} />
      <Lines title={text.converted} lines={converted} />
      <Lines title={text.kept} lines={kept} />
      <Details title={text.notShared} count={null}>
        <ul className="list-disc space-y-1 ps-4">
          {report.notShared.map((subject) => (
            <li key={subject}>{notSharedText(subject)}</li>
          ))}
        </ul>
      </Details>
      <Lines title={text.technical} lines={technical} />
    </section>
  )
}

/** The lists that were shared in To Do and are still mine alone, except the copies of a list already shared here. */
function useListsToShare(): Project[] {
  const { data: projects = [] } = useProjects()
  const { data: copies = [] } = useOwnCopies()
  const isCopy = new Set(copies.filter(({ certain }) => certain).map(({ mineId }) => mineId))
  const wereShared = projects.filter(({ id, spaceId, source }) => !spaceId && source?.shared && !isCopy.has(id))
  const ids = new Set(wereShared.map(({ id }) => id))
  return wereShared.filter(({ id }) => !ancestorsOf(projects, id).some((ancestor) => ids.has(ancestor.id)))
}

function ShareAgain({ lists }: { lists: readonly Project[] }) {
  const { openSharing } = useWorkspace()
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg leading-snug">{text.shareTitle}</CardTitle>
        <CardDescription>{text.shareDescription}</CardDescription>
      </CardHeader>
      <CardContent>
        <ShareForm
          choosing
          lists={lists}
          onShared={({ space }) => openSharing({ kind: "group", memberId: space.memberId, invites: true })}
        />
      </CardContent>
    </Card>
  )
}

const SHOWN_LISTS = 6

/** The imported lists, those of the family first. */
function ImportedLists() {
  const { data: projects = [] } = useProjects()
  const [showsAll, setShowsAll] = useState(false)
  const imported = projects.filter(({ source, parentId, archivedAt }) => source && !parentId && !archivedAt)
  const lists = [...imported.filter(({ spaceId }) => spaceId), ...imported.filter(({ spaceId }) => !spaceId)]
  const shown = showsAll ? lists : lists.slice(0, SHOWN_LISTS)
  if (lists.length === 0) return null
  return (
    <section aria-label={labels.join.listsReady} className="space-y-3">
      <p className="font-medium">{labels.join.listsReady}</p>
      <ListLinks lists={shown} />
      {shown.length < lists.length && (
        <Button variant="ghost" onClick={() => setShowsAll(true)}>
          {text.more(lists.length - shown.length)}
        </Button>
      )}
    </section>
  )
}

function summaryOf({ lists, tasks }: ImportReport): string {
  const isFirst = tasks.updated + tasks.unchanged + tasks.deleted + tasks.skipped === 0
  return isFirst ? text.moved(tasks.created, lists.read) : text.changes(tasks.created, tasks.updated, tasks.deleted)
}

type ImportResultProps = { report: ImportReport; onAgain: () => void; onOtherAccount: () => void }

export function ImportResult({ report, onAgain, onOtherAccount }: ImportResultProps) {
  const listsToShare = useListsToShare()
  const { tasks, steps, files } = report

  if (tasks.read === 0) {
    return (
      <div className="space-y-4">
        <h2 className="text-lg font-semibold">{text.emptyTitle}</h2>
        <p className="text-muted-foreground">{text.empty}</p>
        <Button onClick={onOtherAccount}>{text.otherAccount}</Button>
      </div>
    )
  }

  const isRepeat = tasks.created < tasks.read
  return (
    <div className="space-y-5">
      <div className="flex gap-3">
        <CircleCheck className="mt-0.5 size-6 shrink-0 text-status-ok" aria-hidden="true" />
        <div role="status" className="space-y-1">
          <h2 className="text-xl leading-tight font-semibold">{isRepeat ? text.doneAgainTitle : text.doneTitle}</h2>
          <p>{summaryOf(report)}</p>
          {steps.read + files.read > 0 && !isRepeat && (
            <p className="text-sm text-muted-foreground">{text.stepsAndFiles(steps.read, files.read)}</p>
          )}
        </div>
      </div>
      {!report.complete && <p className="rounded-2xl border border-border bg-section p-4 text-sm">{text.incomplete}</p>}
      <MergeOffers />
      {listsToShare.length > 0 && <ShareAgain lists={listsToShare} />}
      <ImportedLists />
      <Card className="py-3">
        <CardContent>
          <ReportDetails report={report} />
        </CardContent>
      </Card>
      <div className="flex flex-wrap gap-2">
        <Button asChild>
          <Link to="/today">{text.openLists}</Link>
        </Button>
        <Button variant="outline" onClick={onAgain}>
          {text.again}
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">{text.againHint}</p>
    </div>
  )
}
