import { cleanLabel } from "@tickleaf/core"
import { type FormEvent, useState } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { labels } from "@/lib/labels"

const text = labels.labels

type LabelDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  onAdd: (name: string) => void
}

function LabelForm({ onAdd }: Pick<LabelDialogProps, "onAdd">) {
  const [name, setName] = useState("")
  const ready = cleanLabel(name) !== ""

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (ready) onAdd(name)
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Input
        value={name}
        onChange={(event) => setName(event.target.value)}
        aria-label={text.name}
        placeholder={text.name}
        autoComplete="off"
      />
      <DialogFooter>
        <Button type="submit" disabled={!ready}>
          {text.add}
        </Button>
      </DialogFooter>
    </form>
  )
}

export function LabelDialog({ open, onOpenChange, onAdd }: LabelDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent aria-describedby={undefined} className="sm:max-w-sm">
        <DialogHeader className="text-start">
          <DialogTitle>{text.add}</DialogTitle>
        </DialogHeader>
        <LabelForm
          onAdd={(name) => {
            onOpenChange(false)
            onAdd(name)
          }}
        />
      </DialogContent>
    </Dialog>
  )
}
