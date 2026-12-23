/** Raw Microsoft Graph v1.0 JSON for To Do. Every property may be missing or null in a real answer. */
export type GraphDateTime = { dateTime?: string | null; timeZone?: string | null }

export type GraphList = {
  id: string
  displayName?: string | null
  isOwner?: boolean | null
  isShared?: boolean | null
  wellknownListName?: string | null
}

export type GraphChecklistItem = {
  id: string
  displayName?: string | null
  isChecked?: boolean | null
  createdDateTime?: string | null
  checkedDateTime?: string | null
}

export type GraphLinkedResource = {
  id: string
  webUrl?: string | null
  applicationName?: string | null
  displayName?: string | null
  externalId?: string | null
}

export type GraphAttachment = {
  id: string
  name?: string | null
  contentType?: string | null
  size?: number | null
  lastModifiedDateTime?: string | null
  contentBytes?: string | null
}

export type GraphRecurrencePattern = {
  type?: string | null
  interval?: number | null
  daysOfWeek?: string[] | null
  firstDayOfWeek?: string | null
  dayOfMonth?: number | null
  month?: number | null
  index?: string | null
}

export type GraphRecurrenceRange = {
  type?: string | null
  startDate?: string | null
  endDate?: string | null
  recurrenceTimeZone?: string | null
  numberOfOccurrences?: number | null
}

export type GraphRecurrence = { pattern?: GraphRecurrencePattern | null; range?: GraphRecurrenceRange | null }

export type GraphTask = {
  id: string
  title?: string | null
  body?: { content?: string | null; contentType?: string | null } | null
  bodyLastModifiedDateTime?: string | null
  categories?: string[] | null
  completedDateTime?: GraphDateTime | null
  createdDateTime?: string | null
  dueDateTime?: GraphDateTime | null
  hasAttachments?: boolean | null
  importance?: string | null
  isReminderOn?: boolean | null
  lastModifiedDateTime?: string | null
  recurrence?: GraphRecurrence | null
  reminderDateTime?: GraphDateTime | null
  startDateTime?: GraphDateTime | null
  status?: string | null
}

/** A task with what hangs from it. Undefined means that Microsoft would not give it, which is not the same as none. */
export type TodoTask = GraphTask & {
  checklistItems?: GraphChecklistItem[]
  linkedResources?: GraphLinkedResource[]
  attachments?: GraphAttachment[]
}

export type TodoList = {
  list: GraphList
  tasks: TodoTask[]
  /** False when some pages could not be read: nothing may then be taken as deleted. Absent: complete. */
  complete?: boolean
}

export type TodoSnapshot = { readAt: string; lists: TodoList[] }
