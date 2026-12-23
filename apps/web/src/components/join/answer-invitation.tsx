import { type QueryClient, useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import type { Space } from "@tickleaf/core"
import { useEffect, useRef, useState } from "react"
import { messageOf } from "@/components/form-fields"
import { WelcomeLayout } from "@/components/startup/welcome-layout"
import { Button } from "@/components/ui/button"
import { CardContent } from "@/components/ui/card"
import { activeAccount } from "@/lib/account/account-index"
import { useDeviceAccounts } from "@/lib/account/accounts-query"
import { getCurrentAccount } from "@/lib/account/current-account"
import { type DeepLink, discardDeepLink, pendingDeepLink } from "@/lib/deep-links"
import { joinGroup } from "@/lib/groups/group-actions"
import { useMyName } from "@/lib/groups/group-queries"
import { labels } from "@/lib/labels"
import { projectsQuery, runDb, useSpaces } from "@/lib/queries"
import { findOwnCopies } from "@/lib/sharing"
import { InvitationCard, useInvitation } from "./invitation-card"
import { ServerGate } from "./server-gate"

const text = labels.join

/** The only list of the group, unless something has to be asked about it: a choice of one is no choice. */
async function onlyListOf(queryClient: QueryClient, spaceId: string): Promise<string | null> {
  const projects = await queryClient.fetchQuery({ ...projectsQuery, staleTime: 0 })
  const [list, ...others] = projects.filter((project) => project.spaceId === spaceId && project.parentId === null)
  if (!list || others.length > 0) return null
  const copies = await runDb(findOwnCopies)
  return copies.some((copy) => copy.spaceId === spaceId) ? null : list.id
}

function useAccountNote(): string | undefined {
  const { data: index } = useDeviceAccounts()
  const account = index && index.accounts.length > 1 ? activeAccount(index) : null
  return account ? text.account(account.label) : undefined
}

function NotNow({ link }: { link: DeepLink }) {
  const navigate = useNavigate()
  const refuse = async () => {
    await navigate({ to: "/today", replace: true })
    discardDeepLink(link.url)
  }
  return (
    <Button variant="ghost" className="w-full" onClick={() => void refuse()}>
      {text.notNow}
    </Button>
  )
}

type AnswerInvitationProps = { link: DeepLink; onJoined: (memberId: string) => void }

export function AnswerInvitation(props: AnswerInvitationProps) {
  const { link } = props
  return (
    <ServerGate link={link} ownServerUrl={getCurrentAccount().serverUrl} actions={<NotNow link={link} />}>
      <Answer {...props} />
    </ServerGate>
  )
}

function Answer({ link, onJoined }: AnswerInvitationProps) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { data: invitation } = useInvitation(link.url)
  const { data: spaces = [] } = useSpaces()
  const myName = useMyName()
  const note = useAccountNote()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const accepted = useRef(false)

  const open = async ({ id, memberId }: Pick<Space, "id" | "memberId">) => {
    // Another invitation arrived in the meantime: it is on screen now.
    if (pendingDeepLink("join")?.url !== link.url) return
    const listId = await onlyListOf(queryClient, id)
    if (listId === null) onJoined(memberId)
    else await navigate({ to: "/project/$projectId", params: { projectId: listId }, replace: true })
    discardDeepLink(link.url)
  }

  const join = async (memberName: string) => {
    setBusy(true)
    setError(null)
    try {
      await open(await joinGroup(queryClient, link.url, memberName))
    } catch (caught) {
      setError(messageOf(caught, labels.boot.unexpected))
      setBusy(false)
    }
  }

  // They already agreed, on the page that came before their account was open.
  useEffect(() => {
    if (link.memberName === undefined || accepted.current) return
    accepted.current = true
    void join(link.memberName)
  })

  const known = spaces.find(({ id }) => id === invitation?.spaceId)
  if (known && !busy) {
    return (
      <WelcomeLayout title={text.already(known.name)}>
        <CardContent>
          <Button className="w-full" onClick={() => void open(known)}>
            {text.open}
          </Button>
        </CardContent>
      </WelcomeLayout>
    )
  }

  if (link.memberName !== undefined && error === null) {
    return (
      <WelcomeLayout title={text.joining}>
        <CardContent aria-busy="true" />
      </WelcomeLayout>
    )
  }

  return (
    <InvitationCard
      link={link.url}
      initialName={link.memberName ?? myName}
      note={note}
      busy={busy}
      error={error}
      onJoin={(memberName) => void join(memberName)}
      actions={<NotNow link={link} />}
    />
  )
}
