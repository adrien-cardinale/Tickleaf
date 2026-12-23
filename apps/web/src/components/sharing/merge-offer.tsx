import { useQueryClient } from "@tanstack/react-query"
import { useNavigate, useRouterState } from "@tanstack/react-router"
import { Merge } from "lucide-react"
import { type ReactNode, useState } from "react"
import { toast } from "sonner"
import { messageOf } from "@/components/form-fields"
import { Button } from "@/components/ui/button"
import { useOwnCopies } from "@/lib/groups/group-queries"
import { keepApart, useIsKeptApart } from "@/lib/groups/kept-apart"
import { recordMovedList } from "@/lib/groups/moved-lists"
import { labels } from "@/lib/labels"
import { runDb, runLocalWrite } from "@/lib/queries"
import { type DoubtfulTasks, doubtfulTasks, mergeOwnCopies, type OwnCopy, undoMerges } from "@/lib/sharing"
import { SameTasksDialog } from "./same-tasks-dialog"

const text = labels.merge

type Answered = { copy: OwnCopy; same: readonly DoubtfulTasks[] }

/** Brings the copies together, all or none, with one undo for all of them. */
export function useMergeCopies() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const pathname = useRouterState({ select: (state) => state.location.pathname })

  return async (answered: readonly Answered[]): Promise<void> => {
    try {
      const results = await runLocalWrite(queryClient, (db) =>
        mergeOwnCopies(
          db,
          answered.map(({ copy: { mineId, sharedId }, same }) => ({ mineId, sharedId, same })),
        ),
      )
      for (const { copy } of answered) recordMovedList(copy.mineId, copy.sharedId)
      const undos = results.map(({ undo }) => undo)
      const takeBack = async () => {
        await runLocalWrite(queryClient, (db) => undoMerges(db, undos))
        toast(undos.length > 1 ? text.undoneAll : text.undone)
      }
      const added = results.reduce((total, result) => total + result.added, 0)
      toast.success(text.done, {
        description: added > 0 ? text.doneAdded(added) : undefined,
        duration: 12_000,
        action: { label: text.undo, onClick: () => void takeBack().catch(showFailure) },
      })
      const open = answered.find(({ copy }) => pathname.endsWith(copy.mineId))
      if (open) {
        void navigate({ to: "/project/$projectId", params: { projectId: open.copy.sharedId }, replace: true })
      }
    } catch (error) {
      showFailure(error)
    }
  }
}

function showFailure(error: unknown): void {
  toast.error(text.failed, { description: messageOf(error, labels.boot.unexpected) })
}

type Asked = { copy: OwnCopy; questions: DoubtfulTasks[] }

function isSamePair(left: DoubtfulTasks, right: DoubtfulTasks): boolean {
  return left.mineId === right.mineId && left.sharedId === right.sharedId
}

/** Merges, after asking in one go about the tasks that only look alike. */
function useMergeWithQuestions(copies: readonly OwnCopy[]) {
  const merge = useMergeCopies()
  const [busy, setBusy] = useState(false)
  const [asked, setAsked] = useState<Asked[]>([])
  const questions = asked.flatMap((one) => one.questions)

  const start = async () => {
    setBusy(true)
    try {
      const found: Asked[] = []
      for (const copy of copies) {
        found.push({ copy, questions: await runDb((db) => doubtfulTasks(db, copy.mineId, copy.sharedId)) })
      }
      if (found.some((one) => one.questions.length > 0)) setAsked(found)
      else await merge(found.map(({ copy }) => ({ copy, same: [] })))
    } catch (error) {
      showFailure(error)
    } finally {
      setBusy(false)
    }
  }

  const answer = (same: readonly DoubtfulTasks[]) => {
    setAsked([])
    void merge(
      asked.map((one) => ({
        copy: one.copy,
        same: one.questions.filter((question) => same.some((pair) => isSamePair(pair, question))),
      })),
    )
  }

  const dialog = <SameTasksDialog questions={questions} onClose={() => setAsked([])} onAnswer={answer} />
  return { busy, start: () => void start(), dialog }
}

type OfferCardProps = { title: string; description?: string; dialog: ReactNode; children: ReactNode }

function OfferCard({ title, description, dialog, children }: OfferCardProps) {
  return (
    <section aria-label={title} className="flex flex-col gap-3 rounded-2xl border border-border bg-section p-4">
      <div className="flex gap-3">
        <Merge className="mt-0.5 size-5 shrink-0 text-foreground-secondary" aria-hidden="true" />
        <div className="min-w-0 space-y-1">
          <h2 className="font-semibold">{title}</h2>
          {description && <p className="text-sm text-muted-foreground">{description}</p>}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">{children}</div>
      {dialog}
    </section>
  )
}

/** With `brief`, the offer for all the lists has already said what bringing them together does. */
function MergeOffer({ copy, brief }: { copy: OwnCopy; brief: boolean }) {
  const { busy, start, dialog } = useMergeWithQuestions([copy])
  const { mineName, sharedName, certain } = copy
  const description = certain ? text.description : text.maybeDescription

  return (
    <OfferCard
      title={certain ? text.title(sharedName) : text.maybeTitle(mineName, sharedName)}
      description={brief ? undefined : description}
      dialog={dialog}
    >
      <Button variant={brief ? "outline" : "default"} onClick={start} disabled={busy}>
        {text.submit}
      </Button>
      <Button variant={brief ? "ghost" : "outline"} onClick={() => keepApart(copy)} disabled={busy}>
        {text.keep}
      </Button>
    </OfferCard>
  )
}

function MergeAllOffer({ copies }: { copies: readonly OwnCopy[] }) {
  const { busy, start, dialog } = useMergeWithQuestions(copies)
  return (
    <OfferCard title={text.allTitle(copies.length)} description={text.allDescription} dialog={dialog}>
      <Button
        className="h-auto min-h-12 w-full whitespace-normal text-base pointer-coarse:h-auto"
        onClick={start}
        disabled={busy}
      >
        {text.all}
      </Button>
    </OfferCard>
  )
}

/** Shared with two groups, a list has two copies here, but mine can only go into one of them. */
function mergeableTogether(offers: readonly OwnCopy[]): OwnCopy[] {
  const taken = new Set<string>()
  return offers.filter(({ mineId, certain }) => {
    if (!certain || taken.has(mineId)) return false
    taken.add(mineId)
    return true
  })
}

/** Offers to bring together my copy of a list and the one that is shared with me. */
export function MergeOffers({ spaceId, listId }: { spaceId?: string; listId?: string }) {
  const { data: copies = [] } = useOwnCopies()
  const isKeptApart = useIsKeptApart()
  const offers = copies.filter(
    (copy) =>
      !isKeptApart(copy) &&
      (spaceId === undefined || copy.spaceId === spaceId) &&
      (listId === undefined || copy.sharedId === listId || copy.mineId === listId),
  )
  const together = mergeableTogether(offers)
  const hasAll = together.length > 1
  return (
    <>
      {hasAll && <MergeAllOffer copies={together} />}
      {offers.map((copy) => (
        <MergeOffer key={`${copy.mineId}/${copy.sharedId}`} copy={copy} brief={hasAll && copy.certain} />
      ))}
    </>
  )
}
