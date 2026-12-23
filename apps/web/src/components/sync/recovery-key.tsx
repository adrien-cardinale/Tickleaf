import { Copy } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { copyText } from "@/lib/clipboard"
import { labels } from "@/lib/labels"

async function copyPhrase(phrase: string, container: HTMLElement): Promise<void> {
  if (await copyText(phrase, container)) toast.success(labels.onboarding.copied)
  else toast.error(labels.onboarding.copyFailed)
}

export function RecoveryKey({ phrase }: { phrase: string }) {
  return (
    <div className="space-y-2">
      <p
        dir="ltr"
        className="rounded-2xl border border-border bg-app p-3 font-mono text-sm leading-relaxed tracking-wide break-words select-all"
      >
        {phrase}
      </p>
      <Button
        variant="outline"
        className="w-full"
        onClick={(event) => void copyPhrase(phrase, event.currentTarget.parentElement ?? document.body)}
        disabled={phrase === ""}
      >
        <Copy />
        {labels.onboarding.copy}
      </Button>
    </div>
  )
}
