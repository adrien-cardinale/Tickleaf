import { Link, useMatchRoute, useParams } from "@tanstack/react-router"
import { ancestorsOf, type Project, type ProjectColor } from "@tickleaf/core"
import { navigationItems, settingsItem } from "@/components/navigation"
import { ProjectDot } from "@/components/project-dot"
import { labels } from "@/lib/labels"
import { useProjects } from "@/lib/queries"

type Trail = { ancestors: readonly Project[]; current: string; color?: ProjectColor }

const pageItems = [...navigationItems, settingsItem]

function useTrail(): Trail | null {
  const matchRoute = useMatchRoute()
  const { projectId, label } = useParams({ strict: false })
  const { data: projects = [] } = useProjects()

  if (projectId !== undefined) {
    const project = projects.find((candidate) => candidate.id === projectId)
    if (!project) return { ancestors: [], current: labels.views.project.fallbackTitle }
    return { ancestors: ancestorsOf(projects, project.id), current: project.name, color: project.color }
  }

  if (label !== undefined) return { ancestors: [], current: label }

  const page = pageItems.find((item) => matchRoute({ to: item.to }))
  return page ? { ancestors: [], current: page.title } : null
}

export function AppBreadcrumb() {
  const trail = useTrail()
  if (!trail) return null

  return (
    <nav
      aria-label={labels.nav.breadcrumb}
      className="min-w-0 max-md:flex max-md:flex-1 max-md:items-center max-md:gap-2"
    >
      {trail.color && <ProjectDot color={trail.color} className="md:hidden" />}
      <ol className="flex min-w-0 items-center gap-2 text-[13px] text-muted-foreground max-md:text-sm max-md:text-foreground-secondary">
        {trail.ancestors.map((ancestor) => (
          <li key={ancestor.id} className="flex min-w-0 items-center gap-2">
            <Link
              to="/project/$projectId"
              params={{ projectId: ancestor.id }}
              className="truncate rounded-sm hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <bdi>{ancestor.name}</bdi>
            </Link>
            <span aria-hidden="true">/</span>
          </li>
        ))}
        <li
          aria-current="page"
          className="min-w-0 truncate font-medium text-foreground max-md:font-normal max-md:text-foreground-secondary"
        >
          <bdi>{trail.current}</bdi>
        </li>
      </ol>
    </nav>
  )
}
