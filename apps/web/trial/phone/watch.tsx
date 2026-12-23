import type { Db } from "@tickleaf/db"
import { StrictMode, useEffect } from "react"
import { createRoot } from "react-dom/client"
import { useImportSession } from "@/lib/import-session/import-session"
import { getLocalDatabase, isLocalDatabaseOpen } from "@/lib/local-db/current-database"
import { listMembers } from "@/lib/services/members"
import { listProjects } from "@/lib/services/projects"
import { listAllTasks } from "@/lib/services/tasks"
import { findOwnCopies } from "@/lib/sharing"
import type { PhoneName, Snapshot, World } from "../shared/world"

const LOOK_EVERY_MS = 100

async function read(db: Db): Promise<Omit<Snapshot, "isOpen" | "path">> {
  const [lists, tasks, members, copies] = [
    await listProjects(db),
    await listAllTasks(db),
    await listMembers(db),
    await findOwnCopies(db),
  ]
  return {
    lists: lists.map(({ id, name, spaceId }) => ({ id, name, spaceId })),
    tasks: tasks.map((task) => ({
      id: task.id,
      title: task.title,
      isStep: task.parentId !== null,
      isDone: task.completedAt !== null,
      listId: task.projectId,
      spaceId: task.spaceId,
      changedAt: task.updatedAt,
      look: JSON.stringify([
        task.title,
        task.completedAt !== null,
        task.priority,
        task.due,
        task.description,
        task.labels,
        task.projectId,
        task.assigneeId,
      ]),
    })),
    copies: copies.map(({ sharedName }) => sharedName),
    people: members.length,
  }
}

const EMPTY = { lists: [], tasks: [], copies: [], people: 0 }

/** Reads the database of the app, never writes in it. */
function watchDatabase(phone: PhoneName, world: World): void {
  let last = ""
  const look = async () => {
    const isOpen = isLocalDatabaseOpen()
    const content = isOpen ? await getLocalDatabase().run(read) : EMPTY
    const snapshot: Snapshot = { ...content, isOpen, path: window.location.pathname }
    const text = JSON.stringify(snapshot)
    if (text !== last) world.show(phone, snapshot)
    last = text
  }
  const again = () => setTimeout(() => void look().catch(console.error).finally(again), LOOK_EVERY_MS)
  again()
}

function ImportWatch({ phone, world }: { phone: PhoneName; world: World }) {
  const state = useImportSession()
  useEffect(() => world.showImport(phone, state), [phone, world, state])
  return null
}

/** Tells the page what happens in the app, for its guide and its tables. */
export function watchPhone(phone: PhoneName, world: World): void {
  watchDatabase(phone, world)
  createRoot(document.createElement("div")).render(
    <StrictMode>
      <ImportWatch phone={phone} world={world} />
    </StrictMode>,
  )
}
