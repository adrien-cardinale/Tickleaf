import { useQueryClient } from "@tanstack/react-query"
import { Link, useNavigate, useRouterState } from "@tanstack/react-router"
import type { Project, Space } from "@tickleaf/core"
import { DoorOpen, Undo2 } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { messageOf } from "@/components/form-fields"
import { ProjectDot } from "@/components/project-dot"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { useWorkspace } from "@/components/workspace-context"
import { leaveGroup, stopSharingList } from "@/lib/groups/group-actions"
import { labels } from "@/lib/labels"
import { useMembers, useProjects, useSpaces } from "@/lib/queries"
import { UnsentChangesError } from "@/lib/sharing"
import { ConfirmButton, ConfirmDialog } from "./confirm-button"
import { GroupStatus } from "./group-status"
import { InviteSection } from "./invite-section"
import { ListLinks } from "./list-links"
import { MembersSection } from "./members-section"
import { ShareForm } from "./share-form"
import { ShareInbox } from "./share-inbox"

const text = labels.share

function useStopSharing() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const { closeSharing } = useWorkspace()
  const run = async (action: () => Promise<string | null>, message: string, onUnsent?: () => void) => {
    try {
      const listId = await action()
      closeSharing()
      toast.success(message)
      if (!pathname.includes("/project/")) return
      if (listId === null) await navigate({ to: "/today", replace: true })
      else await navigate({ to: "/project/$projectId", params: { projectId: listId }, replace: true })
    } catch (error) {
      if (onUnsent && error instanceof UnsentChangesError) onUnsent()
      else toast.error(text.failed, { description: messageOf(error, labels.boot.unexpected) })
    }
  }
  return {
    stop: (id: string) => run(() => stopSharingList(queryClient, id), text.stopped),
    leave: (spaceId: string, onUnsent?: () => void) =>
      run(
        async () => {
          await leaveGroup(queryClient, spaceId, onUnsent === undefined)
          return null
        },
        text.left,
        onUnsent,
      ),
  }
}

function useListsOf(space: Space): Project[] {
  const { data: projects = [] } = useProjects()
  return projects.filter(({ spaceId, parentId }) => spaceId === space.id && !parentId)
}

/** Opened for the group itself, the dialog leads to its lists. */
function GroupLists({ space }: { space: Space }) {
  const lists = useListsOf(space)
  const { closeSharing } = useWorkspace()
  if (lists.length === 0) return null
  return (
    <section className="space-y-2">
      <h3 className="font-semibold">{text.groupLists}</h3>
      <ListLinks lists={lists} onOpen={closeSharing} />
    </section>
  )
}

function OtherLists({ space, list }: { space: Space; list: Project }) {
  const { closeSharing } = useWorkspace()
  const others = useListsOf(space).filter(({ id }) => id !== list.id)
  if (others.length === 0) return null
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-medium">{text.otherLists}</h3>
      <ul className="flex flex-wrap gap-2">
        {others.map((other) => (
          <li key={other.id} className="max-w-full">
            <Link
              to="/project/$projectId"
              params={{ projectId: other.id }}
              onClick={closeSharing}
              className="flex max-w-full items-center gap-2 rounded-full bg-app px-3 py-1.5 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11"
            >
              <ProjectDot color={other.color} />
              <span className="truncate">
                <bdi>{other.name}</bdi>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

type GroupPanelProps = { space: Space; list: Project | null; invites: boolean }

function GroupPanel({ space, list, invites }: GroupPanelProps) {
  const { data: members = [] } = useMembers(space.id)
  const { stop, leave } = useStopSharing()
  const [busy, setBusy] = useState(false)
  const [losesChanges, setLosesChanges] = useState(false)
  const myName = members.find(({ id }) => id === space.memberId)?.name ?? ""
  const isAlone = members.length < 2
  const whileBusy = async (action: Promise<void>) => {
    setBusy(true)
    await action
    setBusy(false)
  }

  return (
    <>
      <DialogHeader className="pe-8 text-start sm:text-start">
        <DialogTitle className="leading-snug">
          <bdi>{space.name}</bdi>
        </DialogTitle>
        {list && <DialogDescription>{text.groupDescription(list.name)}</DialogDescription>}
        <GroupStatus spaceId={space.id} />
      </DialogHeader>
      <InviteSection spaceId={space.id} groupName={space.name} myName={myName} createsNow={invites} />
      {!list && <GroupLists space={space} />}
      <MembersSection space={space} />
      {list && <OtherLists space={space} list={list} />}
      <div className="flex flex-col items-start gap-1 border-t border-border-inner pt-3">
        {list && (
          <ConfirmButton
            title={text.stopTitle(list.name)}
            description={text.stopDescription}
            action={text.stop}
            onConfirm={() => void whileBusy(stop(list.id))}
          >
            <Button variant="ghost" className="-ms-3" disabled={busy}>
              <Undo2 />
              {text.stop}
            </Button>
          </ConfirmButton>
        )}
        <ConfirmButton
          title={text.leaveTitle(space.name)}
          description={isAlone ? text.leaveAlone : text.leaveDescription}
          action={text.leave}
          onConfirm={() => void whileBusy(leave(space.id, () => setLosesChanges(true)))}
        >
          <Button variant="ghost" className="-ms-3 text-destructive hover:text-destructive" disabled={busy}>
            <DoorOpen />
            {text.leave}
          </Button>
        </ConfirmButton>
        <ConfirmDialog
          open={losesChanges}
          onOpenChange={setLosesChanges}
          title={text.leaveTitle(space.name)}
          description={text.leaveUnsent}
          action={text.leaveAnyway}
          onConfirm={() => void whileBusy(leave(space.id))}
        />
      </div>
    </>
  )
}

function UnsharedPanel({ list }: { list: Project }) {
  const { openSharing } = useWorkspace()
  const navigate = useNavigate()
  const pathname = useRouterState({ select: (state) => state.location.pathname })

  return (
    <>
      <DialogHeader className="pe-8 text-start sm:text-start">
        <DialogTitle className="leading-snug">{text.dialogTitle(list.name)}</DialogTitle>
        <DialogDescription className="sr-only">{text.consequence}</DialogDescription>
      </DialogHeader>
      <ShareForm
        lists={[list]}
        onShared={({ listIds: [listId] }) => {
          if (listId === undefined) return
          openSharing({ kind: "list", id: listId, invites: true })
          if (pathname.includes("/project/")) {
            void navigate({ to: "/project/$projectId", params: { projectId: listId }, replace: true })
          }
        }}
      />
    </>
  )
}

function SharePanel() {
  const { sharing } = useWorkspace()
  const { data: projects = [] } = useProjects()
  const { data: spaces = [] } = useSpaces()
  if (sharing === null) return null
  if (sharing.kind === "inbox") return <ShareInbox />
  const list = sharing.kind === "list" ? (projects.find(({ id }) => id === sharing.id) ?? null) : null
  const space = spaces.find((one) =>
    sharing.kind === "group" ? one.memberId === sharing.memberId : one.id === list?.spaceId,
  )
  if (space) return <GroupPanel key={space.memberId} space={space} list={list} invites={"invites" in sharing} />
  return list && list.spaceId === null ? <UnsharedPanel key={list.id} list={list} /> : null
}

export function ShareDialog() {
  const { sharing, closeSharing } = useWorkspace()
  return (
    <Dialog open={sharing !== null} onOpenChange={(open) => !open && closeSharing()}>
      <DialogContent className="max-w-[calc(100%-1rem)] gap-5 p-5 sm:max-w-md sm:p-6">
        <SharePanel />
      </DialogContent>
    </Dialog>
  )
}
