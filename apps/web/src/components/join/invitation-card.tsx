import { useQuery } from "@tanstack/react-query"
import { type FormEvent, type ReactNode, useState } from "react"
import { FieldError, messageOf, TextField } from "@/components/form-fields"
import { WelcomeLayout } from "@/components/startup/welcome-layout"
import { Button } from "@/components/ui/button"
import { CardContent } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { labels } from "@/lib/labels"
import { isTauri, runtimeFetch } from "@/lib/runtime"
import { formatAppInviteLink, parseInviteLink, readInvitation } from "@/lib/sharing"

const text = labels.join

export const MAX_NAME_LENGTH = 40

// Reading an invitation takes its secret alone: it works before any account exists.
const NO_KEY = new Uint8Array(32)

export function useInvitation(link: string) {
  return useQuery({
    queryKey: ["invitation", link],
    queryFn: () => readInvitation({ fetch: runtimeFetch, masterKey: NO_KEY }, link),
    gcTime: 0,
  })
}

function ListNames({ names }: { names: readonly string[] }) {
  if (names.length === 0) return null
  return (
    <ul className="flex flex-wrap gap-2">
      {names.map((name) => (
        <li key={name} className="max-w-full truncate rounded-full bg-app px-3 py-1.5 text-sm font-medium">
          <bdi>{name}</bdi>
        </li>
      ))}
    </ul>
  )
}

function OpenInApp({ link }: { link: string }) {
  const { data: appLink } = useQuery({
    queryKey: ["app-link", link],
    queryFn: async () => formatAppInviteLink(await parseInviteLink(link)),
    gcTime: 0,
  })
  if (isTauri() || !appLink) return null
  return (
    <Button variant="ghost" className="w-full" asChild>
      <a href={appLink}>{text.openApp}</a>
    </Button>
  )
}

type JoinFormProps = {
  initialName?: string
  /** Says which account the lists are added to. */
  note?: string
  busy: boolean
  error: string | null
  onJoin: (memberName: string) => void
}

function JoinForm({ initialName = "", note = text.promise, busy, error, onJoin }: JoinFormProps) {
  const [name, setName] = useState(initialName)

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (name.trim() !== "") onJoin(name.trim())
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <TextField
        label={text.name}
        hint={text.nameHint}
        value={name}
        onChange={setName}
        maxLength={MAX_NAME_LENGTH}
        autoComplete="given-name"
        autoCapitalize="words"
        enterKeyHint="go"
        autoFocus
      />
      <FieldError>{error}</FieldError>
      <Button
        type="submit"
        className="h-auto min-h-12 w-full whitespace-normal text-base pointer-coarse:h-auto"
        disabled={busy || name.trim() === ""}
      >
        {busy ? text.joining : text.submit}
      </Button>
      <p className="text-sm text-muted-foreground">{note}</p>
    </form>
  )
}

/** Who invites to what, and a name to give. Nothing is joined before the button is pressed. */
export function InvitationCard({ link, actions, ...form }: JoinFormProps & { link: string; actions: ReactNode }) {
  const { data: invitation, error, isPending, refetch, isFetching } = useInvitation(link)

  if (isPending) {
    return (
      <WelcomeLayout title={text.title} description={text.reading}>
        <CardContent className="space-y-4" aria-busy="true">
          <Skeleton className="h-9 w-2/3" />
          <Skeleton className="h-12 w-full" />
        </CardContent>
      </WelcomeLayout>
    )
  }

  if (!invitation) {
    return (
      <WelcomeLayout title={text.unusable} description={messageOf(error, labels.boot.unexpected)}>
        <CardContent className="flex flex-col gap-2">
          <Button onClick={() => void refetch()} disabled={isFetching}>
            {text.retry}
          </Button>
          {actions}
        </CardContent>
      </WelcomeLayout>
    )
  }

  return (
    <WelcomeLayout title={text.invites(invitation.inviterName)} description={text.into(invitation.spaceName)}>
      <CardContent className="space-y-5">
        <ListNames names={invitation.listNames} />
        <JoinForm {...form} />
        <div className="flex flex-col gap-1 border-t border-border-inner pt-3">
          {actions}
          <OpenInApp link={link} />
        </div>
      </CardContent>
    </WelcomeLayout>
  )
}
