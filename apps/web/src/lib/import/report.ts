export type FieldOutcome = "moved" | "converted" | "lost"

/** Why a field was converted or could not be shown. The text for people is in labels.import.reasons. */
export type ReportReason =
  | "noteFormatting"
  | "noteImages"
  | "dueDateGuessed"
  | "dueDateUnreadable"
  | "unknownTimeZone"
  | "reminderOff"
  | "reminderUnreadable"
  | "repeatOtherMonth"
  | "repeatUnreadable"
  | "lowImportance"
  | "otherStatus"
  | "startDate"
  | "completionDateMissing"
  | "completionDateUnused"
  | "stepCompletionDateMissing"
  | "linkWithoutAddress"
  | "linkUnsafe"
  | "linkExternalId"
  | "technicalDate"
  | "unknownField"
  | "fileUnreadable"
  | "fileNotSaved"
  | "detailsUnreadable"
  | "listUnreadable"

export type SourceObject = "list" | "task" | "step" | "link" | "file"

export type MappedField = { field: string; outcome: FieldOutcome; reason?: ReportReason; value?: string }

export type FieldCount = { object: SourceObject; field: string; moved: number; converted: number; lost: number }

export type ReportItem = { list: string; title: string; taskId: string | null; value: string | null }

export type ReportIssue = {
  object: SourceObject
  field: string
  outcome: Exclude<FieldOutcome, "moved">
  reason: ReportReason
  count: number
  /** Every item concerned, except for the technical dates, which every task has. */
  items: ReportItem[]
}

export type KeptChange = ReportItem & {
  reason: "changedInTickleaf" | "deletedInTickleaf" | "listRemovedInTickleaf" | "accountLooksEmpty"
  fields: string[]
}

export type RowTally = {
  /** Read from Microsoft. */
  read: number
  created: number
  updated: number
  unchanged: number
  deleted: number
  /** Not brought back: deleted in Tickleaf, or in a list that was. */
  skipped: number
}

/** What Microsoft never gives to other apps, whatever the account. */
export const NOT_SHARED_BY_MICROSOFT = [
  "myDay",
  "manualOrder",
  "listGroups",
  "listAppearance",
  "listMembers",
  "assignments",
  "categoryColors",
] as const

export type ImportReport = {
  startedAt: string
  finishedAt: string
  /** False when something could not be read or saved: importing again completes it. */
  complete: boolean
  lists: RowTally
  tasks: RowTally
  steps: RowTally
  files: RowTally & { bytes: number }
  fields: FieldCount[]
  issues: ReportIssue[]
  kept: KeptChange[]
  notShared: readonly (typeof NOT_SHARED_BY_MICROSOFT)[number][]
}

const REASONS_WITHOUT_ITEMS: ReadonlySet<ReportReason> = new Set(["technicalDate"])

function emptyTally(): RowTally {
  return { read: 0, created: 0, updated: 0, unchanged: 0, deleted: 0, skipped: 0 }
}

export type ReportBuilder = {
  lists: RowTally
  tasks: RowTally
  steps: RowTally
  files: RowTally & { bytes: number }
  kept: KeptChange[]
  record(object: SourceObject, fields: readonly MappedField[], item: Omit<ReportItem, "value">): void
  build(startedAt: string, finishedAt: string): ImportReport
}

const INCOMPLETE_REASONS: ReadonlySet<ReportReason> = new Set([
  "fileUnreadable",
  "fileNotSaved",
  "detailsUnreadable",
  "listUnreadable",
])

export function createReportBuilder(): ReportBuilder {
  const counts = new Map<string, FieldCount>()
  const issues = new Map<string, ReportIssue>()
  const tallies = {
    lists: emptyTally(),
    tasks: emptyTally(),
    steps: emptyTally(),
    files: { ...emptyTally(), bytes: 0 },
  }
  const kept: KeptChange[] = []

  const countOf = (object: SourceObject, field: string): FieldCount => {
    const key = `${object}.${field}`
    const known = counts.get(key)
    if (known) return known
    const count = { object, field, moved: 0, converted: 0, lost: 0 }
    counts.set(key, count)
    return count
  }

  const issueOf = (object: SourceObject, field: string, outcome: ReportIssue["outcome"], reason: ReportReason) => {
    const key = `${object}.${field}.${reason}`
    const known = issues.get(key)
    if (known) return known
    const issue: ReportIssue = { object, field, outcome, reason, count: 0, items: [] }
    issues.set(key, issue)
    return issue
  }

  return {
    ...tallies,
    kept,
    record(object, fields, item) {
      for (const { field, outcome, reason, value } of fields) {
        countOf(object, field)[outcome] += 1
        if (outcome === "moved" || reason === undefined) continue
        const issue = issueOf(object, field, outcome, reason)
        issue.count += 1
        if (!REASONS_WITHOUT_ITEMS.has(reason)) issue.items.push({ ...item, value: value ?? null })
      }
    },
    build: (startedAt, finishedAt) => ({
      startedAt,
      finishedAt,
      complete: ![...issues.values()].some((issue) => INCOMPLETE_REASONS.has(issue.reason)),
      ...tallies,
      fields: [...counts.values()],
      issues: [...issues.values()],
      kept,
      notShared: NOT_SHARED_BY_MICROSOFT,
    }),
  }
}
