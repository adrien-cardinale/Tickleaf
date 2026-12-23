import { countLabels, type Task, withLabel, withoutLabel } from "@tickleaf/core"
import type { Db } from "@tickleaf/db"
import { getTask, listAllTasks, updateTask } from "./tasks"

export async function listLabelNames(db: Db): Promise<string[]> {
  return countLabels(await listAllTasks(db)).map((label) => label.name)
}

/** Adds the label to the tasks, or removes it, and returns the previous state of the tasks. */
export async function setLabel(db: Db, ids: readonly string[], label: string, present: boolean): Promise<Task[]> {
  const previous: Task[] = []
  for (const id of ids) {
    const task = await getTask(db, id)
    if (task === null) continue
    const labels = present ? withLabel(task.labels, label) : withoutLabel(task.labels, label)
    if (labels.length !== task.labels.length) previous.push(await updateTask(db, id, { labels }))
  }
  return previous
}
