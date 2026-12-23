import { ExternalLink } from "lucide-react"
import { toast } from "sonner"
import { FieldError } from "@/components/form-fields"
import { Button } from "@/components/ui/button"
import { copyText } from "@/lib/clipboard"
import { formatNumber } from "@/lib/format"
import type { DeviceCode } from "@/lib/import/microsoft-auth"
import { cancelImport } from "@/lib/import-session/import-session"
import { labels } from "@/lib/labels"
import { openExternalUrl } from "@/lib/updates/update-service"

const text = labels.importScreen

export function ImportIntro({ error, onStart }: { error: string | null; onStart: () => void }) {
  return (
    <div className="space-y-5">
      <ol className="flex flex-col gap-3">
        {text.steps.map((step, index) => (
          <li key={step} className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className="grid size-7 shrink-0 place-items-center rounded-full bg-brand text-sm font-bold text-on-brand"
            >
              {formatNumber(index + 1)}
            </span>
            <span className="font-medium">{step}</span>
          </li>
        ))}
      </ol>
      <FieldError>{error}</FieldError>
      <Button className="h-auto min-h-12 w-full whitespace-normal text-base pointer-coarse:h-auto" onClick={onStart}>
        {text.start}
      </Button>
      <p className="text-sm text-muted-foreground">{text.privacy}</p>
    </div>
  )
}

function CodeToType({ code }: { code: DeviceCode }) {
  const copyAndOpen = async (container: HTMLElement) => {
    if (await copyText(code.userCode, container)) toast.success(text.codeCopied)
    await openExternalUrl(code.verificationUrl).catch(() => toast.error(labels.import.signInErrors.failed))
  }
  return (
    <div className="space-y-4">
      <p>{text.codeHint}</p>
      <p className="rounded-2xl border border-border bg-app p-4 text-center">
        <span className="block text-sm text-muted-foreground">{text.code}</span>
        <span className="font-mono text-3xl font-bold tracking-widest select-all" dir="ltr">
          {code.userCode}
        </span>
      </p>
      <Button
        className="h-auto min-h-12 w-full whitespace-normal text-base pointer-coarse:h-auto"
        onClick={(event) => void copyAndOpen(event.currentTarget.parentElement ?? document.body)}
      >
        <ExternalLink />
        {text.openPage}
      </Button>
    </div>
  )
}

export function ImportSigningIn({ code }: { code: DeviceCode | null }) {
  return (
    <div className="space-y-5">
      {code ? (
        <CodeToType code={code} />
      ) : (
        <div role="status" className="space-y-1">
          <p className="font-medium">{text.signingIn}</p>
          <p className="text-sm text-muted-foreground">{text.signingInHint}</p>
        </div>
      )}
      <Button variant="outline" onClick={cancelImport}>
        {text.stop}
      </Button>
    </div>
  )
}
