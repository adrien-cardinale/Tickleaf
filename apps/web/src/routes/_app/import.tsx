import { useQueryClient } from "@tanstack/react-query"
import { createFileRoute, Link } from "@tanstack/react-router"
import { ImportIntro, ImportSigningIn } from "@/components/import/import-intro"
import { ImportResult } from "@/components/import/import-result"
import { ImportedLists, ImportRunning } from "@/components/import/import-running"
import { Button } from "@/components/ui/button"
import { ViewPage } from "@/components/view-page"
import { canSignInWithMicrosoft } from "@/lib/import/microsoft-auth"
import {
  cancelImport,
  type ImportState,
  resetImport,
  resumeImport,
  startImport,
  useImportSession,
} from "@/lib/import-session/import-session"
import { labels } from "@/lib/labels"

export const Route = createFileRoute("/_app/import")({
  component: ImportPage,
})

const text = labels.importScreen
// The name of the other app must not be cut at the end of a line, as "Microsoft To" / "Do".
const HEADING = text.title.replace("To Do", "To\u00a0Do")

type Stopped = Extract<ImportState, { step: "stopped" }>
type ImportStoppedProps = { state: Stopped; onSignIn: () => void; onResume: () => void }

function ImportStopped({ state: { reason, message, lists }, onSignIn, onResume }: ImportStoppedProps) {
  return (
    <div className="space-y-5">
      <div role="alert" className="space-y-1">
        <h2 className="text-lg font-semibold">{text.interrupted}</h2>
        <p className="text-muted-foreground">{reason === "offline" ? text.offline : message}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {reason === "signedOut" ? (
          <Button onClick={onSignIn}>{text.signInAgain}</Button>
        ) : (
          <Button onClick={onResume}>{text.resume}</Button>
        )}
        <Button variant="outline" onClick={cancelImport}>
          {text.later}
        </Button>
      </div>
      <ImportedLists lists={lists} />
    </div>
  )
}

function ImportUnavailable() {
  return (
    <div className="space-y-4">
      <h2 className="text-lg font-semibold">{text.unavailableTitle}</h2>
      <p className="text-muted-foreground">{text.unavailable}</p>
      <Button variant="outline" asChild>
        <Link to="/settings">{text.back}</Link>
      </Button>
    </div>
  )
}

function ImportStep() {
  const queryClient = useQueryClient()
  const state = useImportSession()
  const start = () => void startImport(queryClient)
  const resume = () => void resumeImport(queryClient)
  if (!canSignInWithMicrosoft()) return <ImportUnavailable />
  switch (state.step) {
    case "idle":
      return <ImportIntro error={state.error} onStart={start} />
    case "signing-in":
      return <ImportSigningIn code={state.code} />
    case "running":
      return <ImportRunning progress={state.progress} lists={state.lists} />
    case "stopped":
      return <ImportStopped state={state} onSignIn={start} onResume={resume} />
    case "done":
      return <ImportResult report={state.report} onAgain={resume} onOtherAccount={resetImport} />
  }
}

function ImportPage() {
  return (
    <ViewPage title={HEADING} documentTitle={text.title} description={text.intro}>
      <div className="max-w-xl">
        <ImportStep />
      </div>
    </ViewPage>
  )
}
