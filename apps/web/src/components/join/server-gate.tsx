import { useQuery } from "@tanstack/react-query"
import { type ReactNode, useState } from "react"
import { WelcomeLayout } from "@/components/startup/welcome-layout"
import { Button } from "@/components/ui/button"
import { CardContent } from "@/components/ui/card"
import type { DeepLink } from "@/lib/deep-links"
import { labels } from "@/lib/labels"
import { parseInviteLink, type ServerTrust, trustOfServer } from "@/lib/sharing"

const text = labels.join

type ServerGateProps = {
  link: DeepLink
  ownServerUrl: string | null
  /** The way out. */
  actions: ReactNode
  children: ReactNode
}

type InviteServer = { address: string; trust: ServerTrust }

async function serverOf(link: string, ownServerUrl: string | null): Promise<InviteServer> {
  const { serverUrl } = await parseInviteLink(link)
  return { address: new URL(serverUrl).host, trust: trustOfServer(serverUrl, ownServerUrl) }
}

/** Nothing inside contacts the server of an invitation before the person agreed, when it is on their own network. */
export function ServerGate({ link, ownServerUrl, actions, children }: ServerGateProps) {
  const [agreed, setAgreed] = useState(link.memberName !== undefined)
  const { data: server, isPending } = useQuery({
    queryKey: ["invitation-server", link.url, ownServerUrl],
    queryFn: () => serverOf(link.url, ownServerUrl),
    retry: false,
    gcTime: 0,
  })
  if (isPending) return null
  // A link that can't be read is explained by what is inside.
  if (agreed || !server || server.trust === "open") return children
  const refused = server.trust === "refused"
  return (
    <WelcomeLayout
      title={refused ? text.unusable : text.localTitle}
      description={refused ? text.localRefused(server.address) : text.localQuestion(server.address)}
    >
      <CardContent className="flex flex-col gap-2">
        {!refused && <Button onClick={() => setAgreed(true)}>{text.continue}</Button>}
        {actions}
      </CardContent>
    </WelcomeLayout>
  )
}
