import { useId, useState } from "react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { labels } from "@/lib/labels"
import type { DoubtfulTasks } from "@/lib/sharing"

const text = labels.merge

type SameTasksDialogProps = {
  questions: readonly DoubtfulTasks[]
  onClose: () => void
  onAnswer: (same: readonly DoubtfulTasks[]) => void
}

function keyOf({ mineId, sharedId }: DoubtfulTasks): string {
  return `${mineId}/${sharedId}`
}

function Question({ pair, onChange }: { pair: DoubtfulTasks; onChange: (same: boolean) => void }) {
  const id = useId()
  return (
    <li className="flex items-start gap-3 rounded-2xl border border-border p-3">
      <Checkbox id={id} className="mt-1" onCheckedChange={(checked) => onChange(checked === true)} />
      <label htmlFor={id} className="grid min-w-0 flex-1 cursor-pointer gap-2 text-sm">
        <span>
          <span className="block text-xs text-muted-foreground">{text.mine}</span>
          <span className="font-medium [overflow-wrap:anywhere]">
            <bdi>{pair.mineTitle || labels.task.untitled}</bdi>
          </span>
        </span>
        <span>
          <span className="block text-xs text-muted-foreground">{text.shared}</span>
          <span className="font-medium [overflow-wrap:anywhere]">
            <bdi>{pair.sharedTitle || labels.task.untitled}</bdi>
          </span>
        </span>
      </label>
    </li>
  )
}

function Questions({ questions, onAnswer }: Pick<SameTasksDialogProps, "questions" | "onAnswer">) {
  const [same, setSame] = useState<ReadonlySet<string>>(new Set())
  const change = (key: string, isSame: boolean) => {
    const next = new Set(same)
    if (isSame) next.add(key)
    else next.delete(key)
    setSame(next)
  }
  return (
    <>
      <ul className="flex flex-col gap-2">
        {questions.map((pair) => (
          <Question key={keyOf(pair)} pair={pair} onChange={(isSame) => change(keyOf(pair), isSame)} />
        ))}
      </ul>
      <DialogFooter>
        <Button onClick={() => onAnswer(questions.filter((pair) => same.has(keyOf(pair))))}>{text.confirm}</Button>
      </DialogFooter>
    </>
  )
}

export function SameTasksDialog({ questions, onClose, onAnswer }: SameTasksDialogProps) {
  return (
    <Dialog open={questions.length > 0} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{text.questionTitle}</DialogTitle>
          <DialogDescription>{text.questionDescription}</DialogDescription>
        </DialogHeader>
        <Questions questions={questions} onAnswer={onAnswer} />
      </DialogContent>
    </Dialog>
  )
}
