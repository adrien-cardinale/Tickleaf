import {
  DEFAULT_PROJECT_COLOR,
  isFocused,
  isOverdue,
  type ProjectColor,
  subtaskProgress,
  type Task,
  todayIso,
} from "@tickleaf/core"
import { ListChecks, MapPin, Paperclip, Repeat, Star } from "lucide-react"
import type { KeyboardEvent, MouseEvent, ReactNode } from "react"
import { ProjectDot } from "@/components/project-dot"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { useWorkspace } from "@/components/workspace-context"
import { useTaskActions } from "@/hooks/use-task-actions"
import { useAttachments } from "@/lib/files/use-attachments"
import {
  dueWithTimeLabel,
  foreignDueTimeZone,
  formatNumber,
  formatTime,
  joinWords,
  recurrenceLabel,
} from "@/lib/format"
import { labels } from "@/lib/labels"
import { useMembers, useProjects, useSubtasks } from "@/lib/queries"
import { deviceTimeZone } from "@/lib/services/clock"
import { shortcutKey } from "@/lib/shortcut-key"
import { hasAnyModifier, isModifierKey, TASK_ROW_ATTRIBUTE, TOGGLE_TASK_KEYS } from "@/lib/shortcuts"
import { cn } from "@/lib/utils"
import { MemberAvatar } from "./member-avatar"
import { PriorityCheck } from "./priority-check"
import { TaskContextMenu } from "./task-context-menu"

type TaskRowProps = {
  task: Task
  now: Date
  projectName: string | null
  handle?: ReactNode
  placeDetail?: string
}

function useProjectColor(projectId: string | null): ProjectColor {
  const { data: projects } = useProjects()
  return projects?.find((project) => project.id === projectId)?.color ?? DEFAULT_PROJECT_COLOR
}

function placeText(task: Task, detail: string | undefined): string {
  return [task.place?.label, detail].filter(Boolean).join(" · ")
}

function SavedTimeZone({ task }: { task: Task }) {
  const zone = foreignDueTimeZone(task, deviceTimeZone())
  if (zone === null || task.dueTime === null) return null
  return <span className="opacity-70">{labels.due.savedTime(formatTime(task.dueTime), zone)}</span>
}

function LabelPills({ names }: { names: readonly string[] }) {
  if (names.length === 0) return null
  return (
    <span className="flex min-w-0 flex-wrap gap-1" role="img" aria-label={labels.labels.onTask(joinWords(names))}>
      {names.map((name) => (
        <span key={name} className="max-w-40 truncate rounded-full border border-border px-1.5 leading-[18px]">
          <bdi>{name}</bdi>
        </span>
      ))}
    </span>
  )
}

function FileCount({ count }: { count: number }) {
  if (count === 0) return null
  return (
    <span className="inline-flex items-center gap-1" role="img" aria-label={labels.files.count(count)}>
      <Paperclip className="size-3" aria-hidden="true" />
      {formatNumber(count)}
    </span>
  )
}

function Assignee({ task }: { task: Task }) {
  const { data: members = [] } = useMembers(task.spaceId)
  const member = members.find((candidate) => candidate.id === task.assigneeId)
  if (!member) return null
  return <MemberAvatar member={member} className="mt-px size-[22px] md:-mt-px" />
}

function isSelectionClick(event: MouseEvent): boolean {
  return event.shiftKey || isModifierKey(event)
}

type SelectCheckProps = {
  task: Task
  selected: boolean
  selecting: boolean
  onToggle: () => void
}

function SelectCheck({ task, selected, selecting, onToggle }: SelectCheckProps) {
  return (
    <Checkbox
      checked={selected}
      onCheckedChange={onToggle}
      tabIndex={selecting ? 0 : -1}
      aria-label={labels.selection.select(task.title)}
      className={cn(
        "mt-0.5 transition-opacity pointer-coarse:size-[18px]",
        !selecting &&
          "pointer-coarse:hidden pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:focus-visible:opacity-100",
      )}
    />
  )
}

type FocusStarProps = { focused: boolean; onToggle: () => void }

function FocusStar({ focused, onToggle }: FocusStarProps) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={focused}
      aria-label={focused ? labels.task.menu.unfocus : labels.task.menu.focus}
      title={focused ? labels.task.menu.unfocus : labels.task.menu.focus}
      className={cn(
        "relative mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-sm outline-none transition-opacity focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:size-[22px] pointer-coarse:after:absolute pointer-coarse:after:-inset-[11px]",
        focused
          ? "text-focus"
          : "text-muted-foreground hover:text-foreground pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:focus-visible:opacity-100",
      )}
    >
      <Star className={cn("size-4", focused && "fill-current")} aria-hidden="true" />
    </button>
  )
}

function dueClass(task: Task, now: Date): string {
  if (isOverdue(task, now)) return "text-overdue"
  if (task.completedAt === null && task.due === todayIso(now)) return "font-medium text-foreground"
  return ""
}

export function TaskRow({ task, now, projectName, handle, placeDetail }: TaskRowProps) {
  const today = todayIso(now)
  const { selectedTaskId, openTask, selectedIds, toggleSelected } = useWorkspace()
  const { toggle, focus } = useTaskActions()
  const { data: subtasks = [] } = useSubtasks(task.id)
  const { data: attachments = [] } = useAttachments(task.id)
  const progress = subtaskProgress(subtasks)
  const projectColor = useProjectColor(task.projectId)
  const done = task.completedAt !== null
  const focused = isFocused(task, today)
  const hasMeta =
    task.due !== null ||
    task.place !== null ||
    projectName !== null ||
    task.description !== "" ||
    progress.total > 0 ||
    task.labels.length > 0 ||
    attachments.length > 0
  const rowAttributes = { [TASK_ROW_ATTRIBUTE]: task.id }
  const selected = selectedIds.has(task.id)
  const selecting = selectedIds.size > 0

  const openOrSelect = (event: MouseEvent<HTMLButtonElement>) => {
    if (!isSelectionClick(event)) {
      openTask(task.id)
      return
    }
    event.preventDefault()
    toggleSelected(task.id)
  }

  const keepTextUnselected = (event: MouseEvent<HTMLButtonElement>) => {
    if (event.shiftKey) event.preventDefault()
  }

  const toggleOnKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (hasAnyModifier(event) || !TOGGLE_TASK_KEYS.includes(shortcutKey(event))) return
    event.preventDefault()
    void toggle(task)
  }

  return (
    <TaskContextMenu task={task} today={today}>
      <div
        className={cn(
          "group relative flex min-h-12 items-center gap-3 border-t border-border-inner bg-background py-1.5 pe-4 transition-colors hover:bg-app md:min-h-0 md:items-start md:px-4 md:py-3",
          selectedTaskId === task.id && "bg-app inset-ring inset-ring-border-tree",
          selected && "bg-primary/10 hover:bg-primary/10",
        )}
      >
        <PriorityCheck
          priority={task.priority}
          done={done}
          label={done ? labels.task.reopen(task.title) : labels.task.complete(task.title)}
          onToggle={() => void toggle(task)}
        />
        <button
          type="button"
          onClick={openOrSelect}
          onMouseDown={keepTextUnselected}
          onKeyDown={toggleOnKey}
          {...rowAttributes}
          className="min-w-0 flex-1 cursor-pointer text-start outline-none focus-visible:after:pointer-events-none focus-visible:after:absolute focus-visible:after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
        >
          <span
            className={cn(
              "block leading-snug font-medium text-foreground [overflow-wrap:anywhere]",
              done && "text-muted-foreground line-through",
            )}
          >
            <bdi>{task.title || labels.task.untitled}</bdi>
          </span>
          {hasMeta && (
            <span className="mt-0.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
              {task.due !== null && (
                <span className={cn("inline-flex items-center gap-1", dueClass(task, now))}>
                  {dueWithTimeLabel({ ...task, due: task.due }, today)}
                  <SavedTimeZone task={task} />
                  {task.recurrence !== null && (
                    <Repeat className="size-3" role="img" aria-label={recurrenceLabel(task.recurrence, task.due)} />
                  )}
                </span>
              )}
              {task.place !== null && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="size-3" role="img" aria-label={labels.detail.fieldPlace} />
                  <bdi>{placeText(task, placeDetail)}</bdi>
                </span>
              )}
              {progress.total > 0 && (
                <span
                  className="inline-flex items-center gap-1"
                  role="img"
                  aria-label={labels.task.subtaskProgress(progress.done, progress.total)}
                >
                  <ListChecks className="size-3" aria-hidden="true" />
                  {formatNumber(progress.done)}/{formatNumber(progress.total)}
                </span>
              )}
              <FileCount count={attachments.length} />
              {projectName !== null && (
                <span className="inline-flex items-center gap-1.5">
                  <ProjectDot color={projectColor} className="size-1.5" />
                  <bdi>{projectName}</bdi>
                </span>
              )}
              <LabelPills names={task.labels} />
              {task.description !== "" && (
                <bdi className="basis-full truncate [text-align:-webkit-match-parent] [text-align:match-parent]">
                  {task.description}
                </bdi>
              )}
            </span>
          )}
        </button>
        <Assignee task={task} />
        <div className="flex shrink-0 items-start gap-1.5">
          <SelectCheck task={task} selected={selected} selecting={selecting} onToggle={() => toggleSelected(task.id)} />
          {handle}
        </div>
        {!done && <FocusStar focused={focused} onToggle={() => void focus(task, today)} />}
        {done && (
          <Button variant="ghost" size="sm" className="self-center" onClick={() => void toggle(task)}>
            {labels.views.completed.restore}
          </Button>
        )}
      </div>
    </TaskContextMenu>
  )
}
