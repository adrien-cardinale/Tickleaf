import { Link } from "@tanstack/react-router"
import type { Project } from "@tickleaf/core"
import { ChevronRight } from "lucide-react"
import { ProjectDot } from "@/components/project-dot"

/** Lists to open, one per line: the way on, after joining, sharing or importing. */
export function ListLinks({ lists, onOpen }: { lists: readonly Project[]; onOpen?: () => void }) {
  return (
    <ul className="flex flex-col gap-2">
      {lists.map((list) => (
        <li key={list.id}>
          <Link
            to="/project/$projectId"
            params={{ projectId: list.id }}
            onClick={onOpen}
            className="flex min-h-12 items-center gap-3 rounded-2xl border border-border px-4 font-medium outline-none hover:bg-app focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ProjectDot color={list.color} />
            <span className="min-w-0 flex-1 truncate">
              <bdi>{list.name}</bdi>
            </span>
            <ChevronRight className="size-4 text-muted-foreground rtl:-scale-x-100" aria-hidden="true" />
          </Link>
        </li>
      ))}
    </ul>
  )
}
