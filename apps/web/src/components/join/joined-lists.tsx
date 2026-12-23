import { Link } from "@tanstack/react-router"
import { ChevronRight } from "lucide-react"
import { ProjectDot } from "@/components/project-dot"
import { MergeOffers } from "@/components/sharing/merge-offer"
import { WelcomeLayout } from "@/components/startup/welcome-layout"
import { Button } from "@/components/ui/button"
import { CardContent } from "@/components/ui/card"
import { labels } from "@/lib/labels"
import { useProjects, useSpaces } from "@/lib/queries"

const text = labels.join

/** Where one lands with several lists, or with a copy of one of them to bring together. */
export function JoinedLists({ spaceId }: { spaceId: string }) {
  const { data: projects = [] } = useProjects()
  const { data: spaces = [] } = useSpaces()
  const lists = projects.filter((project) => project.spaceId === spaceId && project.parentId === null)
  const name = spaces.find(({ id }) => id === spaceId)?.name ?? ""

  return (
    <WelcomeLayout title={text.welcome(name)} description={lists.length > 0 ? text.listsReady : text.listsLater}>
      <CardContent className="space-y-5">
        <MergeOffers spaceId={spaceId} />
        {lists.length > 0 && (
          <ul className="flex flex-col gap-2">
            {lists.map((list) => (
              <li key={list.id}>
                <Link
                  to="/project/$projectId"
                  params={{ projectId: list.id }}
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
        )}
        <Button variant="outline" className="w-full" asChild>
          <Link to="/today">{text.continue}</Link>
        </Button>
      </CardContent>
    </WelcomeLayout>
  )
}
