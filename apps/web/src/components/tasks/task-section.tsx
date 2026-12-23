import type { Task } from "@tickleaf/core"
import type { ReactNode } from "react"
import { useWorkspace } from "@/components/workspace-context"
import { formatNumber } from "@/lib/format"
import { labels } from "@/lib/labels"
import { cn } from "@/lib/utils"
import { SortableTaskList } from "./sortable-task-list"
import { BoardColumnList } from "./task-board"
import { TaskRow } from "./task-row"

type TaskSectionProps = {
  title: ReactNode
  detail?: string
  count?: number
  tone?: SectionTone
  className?: string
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

type SectionTone = "default" | "overdue"

const COUNT_TONE_CLASSES: Record<SectionTone, string> = {
  default: "bg-brand text-on-brand",
  overdue: "bg-overdue/10 text-overdue",
}

function CountChip({ count, tone }: { count: number | undefined; tone: SectionTone }) {
  if (!count) return null
  return (
    <span className={cn("rounded-full px-[9px] py-px text-xs font-bold tabular-nums", COUNT_TONE_CLASSES[tone])}>
      {formatNumber(count)}
    </span>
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
  tone = "default",
  className,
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
    <section className={cn("flex flex-col overflow-hidden rounded-2xl border border-border bg-section", className)}>
      <div className="flex items-center gap-2 px-4 py-2.5 md:py-3">
        <h2
          className={cn(
            "flex min-w-0 flex-1 items-center gap-2 text-[15px] font-bold [overflow-wrap:anywhere]",
            detail && "flex-wrap gap-y-0",
            tone === "overdue" && "text-overdue",
          )}
        >
          <bdi>{title}</bdi>
          {detail && <span className="font-normal text-muted-foreground">{detail}</span>}
          <CountChip count={count} tone={tone} />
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
