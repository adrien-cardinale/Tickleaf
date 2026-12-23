import { Link } from "@tanstack/react-router"
import type { Project } from "@tickleaf/core"
import { ProjectDot } from "@/components/project-dot"
import { labels } from "@/lib/labels"

type SubprojectListProps = {
  subprojects: readonly Project[]
  openCountOf: (project: Project) => number
}

export function SubprojectList({ subprojects, openCountOf }: SubprojectListProps) {
  if (subprojects.length === 0) return null
  const text = labels.views.project
  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-section">
      <h2 className="px-4 py-3 text-[15px] font-bold">{text.subprojects}</h2>
      <ul className="flex flex-col">
        {subprojects.map((subproject) => (
          <li key={subproject.id} className="border-t border-border-inner bg-background">
            <Link
              to="/project/$projectId"
              params={{ projectId: subproject.id }}
              className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-app focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset focus-visible:outline-none"
            >
              <ProjectDot color={subproject.color} />
              <span className="min-w-0 flex-1 truncate font-medium">
                <bdi>{subproject.name}</bdi>
              </span>
              <span className="shrink-0 text-muted-foreground tabular-nums">
                {text.subprojectCount(openCountOf(subproject))}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
