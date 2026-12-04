import type { Task } from "@tickleaf/core"
import type { ReactNode } from "react"
import { useWorkspace } from "@/components/workspace-context"
import { labels } from "@/lib/labels"
import { SortableTaskList } from "./sortable-task-list"
import { BoardColumnList } from "./task-board"
import { TaskRow } from "./task-row"

type TaskSectionProps = {
  title: ReactNode
  detail?: string
  count?: number
  badge?: ReactNode
  action?: ReactNode
  tasks: readonly Task[]
  now: Date
  empty?: string | null
  projectNameOf: (task: Task) => string | null
  footer?: ReactNode
  onReorder?: (orderedIds: string[]) => Promise<void> | void
  columnId?: string
  placeDetailOf?: (task: Task) => string | undefined
}

type TaskListProps = Pick<
  TaskSectionProps,
  "tasks" | "now" | "empty" | "projectNameOf" | "onReorder" | "columnId" | "placeDetailOf"
>

function EmptySection({ text }: { text: string | null | undefined }) {
  if (text === null) return <div className="h-2" />
  return (
    <p className="border-t border-border-inner py-8 text-center text-muted-foreground">
      {text ?? labels.views.emptySection}
    </p>
  )
}

function CountChip({ count }: { count: number | undefined }) {
  if (!count) return null
  return (
    <span className="rounded-full bg-brand px-[9px] py-px text-xs font-bold text-on-brand tabular-nums">{count}</span>
  )
}

function TaskList({ tasks, now, empty, projectNameOf, onReorder, columnId, placeDetailOf }: TaskListProps) {
  const { search } = useWorkspace()
  const sortable = search === ""
  if (columnId && sortable) {
    return (
      <BoardColumnList
        columnId={columnId}
        tasks={tasks}
        now={now}
        projectNameOf={projectNameOf}
        empty={<EmptySection text={empty} />}
      />
    )
  }
  if (tasks.length === 0) return <EmptySection text={empty} />
  if (onReorder && sortable) {
    return <SortableTaskList tasks={tasks} now={now} projectNameOf={projectNameOf} onReorder={onReorder} />
  }
  return tasks.map((task) => (
    <TaskRow
      key={task.id}
      task={task}
      now={now}
      projectName={projectNameOf(task)}
      placeDetail={placeDetailOf?.(task)}
    />
  ))
}

export function TaskSection({
  title,
  detail,
  count,
  badge,
  action,
  tasks,
  now,
  empty,
  projectNameOf,
  footer,
  onReorder,
  columnId,
  placeDetailOf,
}: TaskSectionProps) {
  return (
    <section className="flex flex-col overflow-hidden rounded-2xl border border-border bg-section">
      <div className="flex items-center gap-2 px-4 py-3">
        <h2 className="flex min-w-0 flex-1 items-center gap-2 text-[15px] font-bold [overflow-wrap:anywhere]">
          {title}
          {detail && <span className="font-normal text-muted-foreground">{detail}</span>}
          <CountChip count={count} />
          {badge}
        </h2>
        {action && <div className="-my-1 shrink-0">{action}</div>}
      </div>
      <TaskList
        tasks={tasks}
        now={now}
        empty={empty}
        projectNameOf={projectNameOf}
        onReorder={onReorder}
        columnId={columnId}
        placeDetailOf={placeDetailOf}
      />
      {footer}
    </section>
  )
}
