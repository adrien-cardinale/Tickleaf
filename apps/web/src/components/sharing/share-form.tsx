import { useQueryClient } from "@tanstack/react-query"
import { descendantIdsOf, type Project, type Space } from "@tickleaf/core"
import { type FormEvent, type ReactNode, useId, useState } from "react"
import { FieldError, messageOf, TextField } from "@/components/form-fields"
import { ProjectDot } from "@/components/project-dot"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { type GroupChoice, shareLists } from "@/lib/groups/group-actions"
import { useMyName } from "@/lib/groups/group-queries"
import { labels } from "@/lib/labels"
import { useProjects, useSpaces } from "@/lib/queries"
import { parseServerUrl, resolveServerUrl } from "@/lib/sync/server-url"
import { cn } from "@/lib/utils"
import { GroupPeople } from "./group-people"

const text = labels.share
const NEW_GROUP = "new"
const MAX_NAME_LENGTH = 40

type ShareFormProps = {
  lists: readonly Project[]
  /** With checkboxes, to leave some of the lists out. */
  choosing?: boolean
  onShared: (shared: { space: Space; listIds: string[] }) => void
}

function ListChoices({
  lists,
  excluded,
  onToggle,
}: {
  lists: readonly Project[]
  excluded: ReadonlySet<string>
  onToggle: (id: string) => void
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-medium">{text.chooseLists}</legend>
      {lists.map((list) => (
        <label
          key={list.id}
          htmlFor={`share-${list.id}`}
          className="flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl border border-border px-4 font-medium"
        >
          <Checkbox
            id={`share-${list.id}`}
            checked={!excluded.has(list.id)}
            onCheckedChange={() => onToggle(list.id)}
          />
          <ProjectDot color={list.color} />
          <span className="min-w-0 flex-1 truncate">
            <bdi>{list.name}</bdi>
          </span>
        </label>
      ))}
    </fieldset>
  )
}

function GroupOption({
  name,
  value,
  checked,
  onChoose,
  children,
}: {
  name: string
  value: string
  checked: boolean
  onChoose: (value: string) => void
  children: ReactNode
}) {
  return (
    <label
      className={cn(
        "flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl border px-4 py-2 font-medium has-focus-visible:ring-2 has-focus-visible:ring-ring",
        checked ? "border-foreground" : "border-border",
      )}
    >
      <input
        type="radio"
        name={name}
        value={value}
        checked={checked}
        onChange={() => onChoose(value)}
        className="size-4 shrink-0 accent-foreground outline-none"
      />
      {children}
    </label>
  )
}

function useServerAddress() {
  const { data: spaces = [] } = useSpaces()
  const known = resolveServerUrl() ?? spaces.at(-1)?.serverUrl ?? null
  const [typed, setTyped] = useState("")
  return { isKnown: known !== null, typed, setTyped, read: () => known ?? parseServerUrl(typed) }
}

/** Chooses the group and shares. One group and one link are enough for all the lists. */
export function ShareForm({ lists, choosing = false, onShared }: ShareFormProps) {
  const queryClient = useQueryClient()
  const { data: projects = [] } = useProjects()
  const { data: spaces = [] } = useSpaces()
  const knownName = useMyName()
  const server = useServerAddress()
  const radioName = useId()
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set())
  // By my member id: that of the space changes with its key, maybe while this form is open.
  const [chosen, setChosen] = useState<string | null>(null)
  const [groupName, setGroupName] = useState<string>(text.groupNameDefault)
  const [typedName, setTypedName] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const group = chosen ?? spaces.at(-1)?.memberId ?? NEW_GROUP
  const isNew = group === NEW_GROUP
  const memberName = typedName ?? knownName
  const selected = lists.filter(({ id }) => !excluded.has(id))
  const subprojects = selected.reduce((total, { id }) => total + descendantIdsOf(projects, id).length, 0)
  const isReady = selected.length > 0 && (!isNew || (groupName.trim() !== "" && memberName.trim() !== ""))

  const toggle = (id: string) => {
    const next = new Set(excluded)
    if (!next.delete(id)) next.add(id)
    setExcluded(next)
  }

  const choice = (): GroupChoice => {
    if (!isNew) {
      const space = spaces.find(({ memberId }) => memberId === group)
      if (!space) throw new Error(labels.sharing.errors.spaceNotFound)
      return { id: space.id }
    }
    const serverUrl = server.read()
    if (serverUrl === null) throw new Error(labels.onboarding.invalidServer)
    return { name: groupName.trim(), memberName: memberName.trim(), serverUrl }
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!isReady) return
    setBusy(true)
    setError(null)
    try {
      const ids = selected.map(({ id }) => id)
      onShared(await shareLists(queryClient, ids, choice()))
    } catch (caught) {
      setError(messageOf(caught, labels.boot.unexpected))
      setBusy(false)
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="space-y-5">
      {choosing && <ListChoices lists={lists} excluded={excluded} onToggle={toggle} />}
      {spaces.length > 0 && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-medium">{text.chooseGroup}</legend>
          {spaces.map((space) => (
            <GroupOption
              key={space.id}
              name={radioName}
              value={space.memberId}
              checked={group === space.memberId}
              onChoose={setChosen}
            >
              <span className="min-w-0 flex-1 truncate">
                <bdi>{space.name}</bdi>
              </span>
              <GroupPeople spaceId={space.id} />
            </GroupOption>
          ))}
          <GroupOption name={radioName} value={NEW_GROUP} checked={isNew} onChoose={setChosen}>
            {text.newGroup}
          </GroupOption>
        </fieldset>
      )}
      {isNew && (
        <>
          <TextField
            label={text.yourName}
            hint={text.yourNameHint}
            value={memberName}
            onChange={setTypedName}
            maxLength={MAX_NAME_LENGTH}
            autoComplete="given-name"
            autoCapitalize="words"
          />
          <TextField
            label={text.groupName}
            value={groupName}
            onChange={setGroupName}
            maxLength={MAX_NAME_LENGTH}
            autoComplete="off"
          />
          {!server.isKnown && (
            <TextField
              label={labels.onboarding.serverLabel}
              hint={text.serverHint}
              type="url"
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder={labels.onboarding.serverPlaceholder}
              value={server.typed}
              onChange={server.setTyped}
            />
          )}
        </>
      )}
      <p className="text-sm text-muted-foreground">
        {text.consequence} {subprojects > 0 && text.withSubprojects(subprojects)}
      </p>
      <FieldError>{error}</FieldError>
      <Button
        type="submit"
        className="h-auto min-h-12 w-full whitespace-normal text-base pointer-coarse:h-auto"
        disabled={!isReady || busy}
      >
        {isNew ? text.submit : text.submitExisting}
      </Button>
    </form>
  )
}
