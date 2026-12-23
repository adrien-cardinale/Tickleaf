import { isOverdue, localDueTime, type Project, type Section, type Task } from "@tickleaf/core"
import { recurrenceOutput } from "./schemas"

export function taskOutput(task: Task, now: Date) {
  return {
    id: task.id,
    title: task.title,
    description: task.description,
    due: task.due,
    due_time: localDueTime(task),
    priority: task.priority,
    project_id: task.projectId,
    section_id: task.sectionId,
    parent_id: task.parentId,
    recurrence: task.recurrence === null ? null : recurrenceOutput(task.recurrence),
    labels: task.labels,
    links: task.links.map(({ url, title }) => ({ url, title })),
    reminder_at: task.reminderAt,
    focus_date: task.focusDate,
    completed_at: task.completedAt,
    overdue: isOverdue(task, now),
    created_at: task.createdAt,
  }
}

function sectionOutput(section: Section) {
  return { id: section.id, name: section.name }
}

export function projectOutput(project: Project, sections: readonly Section[]) {
  return {
    id: project.id,
    name: project.name,
    color: project.color,
    parent_id: project.parentId,
    archived: project.archivedAt !== null,
    sections: sections.filter((section) => section.projectId === project.id).map(sectionOutput),
  }
}
