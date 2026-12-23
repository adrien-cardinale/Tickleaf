import { useQuery, useQueryClient } from "@tanstack/react-query"
import { ChevronRight, Link2 } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { messageOf } from "@/components/form-fields"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { formatDateTime } from "@/lib/format"
import { inviteToGroup, turnOffGroupInvite } from "@/lib/groups/group-actions"
import { invitesQuery, invitesQueryKey } from "@/lib/groups/group-queries"
import { labels } from "@/lib/labels"
import { DEFAULT_INVITE_DAYS, type Invite, MAX_INVITE_DAYS } from "@/lib/sharing"
import { ConfirmButton } from "./confirm-button"
import { InviteLinkView } from "./invite-link-view"

const text = labels.share
const DURATIONS = [1, DEFAULT_INVITE_DAYS, 30, MAX_INVITE_DAYS] as const

type InviteSectionProps = {
  spaceId: string
  groupName: string
  myName: string
  /** Prepares a link right away when there is none, for a list that has just been shared. */
  createsNow?: boolean
}

/** Creates a link and shows it first in the list. */
function useCreateInvite(spaceId: string) {
  const queryClient = useQueryClient()
  const [busy, setBusy] = useState(false)
  const create = async (days?: number) => {
    setBusy(true)
    try {
      const invite = await inviteToGroup(spaceId, days)
      queryClient.setQueryData<Invite[]>(invitesQueryKey(spaceId), (known = []) => [invite, ...known])
    } catch (error) {
      toast.error(text.linkFailed, { description: messageOf(error, labels.boot.unexpected) })
    } finally {
      setBusy(false)
    }
  }
  return { busy, create }
}

function NewLink({ spaceId, isFirst }: { spaceId: string; isFirst: boolean }) {
  const { busy, create } = useCreateInvite(spaceId)
  const [days, setDays] = useState<number>(DEFAULT_INVITE_DAYS)
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant={isFirst ? "default" : "outline"}
        className="flex-1"
        onClick={() => void create(days)}
        disabled={busy}
      >
        <Link2 />
        {text.newLink}
      </Button>
      <Select value={String(days)} onValueChange={(value) => setDays(Number(value))}>
        <SelectTrigger aria-label={text.validFor} className="w-32">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {DURATIONS.map((duration) => (
            <SelectItem key={duration} value={String(duration)}>
              {text.days(duration)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

function ActiveLinks({ spaceId, invites }: { spaceId: string; invites: readonly Invite[] }) {
  const queryClient = useQueryClient()
  const revoke = async (id: string) => {
    try {
      await turnOffGroupInvite(queryClient, spaceId, id)
      queryClient.setQueryData<Invite[]>(invitesQueryKey(spaceId), (known = []) => known.filter((one) => one.id !== id))
      toast.success(text.revoked)
    } catch (error) {
      toast.error(text.failed, { description: messageOf(error, labels.boot.unexpected) })
    }
  }
  return (
    <ul className="flex flex-col">
      {invites.map((invite) => (
        <li key={invite.id} className="flex items-center gap-2 border-t border-border-inner py-1 text-sm">
          <span className="min-w-0 flex-1 text-muted-foreground">
            <span dir="ltr" className="font-mono text-foreground">
              …{invite.link.slice(-5)}
            </span>{" "}
            {text.expires(formatDateTime(invite.expiresAt))}
          </span>
          <ConfirmButton
            title={text.revokeTitle}
            description={text.revokeEffect}
            action={text.revoke}
            onConfirm={() => void revoke(invite.id)}
          >
            <Button variant="ghost" size="sm">
              {text.revoke}
            </Button>
          </ConfirmButton>
        </li>
      ))}
    </ul>
  )
}

export function InviteSection({ spaceId, groupName, myName, createsNow = false }: InviteSectionProps) {
  const { data: invites, error, refetch, isPending } = useQuery(invitesQuery(spaceId))
  const { busy, create } = useCreateInvite(spaceId)
  const created = useRef(false)
  const isMissing = createsNow && invites?.length === 0

  useEffect(() => {
    if (!isMissing || created.current) return
    created.current = true
    void create()
  })

  if (isPending || (isMissing && (busy || !created.current))) return <Skeleton className="h-32 w-full rounded-2xl" />
  if (!invites) {
    return (
      <div className="space-y-2">
        <div role="alert" className="text-sm">
          <p>{text.linkFailed}</p>
          <p className="text-muted-foreground">{messageOf(error, "")}</p>
        </div>
        <Button variant="outline" onClick={() => void refetch()}>
          {text.retry}
        </Button>
      </div>
    )
  }

  const [latest] = invites
  return (
    <div className="space-y-4">
      {latest && <InviteLinkView invite={latest} groupName={groupName} myName={myName} />}
      {latest ? (
        <details className="group">
          <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 rounded-sm text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
            <ChevronRight
              className="size-4 text-muted-foreground transition-transform group-open:rotate-90 rtl:rotate-180 rtl:group-open:rotate-90"
              aria-hidden="true"
            />
            {text.links} ({invites.length})
          </summary>
          <div className="space-y-2">
            <ActiveLinks spaceId={spaceId} invites={invites} />
            <NewLink spaceId={spaceId} isFirst={false} />
          </div>
        </details>
      ) : (
        <NewLink spaceId={spaceId} isFirst />
      )}
    </div>
  )
}
