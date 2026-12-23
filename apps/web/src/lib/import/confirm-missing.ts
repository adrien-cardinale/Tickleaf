import { type GraphClient, GraphRefusal } from "./graph-client"
import type { GraphList, TodoList, TodoTask } from "./graph-types"
import { accountKeyOf, type ImportIndex, type RowRef, unseenTasks } from "./import-index"
import { type AccountReader, listPath, taskPath } from "./read-account"
import { sourceKey } from "./source-ids"

/** Rows whose source Microsoft says is gone. */
export type Disappeared = { lists: RowRef[]; tasks: RowRef[] }

type Confirmation = { client: GraphClient; reader: AccountReader; index: ImportIndex; lists: TodoList[] }

function isGraphList(value: unknown): value is GraphList {
  return typeof value === "object" && value !== null && "id" in value && typeof value.id === "string"
}

/** Lists of this account that this reading lacks: read by themselves when they still exist. */
async function confirmLists({ client, reader, index, lists }: Confirmation): Promise<RowRef[]> {
  const accountKey = accountKeyOf(lists.map(({ list }) => list))
  if (accountKey === null) return []
  const seen = new Set(lists.map(({ list }) => list.id))
  const unseen = [...index.lists].filter(
    ([graphId, ref]) => !seen.has(graphId) && ref.deletedAt === null && ref.source.extra?.account === accountKey,
  )
  const answers = await client.getMany(unseen.map(([graphId]) => listPath(graphId)))
  const gone: RowRef[] = []
  for (const [position, [graphId, ref]] of unseen.entries()) {
    const answer = answers[position]
    if (answer instanceof GraphRefusal) {
      if (answer.isGone) gone.push(ref)
    } else if (isGraphList(answer) && answer.id === graphId) lists.push(await reader.readTasks(answer))
  }
  return gone
}

async function confirmTasks({ client, index, lists }: Confirmation, goneLists: readonly RowRef[]): Promise<RowRef[]> {
  const byKey = new Map(lists.map((entry) => [sourceKey(entry.list.id), entry]))
  const goneKeys = new Set(goneLists.map((ref) => sourceKey(ref.source.id)))
  const seen = new Set(lists.flatMap(({ tasks }) => tasks.map((task) => task.id)))
  const gone: RowRef[] = []
  const doubtful: { ref: RowRef; graphId: string; entry: TodoList }[] = []
  for (const { graphId, ref, listKey } of unseenTasks(index, seen)) {
    const entry = byKey.get(listKey)
    if (goneKeys.has(listKey)) gone.push(ref)
    else if (entry?.complete !== false && entry) doubtful.push({ ref, graphId, entry })
  }
  const answers = await client.getMany(doubtful.map(({ graphId, entry }) => taskPath(entry.list.id, graphId)))
  for (const [position, { ref, graphId, entry }] of doubtful.entries()) {
    const answer = answers[position]
    if (answer instanceof GraphRefusal) {
      if (answer.isGone) gone.push(ref)
    } else if (isGraphList(answer) && answer.id === graphId) entry.tasks.push(answer as TodoTask)
  }
  return gone
}

/**
 * A task or list that is missing from an answer may have been left out by mistake. Before anything is deleted in
 * Tickleaf, Microsoft must say that it does not exist. What still exists is added to the lists.
 */
export async function confirmMissing(confirmation: Confirmation): Promise<Disappeared> {
  const lists = await confirmLists(confirmation)
  return { lists, tasks: await confirmTasks(confirmation, lists) }
}
