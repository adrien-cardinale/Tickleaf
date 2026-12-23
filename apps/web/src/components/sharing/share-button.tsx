import type { Project } from "@tickleaf/core"
import { UserPlus } from "lucide-react"
import { useWorkspace } from "@/components/workspace-context"
import { labels } from "@/lib/labels"
import { useMembers, useSpaces } from "@/lib/queries"
import { GroupPeople } from "./group-people"

const text = labels.share

/** Under the title of a list: who it is shared with, or how to share it. */
export function ShareButton({ project }: { project: Project }) {
  const { openSharing } = useWorkspace()
  const { data: spaces = [] } = useSpaces()
  const { data: members = [] } = useMembers(project.spaceId)
  const space = spaces.find(({ id }) => id === project.spaceId)

  return (
    <button
      type="button"
      onClick={() => openSharing({ kind: "list", id: project.id })}
      aria-label={space ? `${text.shared} : ${text.sharedWith(space.name, members.length)}` : undefined}
      className="inline-flex min-h-8 max-w-full items-center gap-2 rounded-full border border-border px-3 text-sm font-medium text-foreground outline-none hover:bg-app focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-10"
    >
      {space ? (
        <>
          <GroupPeople spaceId={space.id} className="ps-1" />
          <span className="truncate">
            <bdi>{space.name}</bdi>
          </span>
        </>
      ) : (
        <>
          <UserPlus className="size-4" aria-hidden="true" />
          {text.share}
        </>
      )}
    </button>
  )
}
