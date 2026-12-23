import type { ProjectColor } from "@tickleaf/core"
import { cn } from "@/lib/utils"

export const PROJECT_COLOR_CLASSES: Record<ProjectColor, string> = {
  gray: "bg-project-gray",
  red: "bg-project-red",
  orange: "bg-project-orange",
  yellow: "bg-project-yellow",
  green: "bg-project-green",
  teal: "bg-project-teal",
  blue: "bg-project-blue",
  indigo: "bg-project-indigo",
  purple: "bg-project-purple",
  pink: "bg-project-pink",
}

type ProjectDotProps = {
  color: ProjectColor
  className?: string
}

export function ProjectDot({ color, className }: ProjectDotProps) {
  return (
    <span className={cn("size-2 shrink-0 rounded-full", PROJECT_COLOR_CLASSES[color], className)} aria-hidden="true" />
  )
}
