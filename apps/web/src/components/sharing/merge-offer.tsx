import { useQueryClient } from "@tanstack/react-query"
import { useNavigate, useRouterState } from "@tanstack/react-router"
import { Merge } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { messageOf } from "@/components/form-fields"
import { Button } from "@/components/ui/button"
import { useOwnCopies } from "@/lib/groups/group-queries"
import { keepApart, useIsKeptApart } from "@/lib/groups/kept-apart"
import { recordMovedList } from "@/lib/groups/moved-lists"
import { labels } from "@/lib/labels"
import { runDb, runLocalWrite } from "@/lib/queries"
import { type DoubtfulTasks, doubtfulTasks, mergeOwnCopy, type OwnCopy, undoMerge } from "@/lib/sharing"
import { SameTasksDialog } from "./same-tasks-dialog"

const text = labels.merge

export function useMergeCopy() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const pathname = useRouterState({ select: (state) => state.location.pathname })

  return async (copy: OwnCopy, same: readonly DoubtfulTasks[] = []): Promise<boolean> => {
    try {
      const { added, undo } = await runLocalWrite(queryClient, async (db) => {
        const merged = await mergeOwnCopy(db, copy.mineId, copy.sharedId, { same })
        recordMovedList(copy.mineId, copy.sharedId)
        return merged
      })
      const takeBack = async () => {
        await runLocalWrite(queryClient, (db) => undoMerge(db, undo))
        toast(text.undone)
      }
      toast.success(text.done, {
        description: added > 0 ? text.doneAdded(added) : undefined,
        duration: 12_000,
        action: { label: text.undo, onClick: () => void takeBack().catch(showFailure) },
      })
      if (pathname.endsWith(copy.mineId)) {
        void navigate({ to: "/project/$projectId", params: { projectId: copy.sharedId }, replace: true })
      }
      return true
    } catch (error) {
      showFailure(error)
      return false
    }
  }
}

function showFailure(error: unknown): void {
  toast.error(text.failed, { description: messageOf(error, labels.boot.unexpected) })
}

function MergeOffer({ copy }: { copy: OwnCopy }) {
  const merge = useMergeCopy()
  const [busy, setBusy] = useState(false)
  const [questions, setQuestions] = useState<DoubtfulTasks[]>([])
  const { mineName, sharedName, certain } = copy

  const start = async () => {
    setBusy(true)
    try {
      const doubtful = await runDb((db) => doubtfulTasks(db, copy.mineId, copy.sharedId))
      if (doubtful.length > 0) setQuestions(doubtful)
      else await merge(copy)
    } catch (error) {
      showFailure(error)
    } finally {
      setBusy(false)
    }
  }

  const answer = (same: readonly DoubtfulTasks[]) => {
    setQuestions([])
    void merge(copy, same)
  }

  return (
    <section
      aria-label={certain ? text.title(sharedName) : text.maybeTitle(mineName, sharedName)}
      className="flex flex-col gap-3 rounded-2xl border border-border bg-section p-4"
    >
      <div className="flex gap-3">
        <Merge className="mt-0.5 size-5 shrink-0 text-foreground-secondary" aria-hidden="true" />
        <div className="min-w-0 space-y-1">
          <h2 className="font-semibold">{certain ? text.title(sharedName) : text.maybeTitle(mineName, sharedName)}</h2>
          <p className="text-sm text-muted-foreground">{certain ? text.description : text.maybeDescription}</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => void start()} disabled={busy}>
          {text.submit}
        </Button>
        <Button variant="outline" onClick={() => keepApart(copy)} disabled={busy}>
          {text.keep}
        </Button>
      </div>
      <SameTasksDialog questions={questions} onClose={() => setQuestions([])} onAnswer={answer} />
    </section>
  )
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
  return offers.map((copy) => <MergeOffer key={`${copy.mineId}/${copy.sharedId}`} copy={copy} />)
}
