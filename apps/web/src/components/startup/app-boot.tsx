import { type ReactNode, useCallback, useEffect, useState } from "react"
import { JoinWelcome } from "@/components/join/join-welcome"
import { KeyRequiredError } from "@/lib/crypto/onboarding"
import { usePendingDeepLink } from "@/lib/deep-links"
import { labels } from "@/lib/labels"
import { useDatabaseBlocked } from "@/lib/local-db/database-lock"
import { Onboarding } from "./onboarding"
import { StartupBlocked, StartupFailure, StartupLoading } from "./startup-screen"

type BootState = { kind: "loading" } | { kind: "onboarding" } | { kind: "ready" } | { kind: "failed"; message: string }

type AppBootProps = {
  boot: () => Promise<void>
  children: ReactNode
}

const STORAGE_ERRORS = new Set(["InvalidStateError", "SecurityError", "UnknownError"])

function failureMessage(error: unknown): string {
  if (error instanceof DOMException && error.name === "QuotaExceededError") return labels.boot.storageFull
  if (error instanceof DOMException && STORAGE_ERRORS.has(error.name)) return labels.boot.noIndexedDb
  if (error instanceof Error) return error.message
  return typeof error === "string" ? error : labels.boot.unexpected
}

function FirstOpening({ onDone }: { onDone: () => void }) {
  const invitation = usePendingDeepLink("join")
  const [hasAccount, setHasAccount] = useState(false)
  if (invitation === null || hasAccount) return <Onboarding onDone={onDone} restoring={hasAccount} />
  return (
    <JoinWelcome key={invitation.url} link={invitation} onDone={onDone} onHaveAccount={() => setHasAccount(true)} />
  )
}

export function AppBoot({ boot, children }: AppBootProps) {
  const [state, setState] = useState<BootState>({ kind: "loading" })
  const blocked = useDatabaseBlocked()

  const start = useCallback(() => {
    setState({ kind: "loading" })
    boot().then(
      () => setState({ kind: "ready" }),
      (error: unknown) =>
        setState(
          error instanceof KeyRequiredError
            ? { kind: "onboarding" }
            : { kind: "failed", message: failureMessage(error) },
        ),
    )
  }, [boot])

  useEffect(start, [start])

  if (state.kind === "ready") return children
  if (state.kind === "onboarding") return <FirstOpening onDone={start} />
  if (state.kind === "failed") return <StartupFailure message={state.message} onRetry={start} />
  return blocked ? <StartupBlocked /> : <StartupLoading />
}
