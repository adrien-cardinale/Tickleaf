import { Check, Import, KeyRound, Plus } from "lucide-react"
import { useEffect, useState } from "react"
import { toast } from "sonner"
import { FieldError, messageOf } from "@/components/form-fields"
import { RecoveryKey } from "@/components/sync/recovery-key"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { CardContent, CardFooter } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { formatMasterKey, generateMasterKey, parseMasterKey } from "@/lib/crypto/master-key"
import { completeOnboarding, openEmptyAccount } from "@/lib/crypto/onboarding"
import { canSignInWithMicrosoft } from "@/lib/import/microsoft-auth"
import { labels } from "@/lib/labels"
import { asksForServerUrl, isMobileApp } from "@/lib/runtime"
import { parseServerUrl } from "@/lib/sync/server-url"
import { withUnbrokenName } from "@/lib/unbroken-name"
import { OpenedLinkPrompt } from "./opened-link-prompt"
import { ScanLinkButton } from "./scan-link-button"
import { WelcomeLayout } from "./welcome-layout"

type Mode = "choose" | "create" | "restore"

type StepProps = { onDone: () => void; onBack: () => void }

const FOOTER_CLASS = "flex-col-reverse gap-2 sm:flex-row sm:justify-end"
const START_BUTTON_CLASS = "h-auto min-h-12 whitespace-normal text-base pointer-coarse:h-auto"
const FOOTER_BUTTON_CLASS = "w-full sm:w-auto"

function ServerField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  if (!asksForServerUrl()) return null
  return (
    <div className="space-y-2">
      <Label htmlFor="server-url">{labels.onboarding.serverLabel}</Label>
      <Input
        id="server-url"
        type="url"
        inputMode="url"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        autoComplete="url"
        placeholder={labels.onboarding.serverPlaceholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      <p className="text-sm text-muted-foreground">{labels.onboarding.serverHint}</p>
    </div>
  )
}

function useServerField() {
  const [serverInput, setServerInput] = useState("")
  const read = (): { ok: true; url: string | null } | { ok: false } => {
    if (serverInput.trim() === "") return { ok: true, url: null }
    const url = parseServerUrl(serverInput)
    return url === null ? { ok: false } : { ok: true, url }
  }
  return { serverInput, setServerInput, read }
}

function CreateKeyStep({ onDone, onBack }: StepProps) {
  const [key] = useState(generateMasterKey)
  const [phrase, setPhrase] = useState("")
  const [saved, setSaved] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const server = useServerField()

  useEffect(() => {
    formatMasterKey(key).then(setPhrase, (caught: unknown) =>
      setError(messageOf(caught, labels.onboarding.keyGenerationFailed)),
    )
  }, [key])

  const submit = async () => {
    const serverUrl = server.read()
    if (!serverUrl.ok) return setError(labels.onboarding.invalidServer)
    setPending(true)
    try {
      await completeOnboarding({ key, created: true, serverUrl: serverUrl.url })
      onDone()
    } catch (caught) {
      setError(messageOf(caught, labels.onboarding.saveFailed))
      setPending(false)
    }
  }

  return (
    <>
      <CardContent className="space-y-4">
        <Alert>
          <KeyRound />
          <AlertTitle>{labels.onboarding.warningTitle}</AlertTitle>
          <AlertDescription>{labels.onboarding.warningDescription}</AlertDescription>
        </Alert>
        <RecoveryKey phrase={phrase} />
        <ServerField value={server.serverInput} onChange={server.setServerInput} />
        <div className="flex items-center gap-2">
          <Checkbox id="key-saved" checked={saved} onCheckedChange={(value) => setSaved(value === true)} />
          <Label htmlFor="key-saved">{labels.onboarding.savedConfirm}</Label>
        </div>
        <FieldError>{error}</FieldError>
      </CardContent>
      <CardFooter className={FOOTER_CLASS}>
        <Button variant="outline" className={FOOTER_BUTTON_CLASS} onClick={onBack} disabled={pending}>
          {labels.onboarding.back}
        </Button>
        <Button
          className={FOOTER_BUTTON_CLASS}
          onClick={() => void submit()}
          disabled={!saved || phrase === "" || pending}
        >
          <Check />
          {labels.onboarding.continue}
        </Button>
      </CardFooter>
    </>
  )
}

function RestoreKeyStep({ onDone, onBack }: StepProps) {
  const [phrase, setPhrase] = useState("")
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const server = useServerField()

  const submit = async () => {
    const serverUrl = server.read()
    if (!serverUrl.ok) return setError(labels.onboarding.invalidServer)
    setPending(true)
    try {
      const key = await parseMasterKey(phrase)
      await completeOnboarding({ key, created: false, serverUrl: serverUrl.url })
      onDone()
    } catch (caught) {
      setError(messageOf(caught, labels.onboarding.saveFailed))
      setPending(false)
    }
  }

  return (
    <>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="recovery-key">{labels.onboarding.yourKey}</Label>
          <Textarea
            id="recovery-key"
            className="font-mono"
            rows={3}
            spellCheck={false}
            autoCapitalize="characters"
            autoComplete="off"
            placeholder={labels.onboarding.keyPlaceholder}
            value={phrase}
            aria-invalid={error !== null}
            onChange={(event) => {
              setPhrase(event.target.value)
              setError(null)
            }}
          />
        </div>
        <ServerField value={server.serverInput} onChange={server.setServerInput} />
        <FieldError>{error}</FieldError>
      </CardContent>
      <CardFooter className={FOOTER_CLASS}>
        <Button variant="outline" className={FOOTER_BUTTON_CLASS} onClick={onBack} disabled={pending}>
          {labels.onboarding.back}
        </Button>
        <Button
          className={FOOTER_BUTTON_CLASS}
          onClick={() => void submit()}
          disabled={phrase.trim() === "" || pending}
        >
          <Check />
          {labels.onboarding.restore}
        </Button>
      </CardFooter>
    </>
  )
}

type ChooseStepProps = { onChoose: (mode: Mode) => void; onDone: () => void; onImport?: () => void }

function ChooseStep({ onChoose, onDone, onImport }: ChooseStepProps) {
  return (
    <CardContent className="flex flex-col gap-3">
      <Button className={START_BUTTON_CLASS} onClick={() => onChoose("create")}>
        <Plus />
        {labels.onboarding.start}
      </Button>
      {onImport && (
        <Button className={START_BUTTON_CLASS} onClick={onImport}>
          <Import />
          {withUnbrokenName(labels.importScreen.onboarding)}
        </Button>
      )}
      <div className="mt-1 flex flex-col gap-2 border-t border-border-inner pt-4">
        <Button variant="outline" onClick={() => onChoose("restore")}>
          <KeyRound />
          {labels.onboarding.alreadyHaveKey}
        </Button>
        {isMobileApp() && (
          <>
            <ScanLinkButton onDone={onDone} />
            <p className="text-sm text-muted-foreground">{labels.onboarding.scan.hint}</p>
          </>
        )}
      </div>
    </CardContent>
  )
}

type OnboardingStepsProps = { onDone: () => void; initialMode?: Mode; onImport?: () => void }

export function OnboardingSteps({ onDone, initialMode = "choose", onImport }: OnboardingStepsProps) {
  const [mode, setMode] = useState<Mode>(initialMode)
  const back = () => setMode("choose")
  if (mode === "create") return <CreateKeyStep onDone={onDone} onBack={back} />
  if (mode === "restore") return <RestoreKeyStep onDone={onDone} onBack={back} />
  return <ChooseStep onChoose={setMode} onDone={onDone} onImport={onImport} />
}

type OnboardingProps = { onDone: () => void; restoring?: boolean }

export function Onboarding({ onDone, restoring = false }: OnboardingProps) {
  const startImport = async () => {
    try {
      await openEmptyAccount(null)
      window.history.replaceState(window.history.state, "", `${import.meta.env.BASE_URL}import`)
      onDone()
    } catch (caught) {
      toast.error(messageOf(caught, labels.onboarding.saveFailed))
    }
  }

  return (
    <WelcomeLayout description={labels.onboarding.intro}>
      <OnboardingSteps
        onDone={onDone}
        initialMode={restoring ? "restore" : "choose"}
        onImport={canSignInWithMicrosoft() ? () => void startImport() : undefined}
      />
      <OpenedLinkPrompt onDone={onDone} />
    </WelcomeLayout>
  )
}
