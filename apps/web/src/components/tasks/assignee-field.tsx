import type { Task } from "@tickleaf/core"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useTaskActions } from "@/hooks/use-task-actions"
import { labels } from "@/lib/labels"
import { useMembers } from "@/lib/queries"
import { MemberAvatar } from "./member-avatar"

const NOBODY = "nobody"

export function AssigneeField({ task }: { task: Task }) {
  const { update } = useTaskActions()
  const { data: members = [] } = useMembers(task.spaceId)
  if (members.length === 0) return null
  const assigned = members.some((member) => member.id === task.assigneeId) ? task.assigneeId : null

  return (
    <div className="flex flex-col gap-1.5">
      <Label id="task-assignee-label" htmlFor="task-assignee" className="text-xs text-muted-foreground">
        {labels.assignee.title}
      </Label>
      <Select
        value={assigned ?? NOBODY}
        onValueChange={(value) => void update(task.id, { assigneeId: value === NOBODY ? null : value })}
      >
        <SelectTrigger id="task-assignee" labelId="task-assignee-label" className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NOBODY}>{labels.assignee.none}</SelectItem>
          {members.map((member) => (
            <SelectItem key={member.id} value={member.id}>
              <MemberAvatar member={member} decorative />
              <bdi>{member.name}</bdi>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}
