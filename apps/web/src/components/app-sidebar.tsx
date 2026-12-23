import { Link, useMatchRoute } from "@tanstack/react-router"
import { countTasks } from "@tickleaf/core"
import { Plus } from "lucide-react"
import { useState } from "react"
import { AccountBlock } from "@/components/account-block"
import { BrandMark } from "@/components/brand-mark"
import { navigationItems } from "@/components/navigation"
import { NewProjectForm } from "@/components/new-project-form"
import { SidebarLabels } from "@/components/sidebar-labels"
import { SidebarProjectTree } from "@/components/sidebar-project-tree"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar"
import { useToday } from "@/hooks/use-today"
import { formatNumber } from "@/lib/format"
import { labels } from "@/lib/labels"
import { useProjects, useTasks } from "@/lib/queries"

function CountBadge({ value }: { value: number }) {
  if (value === 0) return null
  return <SidebarMenuBadge>{formatNumber(value)}</SidebarMenuBadge>
}

export function AppSidebar() {
  const matchRoute = useMatchRoute()
  const today = useToday()
  const { data: tasks = [] } = useTasks()
  const { data: projects = [] } = useProjects()
  const { isMobile, setOpenMobile } = useSidebar()
  const [creatingProject, setCreatingProject] = useState(false)
  const counts = countTasks(tasks, today)
  const closeMobileSidebar = () => setOpenMobile(false)

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <div className="flex items-center gap-2.5 px-2 py-1 group-data-[collapsible=icon]:px-0.5">
          <span className="grid size-7 shrink-0 place-items-center rounded-full bg-brand text-on-brand">
            <BrandMark className="size-[15px]" />
          </span>
          <span className="text-[17px] font-bold tracking-[-0.02em] group-data-[collapsible=icon]:hidden">
            {labels.app.name}
          </span>
        </div>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel className="sr-only">{labels.nav.views}</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {navigationItems.map((item) => {
                const isActive = Boolean(matchRoute({ to: item.to }))
                return (
                  <SidebarMenuItem key={item.to}>
                    <SidebarMenuButton asChild isActive={isActive} tooltip={item.title}>
                      <Link
                        to={item.to}
                        replace={isMobile}
                        onClick={closeMobileSidebar}
                        aria-current={isActive ? "page" : undefined}
                      >
                        <item.icon />
                        <span>{item.title}</span>
                      </Link>
                    </SidebarMenuButton>
                    <CountBadge value={item.count(counts)} />
                  </SidebarMenuItem>
                )
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        <SidebarGroup>
          <SidebarGroupLabel>{labels.nav.projects}</SidebarGroupLabel>
          <SidebarGroupAction
            title={labels.nav.newProject}
            aria-label={labels.nav.newProject}
            aria-expanded={creatingProject}
            onClick={() => setCreatingProject((open) => !open)}
          >
            <Plus />
          </SidebarGroupAction>
          <SidebarGroupContent>
            <SidebarProjectTree projects={projects} openByProject={counts.byProject} onNavigate={closeMobileSidebar} />
            {creatingProject && (
              <div className="group-data-[collapsible=icon]:hidden">
                <NewProjectForm
                  onCancel={() => setCreatingProject(false)}
                  onCreated={() => {
                    setCreatingProject(false)
                    closeMobileSidebar()
                  }}
                />
              </div>
            )}
          </SidebarGroupContent>
        </SidebarGroup>
        <SidebarLabels onNavigate={closeMobileSidebar} />
      </SidebarContent>
      <SidebarFooter>
        <AccountBlock onNavigate={closeMobileSidebar} />
      </SidebarFooter>
    </Sidebar>
  )
}
