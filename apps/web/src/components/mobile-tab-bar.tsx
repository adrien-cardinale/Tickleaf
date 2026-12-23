import { Link, useMatchRoute, useParams } from "@tanstack/react-router"
import { countTasks } from "@tickleaf/core"
import { Ellipsis, Folder, type LucideIcon } from "lucide-react"
import { type NavigationItem, navigationItems, type SettingsItem, settingsItem } from "@/components/navigation"
import { Sheet, SheetClose, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { useSidebar } from "@/components/ui/sidebar"
import { useToday } from "@/hooks/use-today"
import { formatNumber } from "@/lib/format"
import { labels } from "@/lib/labels"
import { useTasks } from "@/lib/queries"

const TAB_PATHS: readonly string[] = ["/today", "/focus"]

const tabItems = navigationItems.filter((item) => TAB_PATHS.includes(item.to))
const moreItems: readonly (NavigationItem | SettingsItem)[] = [
  ...navigationItems.filter((item) => !TAB_PATHS.includes(item.to)),
  settingsItem,
]

const TAB_CLASS =
  "flex min-h-12 flex-col items-center justify-center gap-[3px] rounded-xl text-xs font-medium text-foreground-secondary outline-none focus-visible:ring-2 focus-visible:ring-ring data-[active=true]:font-bold data-[active=true]:text-foreground"

function TabIcon({ icon: Icon, active }: { icon: LucideIcon; active: boolean }) {
  return <Icon className="size-5" strokeWidth={active ? 1.8 : 1.4} aria-hidden="true" />
}

function useIsActive(): (to: string) => boolean {
  const matchRoute = useMatchRoute()
  return (to) => Boolean(matchRoute({ to }))
}

function ViewTab({ item }: { item: NavigationItem }) {
  const isActive = useIsActive()
  const active = isActive(item.to)
  return (
    <Link to={item.to} data-active={active} aria-current={active ? "page" : undefined} className={TAB_CLASS}>
      <TabIcon icon={item.icon} active={active} />
      {item.title}
    </Link>
  )
}

function ProjectsTab() {
  const { setOpenMobile } = useSidebar()
  const { projectId } = useParams({ strict: false })
  const active = projectId !== undefined
  return (
    <button type="button" onClick={() => setOpenMobile(true)} data-active={active} className={TAB_CLASS}>
      <TabIcon icon={Folder} active={active} />
      {labels.nav.projects}
    </button>
  )
}

function useMoreCounts(): (item: NavigationItem | SettingsItem) => number {
  const today = useToday()
  const { data: tasks = [] } = useTasks()
  const counts = countTasks(tasks, today)
  return (item) => ("count" in item ? item.count(counts) : 0)
}

function MoreLink({ item, count }: { item: NavigationItem | SettingsItem; count: number }) {
  const isActive = useIsActive()
  const active = isActive(item.to)
  return (
    <SheetClose asChild>
      <Link
        to={item.to}
        replace
        aria-current={active ? "page" : undefined}
        className="flex min-h-12 items-center gap-3 rounded-xl px-3 font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:bg-app aria-[current=page]:font-bold"
      >
        <item.icon className="size-5 text-foreground-secondary" strokeWidth={1.4} aria-hidden="true" />
        <span className="flex-1">{item.title}</span>
        {count > 0 && <span className="text-xs text-muted-foreground tabular-nums">{formatNumber(count)}</span>}
      </Link>
    </SheetClose>
  )
}

function MoreTab() {
  const isActive = useIsActive()
  const countOf = useMoreCounts()
  const active = moreItems.some((item) => isActive(item.to))
  return (
    <Sheet>
      <SheetTrigger data-active={active} className={TAB_CLASS}>
        <TabIcon icon={Ellipsis} active={active} />
        {labels.nav.more}
      </SheetTrigger>
      <SheetContent side="bottom" aria-describedby={undefined} className="gap-0 px-2 pt-12 text-[15px]">
        <SheetTitle className="sr-only">{labels.nav.more}</SheetTitle>
        <nav aria-label={labels.nav.more} className="pb-2">
          {moreItems.map((item) => (
            <MoreLink key={item.to} item={item} count={countOf(item)} />
          ))}
        </nav>
      </SheetContent>
    </Sheet>
  )
}

export function MobileTabBar() {
  return (
    <nav
      aria-label={labels.nav.views}
      className="fixed inset-x-0 bottom-0 z-30 grid h-(--tab-bar-height) grid-cols-4 content-start border-t border-border bg-background px-2 pt-1.5 pb-[max(env(safe-area-inset-bottom),14px)] md:hidden"
    >
      {tabItems.map((item) => (
        <ViewTab key={item.to} item={item} />
      ))}
      <ProjectsTab />
      <MoreTab />
    </nav>
  )
}
