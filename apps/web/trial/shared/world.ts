import type { ImportState } from "@/lib/import-session/import-session"

export const PHONES = ["lea", "marc"] as const
export type PhoneName = (typeof PHONES)[number]

/** Address that the relay would have. The `.example` ending is reserved: it can never lead anywhere. */
export const RELAY_ORIGIN = "https://famille.tickleaf.example"

/** What a phone keeps between two loads of the app. It lives in the memory of the page and is gone with it. */
export type Drawer = {
  databases: Map<string, Map<string, Map<IDBValidKey, unknown>>>
  local: Map<string, string>
  session: Map<string, string>
  /** Address shown in the app, to come back to after a reload. */
  path: string
  isPrepared: boolean
}

export type RelayRequest = {
  path: string
  method: string
  headers: [string, string][]
  body: BodyInit | null
  signal: AbortSignal | null
}

export type RelayAnswer = { status: number; headers: [string, string][]; body: ArrayBuffer }

export type SeenList = { id: string; name: string; spaceId: string | null }
export type SeenTask = {
  id: string
  title: string
  isStep: boolean
  isDone: boolean
  listId: string | null
  spaceId: string | null
  changedAt: string
  /** What a person sees of the task: the same on two phones once they agree. */
  look: string
}

/** What the app of one phone holds, read from its own database. */
export type Snapshot = {
  isOpen: boolean
  path: string
  lists: SeenList[]
  tasks: SeenTask[]
  /** Copies of a shared list that the person still has beside it. */
  copies: string[]
  people: number
}

export type Message = { text: string; url: string }

/** What the page offers to the two phones, which are frames of it. */
export type World = {
  /** Both phones have to describe the same family: its dates are written around this moment. */
  startedAt: Date
  drawer(phone: PhoneName): Drawer
  relay(request: RelayRequest): Promise<RelayAnswer>
  send(from: PhoneName, message: Message): void
  /** Says why something that leaves the page cannot happen here. */
  tell(phone: PhoneName, text: string): void
  show(phone: PhoneName, snapshot: Snapshot): void
  showImport(phone: PhoneName, state: ImportState): void
  started(phone: PhoneName): void
}

declare global {
  interface Window {
    trial?: World
    /** Set in the frame of a phone: its address is only a route of the app, a plain reload would not find it. */
    restartPhone?: () => void
  }
}
