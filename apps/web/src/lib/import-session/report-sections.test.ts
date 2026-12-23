import { describe, expect, test } from "bun:test"
import type { ImportReport, ReportIssue } from "@/lib/import"
import { reportSections, totalOf } from "./report-sections"

function issue(changes: Partial<ReportIssue>): ReportIssue {
  return {
    object: "task",
    field: "recurrence",
    outcome: "converted",
    reason: "noteFormatting",
    count: 1,
    items: [],
    ...changes,
  }
}

const ITEM = { list: "Courses", title: "Lait", taskId: "t1", value: "" }

describe("résultat de l’import", () => {
  test("réunit les lignes d’une même raison et met la plus fréquente en tête", () => {
    const issues = [
      issue({ count: 1, items: [ITEM] }),
      issue({ reason: "linkUnsafe", outcome: "lost", count: 2 }),
      issue({ field: "due", count: 4, items: [ITEM] }),
    ]
    const { converted, lost } = reportSections({ issues, kept: [] })
    expect(converted).toHaveLength(1)
    expect(converted[0]).toMatchObject({ count: 5, items: [ITEM, ITEM] })
    expect(totalOf(lost)).toBe(2)
  })

  test("met à part ce qui n’intéresse personne", () => {
    const { converted, lost, technical } = reportSections({ issues: [issue({ reason: "technicalDate" })], kept: [] })
    expect([converted, lost]).toEqual([[], []])
    expect(totalOf(technical)).toBe(1)
  })

  test("compte les tâches gardées comme dans Tickleaf", () => {
    const kept: ImportReport["kept"] = [
      { ...ITEM, reason: "changedInTickleaf", fields: ["title"] },
      { ...ITEM, taskId: "t2", reason: "changedInTickleaf", fields: ["due"] },
    ]
    expect(reportSections({ issues: [], kept }).kept).toEqual([expect.objectContaining({ count: 2 })])
  })
})
