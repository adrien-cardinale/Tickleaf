import type { ReactNode } from "react"
import { usePageTitle } from "@/hooks/use-page-title"
import { cn } from "@/lib/utils"

const WIDTH_CLASSES = {
  default: "max-w-[760px]",
  wide: "max-w-[1148px]",
} as const

type ViewPageProps = {
  title: ReactNode
  documentTitle: string
  description?: ReactNode
  titleAction?: ReactNode
  actions?: ReactNode
  width?: keyof typeof WIDTH_CLASSES
  children: ReactNode
}

type ViewHeaderProps = Pick<ViewPageProps, "title" | "description" | "titleAction" | "actions">

function ViewHeader({ title, description, titleAction, actions }: ViewHeaderProps) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4 md:gap-5">
      <div className="flex min-w-0 flex-col gap-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <h1 className="min-w-0 text-[40px] leading-none font-bold tracking-[-0.04em] text-balance md:text-5xl md:leading-none">
            {title}
          </h1>
          {titleAction}
        </div>
        {description && <div className="text-foreground-secondary">{description}</div>}
      </div>
      {actions}
    </header>
  )
}

export function ViewPage({
  title,
  documentTitle,
  description,
  titleAction,
  actions,
  width = "default",
  children,
}: ViewPageProps) {
  usePageTitle(documentTitle)
  return (
    <div className={cn("mx-auto flex w-full flex-col gap-4 md:gap-7 md:px-6 md:pt-9 md:pb-10", WIDTH_CLASSES[width])}>
      <ViewHeader title={title} description={description} titleAction={titleAction} actions={actions} />
      {children}
    </div>
  )
}
