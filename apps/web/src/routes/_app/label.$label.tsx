import { createFileRoute } from "@tanstack/react-router"
import { hasLabel, sortTasks } from "@tickleaf/core"
import { useMemo } from "react"
import { QuickAdd } from "@/components/tasks/quick-add"
import { TaskSection } from "@/components/tasks/task-section"
import { ViewPage } from "@/components/view-page"
import { useViewData } from "@/hooks/use-view-data"
import { labels } from "@/lib/labels"

export const Route = createFileRoute("/_app/label/$label")({
  component: LabelPage,
})

const text = labels.labels

function LabelPage() {
  const { label } = Route.useParams()
  const { now, openTasks, projectNameOf } = useViewData()
  const tasks = sortTasks(openTasks.filter((task) => hasLabel(task, label)))
  const context = useMemo(() => ({ due: null, project: null, labels: [label] }), [label])
  return (
    <ViewPage title={<bdi>{label}</bdi>} documentTitle={label} description={text.count(tasks.length)}>
      <QuickAdd context={context} placeholder={text.addTask(label)} />
      <TaskSection
        title={text.section}
        count={tasks.length}
        tasks={tasks}
        now={now}
        empty={text.empty}
        projectNameOf={projectNameOf}
      />
    </ViewPage>
  )
}
