import { createFileRoute } from "@tanstack/react-router"
import { sortManually } from "@tickleaf/core"
import { UserPlus } from "lucide-react"
import { QuickAdd } from "@/components/tasks/quick-add"
import { TaskSection } from "@/components/tasks/task-section"
import { Button } from "@/components/ui/button"
import { ViewPage } from "@/components/view-page"
import { useWorkspace } from "@/components/workspace-context"
import { useTaskActions } from "@/hooks/use-task-actions"
import { useViewData } from "@/hooks/use-view-data"
import { labels } from "@/lib/labels"

export const Route = createFileRoute("/_app/inbox")({
  component: InboxPage,
})

const INBOX_CONTEXT = { due: null, project: null }

function InboxPage() {
  const { now, openTasks, projectNameOf } = useViewData()
  const { reorder } = useTaskActions()
  const { openSharing } = useWorkspace()
  const inbox = sortManually(openTasks.filter((task) => task.projectId === null))
  const text = labels.views.inbox
  return (
    <ViewPage
      title={text.title}
      documentTitle={text.title}
      description={text.description}
      titleAction={
        <Button
          variant="ghost"
          size="icon"
          className="text-foreground-secondary"
          aria-label={labels.share.share}
          title={labels.share.share}
          onClick={() => openSharing({ kind: "inbox" })}
        >
          <UserPlus />
        </Button>
      }
    >
      <QuickAdd context={INBOX_CONTEXT} placeholder={labels.quickAdd.placeholder} />
      <TaskSection
        title={text.section}
        count={inbox.length}
        tasks={inbox}
        now={now}
        empty={text.empty}
        projectNameOf={projectNameOf}
        onReorder={reorder}
      />
    </ViewPage>
  )
}
