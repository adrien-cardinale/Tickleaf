import { useNavigate } from "@tanstack/react-router"
import { type FormEvent, useState } from "react"
import { TextField } from "@/components/form-fields"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { useWorkspace } from "@/components/workspace-context"
import { labels } from "@/lib/labels"
import { useDbAction, useTasks } from "@/lib/queries"
import { createProject } from "@/lib/services/projects"
import { updateTasks } from "@/lib/services/tasks"

const text = labels.share

/** The inbox belongs to one person: what is in it can become a list, and the list be shared. */
export function ShareInbox() {
  const { openSharing } = useWorkspace()
  const navigate = useNavigate()
  const execute = useDbAction()
  const { data: tasks = [] } = useTasks()
  const [name, setName] = useState<string>(text.inboxNameDefault)
  const [takesTasks, setTakesTasks] = useState(true)
  const inbox = tasks.filter((task) => task.projectId === null && task.parentId === null && task.completedAt === null)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (name.trim() === "") return
    const ids = takesTasks ? inbox.map(({ id }) => id) : []
    const list = await execute(async (db) => {
      const project = await createProject(db, name.trim(), null)
      if (ids.length > 0) await updateTasks(db, ids, { projectId: project.id })
      return project
    })
    if (!list) return
    openSharing({ kind: "list", id: list.id })
    await navigate({ to: "/project/$projectId", params: { projectId: list.id } })
  }

  return (
    <>
      <DialogHeader className="pe-8 text-start sm:text-start">
        <DialogTitle className="leading-snug">{text.inboxTitle}</DialogTitle>
        <DialogDescription>{text.inboxDescription}</DialogDescription>
      </DialogHeader>
      <form onSubmit={(event) => void submit(event)} className="space-y-5">
        <TextField label={text.inboxName} value={name} onChange={setName} autoComplete="off" />
        {inbox.length > 0 && (
          <div className="flex items-center gap-3">
            <Checkbox
              id="inbox-tasks"
              checked={takesTasks}
              onCheckedChange={(checked) => setTakesTasks(checked === true)}
            />
            <Label htmlFor="inbox-tasks" className="leading-snug">
              {text.inboxTasks(inbox.length)}
            </Label>
          </div>
        )}
        <Button
          type="submit"
          className="h-auto min-h-12 w-full whitespace-normal text-base pointer-coarse:h-auto"
          disabled={name.trim() === ""}
        >
          {text.inboxSubmit}
        </Button>
      </form>
    </>
  )
}
