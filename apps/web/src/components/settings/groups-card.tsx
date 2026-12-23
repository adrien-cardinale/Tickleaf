import { Link } from "@tanstack/react-router"
import type { Space } from "@tickleaf/core"
import { Link2 } from "lucide-react"
import { GroupPeople } from "@/components/sharing/group-people"
import { GroupStatus } from "@/components/sharing/group-status"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { useWorkspace } from "@/components/workspace-context"
import { labels } from "@/lib/labels"
import { useMembers, useProjects, useSpaces } from "@/lib/queries"

const text = labels.share

function Group({ space }: { space: Space }) {
  const { openSharing } = useWorkspace()
  const { data: members = [] } = useMembers(space.id)
  const { data: projects = [] } = useProjects()
  const lists = projects.filter(({ spaceId, parentId }) => spaceId === space.id && parentId === null).length
  return (
    <li className="flex items-center gap-3 border-t border-border-inner py-3 first:border-0 first:pt-0">
      <div className="min-w-0 flex-1">
        <p className="font-medium [overflow-wrap:anywhere]">{text.sharedWith(space.name, members.length)}</p>
        <p className="text-sm text-muted-foreground">{text.lists(lists)}</p>
        <GroupStatus spaceId={space.id} onlyTrouble />
      </div>
      <GroupPeople spaceId={space.id} />
      <Button variant="outline" size="sm" onClick={() => openSharing({ kind: "group", memberId: space.memberId })}>
        {text.manage}
      </Button>
    </li>
  )
}

export function GroupsCard() {
  const { data: spaces = [] } = useSpaces()
  return (
    <Card>
      <CardHeader>
        <CardTitle>{text.settingsTitle}</CardTitle>
        <CardDescription>{spaces.length === 0 ? text.settingsEmpty : text.settingsDescription}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {spaces.length > 0 && (
          <ul className="flex flex-col">
            {spaces.map((space) => (
              <Group key={space.id} space={space} />
            ))}
          </ul>
        )}
        <Button variant="outline" asChild>
          <Link to="/join">
            <Link2 />
            {text.haveLink}
          </Link>
        </Button>
      </CardContent>
    </Card>
  )
}
