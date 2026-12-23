import {
  hasLabel,
  type IsoDate,
  isFocused,
  isSameRule,
  PRIORITIES,
  type RecurrenceRule,
  type Task,
} from "@tickleaf/core"
import {
  CalendarDays,
  Check,
  Crosshair,
  Flag,
  FolderInput,
  PanelRight,
  Plus,
  Repeat,
  RotateCcw,
  SquareCheck,
  SquareDashed,
  Tag,
  Trash2,
} from "lucide-react"
import { type ReactNode, useState } from "react"
import { ProjectDot } from "@/components/project-dot"
import {
  ContextMenu,
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@/components/ui/context-menu"
import { useWorkspace } from "@/components/workspace-context"
import { useKnownLabels } from "@/hooks/use-known-labels"
import { useMenuTargets } from "@/hooks/use-selected-tasks"
import { useTaskActions } from "@/hooks/use-task-actions"
import { dueOptions } from "@/lib/due-options"
import { labels } from "@/lib/labels"
import { useProjects } from "@/lib/queries"
import { recurrenceOptions } from "@/lib/recurrence-options"
import type { TaskPatch } from "@/lib/services/tasks"
import { LabelDialog } from "./label-dialog"
import { RecurrenceDialog } from "./recurrence-dialog"

type TaskContextMenuProps = {
  task: Task
  today: IsoDate
  children: ReactNode
}

function useMenuActions(task: Task, today: IsoDate) {
  const { selectedTaskId, closeTask } = useWorkspace()
  const actions = useTaskActions()
  const { toggle, update, remove, updateMany, completeMany, removeMany, focus, focusMany, unfocusMany } = actions
  const targets = useMenuTargets(task)
  const grouped = targets.length > 1
  const ids = targets.map((target) => target.id)
  const focused = targets.every((target) => isFocused(target, today))

  const toggleGroupFocus = () => void (focused ? unfocusMany(ids) : focusMany(ids, today))

  return {
    targets,
    focused,
    complete: () => void (grouped ? completeMany(targets) : toggle(task)),
    toggleFocus: () => (grouped ? toggleGroupFocus() : void focus(task, today)),
    patch: (patch: TaskPatch) => void (grouped ? updateMany(ids, patch) : update(task.id, patch)),
    repeat: (rule: RecurrenceRule | null) => void actions.repeat(ids, rule),
    label: (name: string, present: boolean) => void actions.label(ids, name, present),
    remove: () => {
      if (grouped) {
        void removeMany(ids)
        return
      }
      if (selectedTaskId === task.id) closeTask()
      void remove(task.id)
    },
  }
}

type RepeatMenuProps = {
  task: Task
  targets: readonly Task[]
  onRepeat: (rule: RecurrenceRule | null) => void
  onCustomize: () => void
}

function RepeatMenu({ task, targets, onRepeat, onCustomize }: RepeatMenuProps) {
  const repeatsLike = (rule: RecurrenceRule) =>
    targets.every((target) => target.recurrence !== null && isSameRule(target.recurrence, rule))
  return (
    <ContextMenuSub>
      <ContextMenuSubTrigger>
        <Repeat /> {labels.task.menu.repeat}
      </ContextMenuSubTrigger>
      <ContextMenuSubContent>
        <ContextMenuCheckboxItem
          checked={targets.every((target) => target.recurrence === null)}
          onSelect={() => onRepeat(null)}
        >
          {labels.recurrence.none}
        </ContextMenuCheckboxItem>
        {recurrenceOptions(task).map((option) => (
          <ContextMenuCheckboxItem
            key={option.key}
            checked={repeatsLike(option.rule)}
            onSelect={() => onRepeat(option.rule)}
          >
            {option.label}
          </ContextMenuCheckboxItem>
        ))}
        <ContextMenuSeparator />
        <ContextMenuItem inset onSelect={onCustomize}>
          {labels.recurrence.custom}
        </ContextMenuItem>
      </ContextMenuSubContent>
    </ContextMenuSub>
  )
}

type LabelsMenuProps = {
  targets: readonly Task[]
  onLabel: (name: string, present: boolean) => void
  onCreate: () => void
}

function LabelsMenu({ targets, onLabel, onCreate }: LabelsMenuProps) {
  const known = useKnownLabels()
  return (
    <ContextMenuSub>
      <ContextMenuSubTrigger>
        <Tag /> {labels.task.menu.labels}
      </ContextMenuSubTrigger>
      <ContextMenuSubContent className="w-64">
        {known.map(({ name }) => {
          const checked = targets.every((target) => hasLabel(target, name))
          return (
            <ContextMenuCheckboxItem key={name} checked={checked} onSelect={() => onLabel(name, !checked)}>
              <bdi className="truncate">{name}</bdi>
            </ContextMenuCheckboxItem>
          )
        })}
        {known.length > 0 && <ContextMenuSeparator />}
        <ContextMenuItem onSelect={onCreate}>
          <Plus /> {labels.task.menu.newLabel}
        </ContextMenuItem>
      </ContextMenuSubContent>
    </ContextMenuSub>
  )
}

type MenuDialog = "repeat" | "label" | null

export function TaskContextMenu({ task, today, children }: TaskContextMenuProps) {
  const { openTask, selectedIds, toggleSelected } = useWorkspace()
  const { targets, focused, complete, toggleFocus, patch, repeat, label, remove } = useMenuActions(task, today)
  const [dialog, setDialog] = useState<MenuDialog>(null)
  const { data: projects = [] } = useProjects()
  const text = labels.task.menu
  const done = targets.every((target) => target.completedAt !== null)
  const selected = selectedIds.has(task.id)
  const allMatch = (matches: (target: Task) => boolean) => targets.every(matches)

  const menu = (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem onSelect={() => toggleSelected(task.id)}>
          {selected ? <SquareDashed /> : <SquareCheck />} {selected ? text.deselect : text.select}
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => openTask(task.id)}>
          <PanelRight className="rtl:-scale-x-100" /> {text.open}
        </ContextMenuItem>
        <ContextMenuItem onSelect={complete}>
          {done ? <RotateCcw /> : <Check />} {done ? text.reopen : text.complete}
        </ContextMenuItem>
        {!done && (
          <ContextMenuItem onSelect={toggleFocus}>
            <Crosshair /> {focused ? text.unfocus : text.focus}
          </ContextMenuItem>
        )}
        <ContextMenuSeparator />
        <ContextMenuSub>
          <ContextMenuSubTrigger>
            <CalendarDays /> {text.due}
          </ContextMenuSubTrigger>
          <ContextMenuSubContent>
            {dueOptions(today).map((option) => (
              <ContextMenuCheckboxItem
                key={option.label}
                checked={allMatch((target) => target.due === option.due)}
                onSelect={() => patch({ due: option.due })}
              >
                {option.label}
              </ContextMenuCheckboxItem>
            ))}
          </ContextMenuSubContent>
        </ContextMenuSub>
        <RepeatMenu task={task} targets={targets} onRepeat={repeat} onCustomize={() => setDialog("repeat")} />
        <ContextMenuSub>
          <ContextMenuSubTrigger>
            <Flag /> {text.priority}
          </ContextMenuSubTrigger>
          <ContextMenuSubContent>
            {PRIORITIES.map((priority) => (
              <ContextMenuCheckboxItem
                key={priority}
                checked={allMatch((target) => target.priority === priority)}
                onSelect={() => patch({ priority })}
              >
                {labels.priority[priority]}
              </ContextMenuCheckboxItem>
            ))}
          </ContextMenuSubContent>
        </ContextMenuSub>
        <LabelsMenu targets={targets} onLabel={label} onCreate={() => setDialog("label")} />
        <ContextMenuSub>
          <ContextMenuSubTrigger>
            <FolderInput /> {text.project}
          </ContextMenuSubTrigger>
          <ContextMenuSubContent>
            <ContextMenuCheckboxItem
              checked={allMatch((target) => target.projectId === null)}
              onSelect={() => patch({ projectId: null })}
            >
              {labels.detail.inbox}
            </ContextMenuCheckboxItem>
            {projects.map((project) => (
              <ContextMenuCheckboxItem
                key={project.id}
                checked={allMatch((target) => target.projectId === project.id)}
                onSelect={() => patch({ projectId: project.id })}
              >
                <ProjectDot color={project.color} />
                <bdi>{project.name}</bdi>
              </ContextMenuCheckboxItem>
            ))}
          </ContextMenuSubContent>
        </ContextMenuSub>
        <ContextMenuSeparator />
        <ContextMenuItem variant="destructive" onSelect={remove}>
          <Trash2 /> {text.delete}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
  const closeDialog = () => setDialog(null)

  return (
    <>
      {menu}
      {dialog === "repeat" && (
        <RecurrenceDialog open onOpenChange={closeDialog} task={task} today={today} onSave={repeat} />
      )}
      {dialog === "label" && <LabelDialog open onOpenChange={closeDialog} onAdd={(name) => label(name, true)} />}
    </>
  )
}
