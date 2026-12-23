import type { ImportReport, ReportIssue, ReportItem, ReportReason } from "@/lib/import"
import { keptText, reasonText } from "@/lib/import"

export type ReportLine = { text: string; count: number; items: ReportItem[] }

export type ReportSections = {
  converted: ReportLine[]
  lost: ReportLine[]
  kept: ReportLine[]
  technical: ReportLine[]
}

/** Nobody misses these in a list of tasks: they are told apart, not hidden. */
const TECHNICAL: ReadonlySet<ReportReason> = new Set([
  "technicalDate",
  "linkExternalId",
  "unknownField",
  "completionDateUnused",
])

function linesOf(issues: readonly ReportIssue[]): ReportLine[] {
  const lines = new Map<ReportReason, ReportLine>()
  for (const { reason, count, items } of issues) {
    const line = lines.get(reason) ?? { text: reasonText(reason), count: 0, items: [] }
    lines.set(reason, { ...line, count: line.count + count, items: [...line.items, ...items] })
  }
  return [...lines.values()].sort((a, b) => b.count - a.count)
}

function keptLines(kept: ImportReport["kept"]): ReportLine[] {
  const lines = new Map<string, ReportLine>()
  for (const { reason, fields: _, ...item } of kept) {
    const line = lines.get(reason) ?? { text: keptText(reason), count: 0, items: [] }
    lines.set(reason, { ...line, count: line.count + 1, items: [...line.items, item] })
  }
  return [...lines.values()]
}

export function reportSections({ issues, kept }: Pick<ImportReport, "issues" | "kept">): ReportSections {
  const plain = issues.filter(({ reason }) => !TECHNICAL.has(reason))
  return {
    converted: linesOf(plain.filter(({ outcome }) => outcome === "converted")),
    lost: linesOf(plain.filter(({ outcome }) => outcome === "lost")),
    kept: keptLines(kept),
    technical: linesOf(issues.filter(({ reason }) => TECHNICAL.has(reason))),
  }
}

export function totalOf(lines: readonly ReportLine[]): number {
  return lines.reduce((total, { count }) => total + count, 0)
}
