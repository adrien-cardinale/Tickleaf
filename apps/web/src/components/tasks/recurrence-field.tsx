import type { Task } from "@tickleaf/core"
import { useState } from "react"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useTaskActions } from "@/hooks/use-task-actions"
import { useToday } from "@/hooks/use-today"
import { labels } from "@/lib/labels"
import { currentOptionKey, recurrenceOptions } from "@/lib/recurrence-options"
import { RecurrenceDialog } from "./recurrence-dialog"

const NONE = "none"
const CUSTOM = "custom"

export function RecurrenceField({ task }: { task: Task }) {
  const { repeat } = useTaskActions()
  const today = useToday()
  const [customizing, setCustomizing] = useState(false)
  const options = recurrenceOptions(task)

  const choose = (key: string) => {
    if (key === CUSTOM) {
      setCustomizing(true)
      return
    }
    void repeat([task.id], options.find((option) => option.key === key)?.rule ?? null)
  }

  return (
    <div className="flex flex-col gap-1.5">
      <Label id="task-recurrence-label" htmlFor="task-recurrence" className="text-xs text-muted-foreground">
        {labels.detail.fieldRecurrence}
      </Label>
      <Select value={currentOptionKey(task) ?? NONE} onValueChange={choose}>
        <SelectTrigger
          id="task-recurrence"
          labelId="task-recurrence-label"
          className="h-auto! min-h-9 w-full whitespace-normal pointer-coarse:min-h-11 *:data-[slot=select-value]:text-clip *:data-[slot=select-value]:text-start"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>{labels.recurrence.none}</SelectItem>
          {options.map((option) => (
            <SelectItem key={option.key} value={option.key}>
              {option.label}
            </SelectItem>
          ))}
          <SelectSeparator />
          <SelectItem value={CUSTOM}>{labels.recurrence.custom}</SelectItem>
        </SelectContent>
      </Select>
      <RecurrenceDialog
        open={customizing}
        onOpenChange={setCustomizing}
        task={task}
        today={today}
        onSave={(rule) => void repeat([task.id], rule)}
      />
    </div>
  )
}
