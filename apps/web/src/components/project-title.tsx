import { NameEditor } from "@/components/name-editor"
import { labels } from "@/lib/labels"

type ProjectTitleProps = {
  name: string
  editing: boolean
  onEditingChange: (editing: boolean) => void
  onRename: (name: string) => void
}

export function ProjectTitle({ name, editing, onEditingChange, onRename }: ProjectTitleProps) {
  if (editing) {
    return (
      <NameEditor
        id="project-name"
        label={labels.views.project.renameLabel}
        name={name}
        onDone={() => onEditingChange(false)}
        onRename={onRename}
        className="h-auto py-1 text-[40px] leading-none font-bold tracking-[-0.04em] pointer-coarse:h-auto md:text-5xl md:leading-none"
      />
    )
  }
  return (
    <button
      type="button"
      onClick={() => onEditingChange(true)}
      title={labels.views.project.rename}
      className="max-w-full cursor-text truncate rounded-sm text-start outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <bdi>{name}</bdi>
    </button>
  )
}
