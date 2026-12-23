import { Link } from "@tanstack/react-router"
import { ListLinks } from "@/components/sharing/list-links"
import { MergeOffers } from "@/components/sharing/merge-offer"
import { WelcomeLayout } from "@/components/startup/welcome-layout"
import { Button } from "@/components/ui/button"
import { CardContent } from "@/components/ui/card"
import { labels } from "@/lib/labels"
import { useProjects, useSpaces } from "@/lib/queries"

const text = labels.join

/**
 * Where one lands with several lists, or with a copy of one of them to bring together. `memberId` says which group:
 * unlike the id of the space, it stays when the key changes.
 */
export function JoinedLists({ memberId }: { memberId: string }) {
  const { data: projects = [] } = useProjects()
  const { data: spaces = [] } = useSpaces()
  const space = spaces.find((one) => one.memberId === memberId)
  const lists = projects.filter((project) => project.spaceId === space?.id && project.parentId === null)

  return (
    <WelcomeLayout
      title={text.welcome(space?.name ?? "")}
      description={lists.length > 0 ? text.listsReady : text.listsLater}
    >
      <CardContent className="space-y-5">
        {space && <MergeOffers spaceId={space.id} />}
        {lists.length > 0 && <ListLinks lists={lists} />}
        <Button variant="outline" className="w-full" asChild>
          <Link to="/today">{text.continue}</Link>
        </Button>
      </CardContent>
    </WelcomeLayout>
  )
}
