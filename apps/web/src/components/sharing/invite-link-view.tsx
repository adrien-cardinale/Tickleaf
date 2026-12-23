import { Copy, EyeOff, Mail, MessageCircle, QrCode as QrCodeIcon, Share2 } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { QrCode } from "@/components/qr-code"
import { Button } from "@/components/ui/button"
import { copyText } from "@/lib/clipboard"
import { formatDateTime } from "@/lib/format"
import { labels } from "@/lib/labels"
import { isMobileApp } from "@/lib/runtime"
import type { Invite } from "@/lib/sharing"
import { openExternalUrl } from "@/lib/updates/update-service"

const text = labels.share

type InviteLinkViewProps = { invite: Invite; groupName: string; myName: string }

function canUseShareSheet(): boolean {
  return typeof navigator.share === "function"
}

/** One link and every way to hand it over. WhatsApp and e-mail open their app: no web page sees the link. */
export function InviteLinkView({ invite, groupName, myName }: InviteLinkViewProps) {
  const [showsCode, setShowsCode] = useState(false)
  const message = text.message(myName, groupName)
  const messageWithLink = `${message}\n${invite.link}`

  const send = async () => {
    try {
      await navigator.share({ text: message, url: invite.link })
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) toast.error(text.failed)
    }
  }

  const copy = async (container: HTMLElement) => {
    if (await copyText(invite.link, container)) toast.success(text.copied)
    else toast.error(text.copyFailed)
  }

  const open = (url: string) => void openExternalUrl(url).catch(() => toast.error(text.failed))

  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <h3 className="font-semibold">{text.linkTitle}</h3>
        <p className="text-sm text-muted-foreground">{text.linkDescription}</p>
      </div>
      <p
        dir="ltr"
        className="rounded-2xl border border-border bg-app p-3 font-mono text-xs leading-relaxed break-all select-all"
      >
        {invite.link}
      </p>
      {canUseShareSheet() && (
        <Button
          className="h-auto min-h-12 w-full whitespace-normal text-base pointer-coarse:h-auto"
          onClick={() => void send()}
        >
          <Share2 />
          {text.send}
        </Button>
      )}
      <div className="flex flex-wrap gap-2 *:flex-1">
        <Button
          variant={canUseShareSheet() ? "outline" : "default"}
          onClick={(event) => void copy(event.currentTarget.parentElement ?? document.body)}
        >
          <Copy />
          {text.copy}
        </Button>
        {!canUseShareSheet() && (
          <>
            {isMobileApp() && (
              <Button
                variant="outline"
                onClick={() => open(`whatsapp://send?text=${encodeURIComponent(messageWithLink)}`)}
              >
                <MessageCircle />
                {text.whatsapp}
              </Button>
            )}
            <Button variant="outline" asChild>
              <a
                href={`mailto:?subject=${encodeURIComponent(groupName)}&body=${encodeURIComponent(messageWithLink)}`}
                onClick={(event) => {
                  if (!isMobileApp()) return
                  event.preventDefault()
                  open(event.currentTarget.href)
                }}
              >
                <Mail />
                {text.email}
              </a>
            </Button>
          </>
        )}
        <Button variant="outline" onClick={() => setShowsCode(!showsCode)} aria-expanded={showsCode}>
          {showsCode ? <EyeOff /> : <QrCodeIcon />}
          {showsCode ? text.hideQr : text.qr}
        </Button>
      </div>
      {showsCode && (
        <div className="flex flex-col items-center gap-2 text-center">
          <QrCode value={invite.link} />
          <p className="text-sm text-muted-foreground">{text.qrHint}</p>
        </div>
      )}
      <p className="text-sm text-muted-foreground">{text.expires(formatDateTime(invite.expiresAt))}</p>
    </div>
  )
}
