import { useNavigate } from "@tanstack/react-router"
import { type FormEvent, useState } from "react"
import { FieldError, messageOf, TextField } from "@/components/form-fields"
import { WelcomeLayout } from "@/components/startup/welcome-layout"
import { Button } from "@/components/ui/button"
import { CardContent } from "@/components/ui/card"
import { openJoinLink } from "@/lib/deep-links"
import { labels } from "@/lib/labels"
import { isStaticBuild, isTauri } from "@/lib/runtime"
import { parseInviteLink } from "@/lib/sharing"

const text = labels.join

// People paste the whole message they received: only the address counts.
const ADDRESS = /\S+:\/\/\S+/

/** The page of one server only talks to that server: its security policy forbids the others. */
function isOutOfReach(serverUrl: string): boolean {
  return !isTauri() && !isStaticBuild() && serverUrl !== window.location.origin
}

export function PasteLink() {
  const navigate = useNavigate()
  const [value, setValue] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [elsewhere, setElsewhere] = useState<string | null>(null)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const link = ADDRESS.exec(value)?.[0] ?? value
    try {
      const { serverUrl } = await parseInviteLink(link)
      if (isOutOfReach(serverUrl)) setElsewhere(link)
      else openJoinLink(link)
    } catch (caught) {
      setError(messageOf(caught, labels.sharing.errors.invalidInvite))
    }
  }

  return (
    <WelcomeLayout title={text.pasteTitle} description={text.pasteDescription}>
      <CardContent>
        <form onSubmit={(event) => void submit(event)} className="space-y-4">
          <TextField
            label={text.pasteLabel}
            value={value}
            onChange={(next) => {
              setValue(next)
              setError(null)
              setElsewhere(null)
            }}
            autoCapitalize="none"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            inputMode="url"
          />
          <FieldError>{error}</FieldError>
          {elsewhere === null ? (
            <Button type="submit" className="w-full" disabled={value.trim() === ""}>
              {text.pasteSubmit}
            </Button>
          ) : (
            <>
              <p role="status" className="text-sm">
                {text.otherServer}
              </p>
              <Button className="w-full" asChild>
                <a href={elsewhere}>{text.openThere}</a>
              </Button>
            </>
          )}
          <Button variant="ghost" className="w-full" onClick={() => void navigate({ to: "/today" })}>
            {text.notNow}
          </Button>
        </form>
      </CardContent>
    </WelcomeLayout>
  )
}
