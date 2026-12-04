import { createFileRoute } from "@tanstack/react-router"
import { buildMatrixView, MATRIX_QUADRANTS, type MatrixQuadrant } from "@tickleaf/core"
import { QuickAdd } from "@/components/tasks/quick-add"
import { TaskSection } from "@/components/tasks/task-section"
import { ViewPage } from "@/components/view-page"
import { useViewData } from "@/hooks/use-view-data"
import { labels } from "@/lib/labels"

export const Route = createFileRoute("/_app/matrix")({
  component: MatrixPage,
})

const MATRIX_CONTEXT = { due: null, project: null }

function isDoFirst(quadrant: MatrixQuadrant): boolean {
  return quadrant === "doFirst"
}

function MatrixPage() {
  const { today, now, openTasks, projectNameOf } = useViewData()
  const view = buildMatrixView(openTasks, today)
  const text = labels.views.matrix

  return (
    <ViewPage title={text.title} documentTitle={text.title} description={text.description} width="wide">
      <QuickAdd context={MATRIX_CONTEXT} placeholder={labels.quickAdd.placeholder} />
      <div className="grid gap-5 md:grid-cols-2">
        {MATRIX_QUADRANTS.map((quadrant) => (
          <TaskSection
            key={quadrant}
            title={text.quadrants[quadrant].title}
            detail={text.quadrants[quadrant].action}
            count={view[quadrant].length}
            tone={isDoFirst(quadrant) ? "overdue" : "default"}
            className={isDoFirst(quadrant) ? "border-overdue/40" : undefined}
            tasks={view[quadrant]}
            now={now}
            empty={text.quadrants[quadrant].empty}
            projectNameOf={projectNameOf}
          />
        ))}
      </div>
    </ViewPage>
  )
}
