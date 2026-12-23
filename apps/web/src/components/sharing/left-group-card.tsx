import { useQuery, useQueryClient } from "@tanstack/react-query"
import { UserRoundX } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { settleLeftGroup } from "@/lib/groups/group-actions"
import { labels } from "@/lib/labels"
import { leftSpacesQuery } from "@/lib/queries"
import { ConfirmButton } from "./confirm-button"

const text = labels.leftGroup

/** One group at a time. The card stays until the person answers. */
export function LeftGroupCard() {
  const queryClient = useQueryClient()
  const { data: groups } = useQuery(leftSpacesQuery)
  const group = groups?.[0]
  if (!group) return null
  const title = text.title(group.name)

  const answer = async (keep: boolean) => {
    try {
      await settleLeftGroup(queryClient, group.id, keep)
      if (keep) toast.success(text.kept)
    } catch (error) {
      toast.error(labels.share.failed, { description: error instanceof Error ? error.message : String(error) })
    }
  }

  return (
    <section
      aria-label={title}
      className="mx-auto mb-4 flex max-w-[712px] flex-col gap-3 rounded-2xl border border-border bg-section p-4 text-sm md:mt-6 md:mb-0"
    >
      <div className="flex gap-3">
        <UserRoundX className="mt-0.5 size-5 shrink-0 text-foreground-secondary" aria-hidden="true" />
        <div className="min-w-0 space-y-1">
          <h2 className="font-semibold break-words">{title}</h2>
          <p className="text-muted-foreground">{group.isErasedElsewhere ? text.unsentDescription : text.description}</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => void answer(true)}>{text.keep}</Button>
        <ConfirmButton
          title={text.eraseTitle}
          description={text.eraseDescription}
          action={text.erase}
          onConfirm={() => void answer(false)}
        >
          <Button variant="outline">{text.erase}</Button>
        </ConfirmButton>
      </div>
    </section>
  )
}
