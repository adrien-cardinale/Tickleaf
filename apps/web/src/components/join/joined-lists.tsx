import { Link } from "@tanstack/react-router"
import { ListLinks } from "@/components/sharing/list-links"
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
        {lists.length > 0 && <ListLinks lists={lists} />}
        <Button variant="outline" className="w-full" asChild>
          <Link to="/today">{text.continue}</Link>
        </Button>
      </CardContent>
    </WelcomeLayout>
  )
}
