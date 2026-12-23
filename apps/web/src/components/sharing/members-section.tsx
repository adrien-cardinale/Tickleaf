import { useQueryClient } from "@tanstack/react-query"
import type { Member, Space } from "@tickleaf/core"
import { Pencil, UserMinus } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { messageOf } from "@/components/form-fields"
import { NameEditor } from "@/components/name-editor"
import { MemberAvatar } from "@/components/tasks/member-avatar"
import { Button } from "@/components/ui/button"
import { removeFromGroup } from "@/lib/groups/group-actions"
import { invitesQueryKey } from "@/lib/groups/group-queries"
import { labels } from "@/lib/labels"
import { useDbAction, useMembers } from "@/lib/queries"
import { updateOwnMember } from "@/lib/sharing"
import { ConfirmButton } from "./confirm-button"

const text = labels.share

function Myself({ member, spaceId }: { member: Member; spaceId: string }) {
  const execute = useDbAction()
  const [editing, setEditing] = useState(false)
  if (editing) {
    return (
      <NameEditor
        id={`member-${member.id}`}
        label={text.yourName}
        name={member.name}
        onDone={() => setEditing(false)}
        onRename={(name) => void execute((db) => updateOwnMember(db, spaceId, { name }))}
      />
    )
  }
  return (
    <>
      <span className="min-w-0 flex-1 truncate">
        <bdi>{member.name}</bdi> <span className="text-muted-foreground">({text.you})</span>
      </span>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={text.rename}
        title={text.rename}
        onClick={() => setEditing(true)}
      >
        <Pencil />
      </Button>
    </>
  )
}

function Other({ member, spaceId }: { member: Member; spaceId: string }) {
  const queryClient = useQueryClient()
  const [busy, setBusy] = useState(false)

  const remove = async () => {
    setBusy(true)
    try {
      await removeFromGroup(queryClient, spaceId, member.id)
      queryClient.removeQueries({ queryKey: invitesQueryKey(spaceId) })
      toast.success(text.removed(member.name))
    } catch (error) {
      toast.error(text.failed, { description: messageOf(error, labels.boot.unexpected) })
      setBusy(false)
    }
  }

  return (
    <>
      <span className="min-w-0 flex-1 truncate">
        <bdi>{member.name}</bdi>
      </span>
      <ConfirmButton
        title={text.removeTitle(member.name)}
        description={text.removeDescription(member.name)}
        action={text.remove}
        onConfirm={() => void remove()}
      >
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={text.removeMember(member.name)}
          title={text.removeMember(member.name)}
          disabled={busy}
        >
          <UserMinus />
        </Button>
      </ConfirmButton>
    </>
  )
}

export function MembersSection({ space }: { space: Space }) {
  const { data: members = [] } = useMembers(space.id)
  const isAlone = members.every(({ id }) => id === space.memberId)
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-medium">{text.members}</h3>
      <ul className="flex flex-col">
        {members.map((member) => (
          <li
            key={member.id}
            className="flex min-h-11 items-center gap-3 border-t border-border-inner py-1 first:border-0"
          >
            <MemberAvatar member={member} decorative className="size-7 text-xs" />
            {member.id === space.memberId ? (
              <Myself member={member} spaceId={space.id} />
            ) : (
              <Other member={member} spaceId={space.id} />
            )}
          </li>
        ))}
      </ul>
      {isAlone && <p className="text-sm text-muted-foreground">{text.alone}</p>}
    </section>
  )
}
