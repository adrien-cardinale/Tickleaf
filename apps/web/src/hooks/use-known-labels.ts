import { countLabels, type LabelCount } from "@tickleaf/core"
import { useMemo } from "react"
import { useTasks } from "@/lib/queries"

export function useKnownLabels(): readonly LabelCount[] {
  const { data: tasks } = useTasks()
  return useMemo(() => countLabels(tasks ?? []), [tasks])
}
