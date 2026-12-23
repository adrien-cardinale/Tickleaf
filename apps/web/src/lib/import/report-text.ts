import { labels } from "@/lib/labels"
import type { ImportReport, KeptChange, ReportReason } from "./report"

export function reasonText(reason: ReportReason): string {
  return labels.import.reasons[reason]
}

export function keptText(reason: KeptChange["reason"]): string {
  return labels.import.kept[reason]
}

export function notSharedText(subject: ImportReport["notShared"][number]): string {
  return labels.import.notShared[subject]
}
