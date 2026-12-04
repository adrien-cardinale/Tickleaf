import { Link, useMatchRoute, useParams } from "@tanstack/react-router"
import { ancestorsOf, type Project } from "@tickleaf/core"
import { navigationItems, settingsItem } from "@/components/navigation"
import { labels } from "@/lib/labels"
import { useProjects } from "@/lib/queries"
import { cn } from "@/lib/utils"

type Trail = { ancestors: readonly Project[]; current: string }

const pageItems = [...navigationItems, settingsItem]

function useTrail(): Trail | null {
  const matchRoute = useMatchRoute()
  const { projectId } = useParams({ strict: false })
  const { data: projects = [] } = useProjects()

  if (projectId !== undefined) {
    const project = projects.find((candidate) => candidate.id === projectId)
    if (!project) return { ancestors: [], current: labels.views.project.fallbackTitle }
    return { ancestors: ancestorsOf(projects, project.id), current: project.name }
  }

  const page = pageItems.find((item) => matchRoute({ to: item.to }))
  return page ? { ancestors: [], current: page.title } : null
}

export function AppBreadcrumb() {
  const trail = useTrail()
  if (!trail) return null

  return (
    <nav aria-label={labels.nav.breadcrumb} className={cn("min-w-0", trail.ancestors.length === 0 && "max-md:hidden")}>
      <ol className="flex min-w-0 items-center gap-2 text-[13px] text-muted-foreground">
        {trail.ancestors.map((ancestor) => (
          <li key={ancestor.id} className="flex min-w-0 items-center gap-2">
            <Link
              to="/project/$projectId"
              params={{ projectId: ancestor.id }}
              className="truncate rounded-sm hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {ancestor.name}
            </Link>
            <span aria-hidden="true">/</span>
          </li>
        ))}
        <li aria-current="page" className="min-w-0 truncate font-medium text-foreground">
          {trail.current}
        </li>
      </ol>
    </nav>
  )
}
