import { useState } from "react"
import { messageOf } from "@/components/form-fields"
import { Button } from "@/components/ui/button"
import { openEmptyAccount } from "@/lib/crypto/onboarding"
import { confirmJoin, type DeepLink } from "@/lib/deep-links"
import { labels } from "@/lib/labels"
import { asksForServerUrl } from "@/lib/runtime"
import { parseInviteLink } from "@/lib/sharing"
import { InvitationCard } from "./invitation-card"
import { ServerGate } from "./server-gate"

type JoinWelcomeProps = { link: DeepLink; onDone: () => void; onHaveAccount: () => void }

/** An invitation opened before Tickleaf was ever used here: the account is made in the same step. */
export function JoinWelcome({ link, onDone, onHaveAccount }: JoinWelcomeProps) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const join = async (memberName: string) => {
    setBusy(true)
    try {
      const { serverUrl } = await parseInviteLink(link.url)
      await openEmptyAccount(asksForServerUrl() ? serverUrl : null)
      confirmJoin(link.url, memberName)
      onDone()
    } catch (caught) {
      setError(messageOf(caught, labels.onboarding.saveFailed))
      setBusy(false)
    }
  }

  const actions = (
    <Button
      variant="ghost"
      className="h-auto min-h-9 w-full whitespace-normal pointer-coarse:h-auto pointer-coarse:min-h-11"
      onClick={onHaveAccount}
    >
      {labels.join.haveAccount}
    </Button>
  )

  return (
    <ServerGate link={link} ownServerUrl={null} actions={actions}>
      <InvitationCard
        link={link.url}
        busy={busy}
        error={error}
        onJoin={(memberName) => void join(memberName)}
        actions={actions}
      />
    </ServerGate>
  )
}
