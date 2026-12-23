import { createFileRoute, type ErrorComponentProps, Outlet, useRouter } from "@tanstack/react-router"
import { Menu, RotateCw } from "lucide-react"
import type { ReactNode } from "react"
import { toast } from "sonner"
import { AppBreadcrumb } from "@/components/app-breadcrumb"
import { AppSidebar } from "@/components/app-sidebar"
import { ExactAlarmOffer } from "@/components/exact-alarm-offer"
import { MobileTabBar } from "@/components/mobile-tab-bar"
import { PlaceScheduler } from "@/components/place-scheduler"
import { ReminderScheduler } from "@/components/reminder-scheduler"
import { SearchField } from "@/components/search-field"
import { LeftGroupCard } from "@/components/sharing/left-group-card"
import { ShareDialog } from "@/components/sharing/share-dialog"
import { ShortcutsButton } from "@/components/shortcuts-button"
import { ShortcutsDialog } from "@/components/shortcuts-dialog"
import { OpenedLinkPrompt } from "@/components/startup/opened-link-prompt"
import { RecoveryKeyReminder } from "@/components/sync/recovery-key-reminder"
import { SyncIndicator } from "@/components/sync/sync-indicator"
import { SelectionBar } from "@/components/tasks/selection-bar"
import { TaskDetailSheet } from "@/components/tasks/task-detail-sheet"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { SidebarInset, SidebarProvider, SidebarTrigger, useSidebar } from "@/components/ui/sidebar"
import { WorkspaceProvider } from "@/components/workspace-context"
import { useKeyboardShortcuts } from "@/hooks/use-keyboard-shortcuts"
import { useNewMembers } from "@/hooks/use-new-members"
import { usePageTitle } from "@/hooks/use-page-title"
import { reloadOnActiveAccount } from "@/lib/account/account-actions"
import { labels } from "@/lib/labels"
import { projectsQuery, spacesQuery, tasksQuery } from "@/lib/queries"
import { isAndroid, isMobileApp, isTauri } from "@/lib/runtime"
import { APP_SCROLL_ID } from "@/lib/scroll"

export const Route = createFileRoute("/_app")({
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(tasksQuery),
      context.queryClient.ensureQueryData(projectsQuery),
      context.queryClient.ensureQueryData(spacesQuery),
    ]),
  component: AppLayout,
  errorComponent: AppError,
})

function KeyboardShortcuts() {
  useKeyboardShortcuts()
  return <ShortcutsDialog />
}

function MobileMenuButton() {
  const { setOpenMobile } = useSidebar()
  return (
    <button
      type="button"
      onClick={() => setOpenMobile(true)}
      aria-label={labels.nav.openMenu}
      className="grid size-11 shrink-0 place-items-center rounded-full text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring md:hidden"
    >
      <Menu className="size-5" strokeWidth={1.8} aria-hidden="true" />
    </button>
  )
}

function openAddedAccount(): void {
  reloadOnActiveAccount().catch((error: unknown) =>
    toast.error(labels.settings.accounts.failed, {
      description: error instanceof Error ? error.message : String(error),
    }),
  )
}

function AppShell({ children }: { children: ReactNode }) {
  useNewMembers()
  return (
    <WorkspaceProvider>
      <SidebarProvider className="bg-app">
        <AppSidebar />
        <SidebarInset className="max-md:bg-app">
          <header className="sticky top-0 z-10 flex shrink-0 items-center gap-1 bg-app px-2 pt-[calc(0.75rem+env(safe-area-inset-top))] pb-1 md:static md:gap-3 md:border-b md:border-border-inner md:bg-background md:px-5 md:py-3">
            <SidebarTrigger className="-ms-1 rounded-full text-foreground-secondary max-md:hidden" />
            <MobileMenuButton />
            <AppBreadcrumb />
            <SyncIndicator className="ms-auto max-w-[60%] pe-2 text-[13px] md:hidden [&_[data-slot=sync-dot]]:size-[7px]" />
            <SearchField />
            <ShortcutsButton />
          </header>
          <div
            data-scroll-restoration-id={APP_SCROLL_ID}
            className="flex-1 px-4 pt-2 pb-[calc(var(--tab-bar-height)+5.5rem)] text-[15px]/[1.35] md:min-h-0 md:overflow-y-auto md:px-0 md:pt-0 md:pb-[env(safe-area-inset-bottom)] md:text-sm"
          >
            <RecoveryKeyReminder />
            <LeftGroupCard />
            {children}
          </div>
        </SidebarInset>
        <MobileTabBar />
        <SelectionBar />
        <TaskDetailSheet />
        <ShareDialog />
        <KeyboardShortcuts />
        <OpenedLinkPrompt onDone={openAddedAccount} />
        {isTauri() && <ReminderScheduler />}
        {isAndroid() && <ExactAlarmOffer />}
        {isMobileApp() && <PlaceScheduler />}
      </SidebarProvider>
    </WorkspaceProvider>
  )
}

function AppLayout() {
  return (
    <AppShell>
      <Outlet />
    </AppShell>
  )
}

function AppError({ error }: ErrorComponentProps) {
  const router = useRouter()
  usePageTitle(labels.error.title)
  return (
    <AppShell>
      <Card className="mx-auto max-w-lg md:my-9">
        <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
          <p className="font-medium">{labels.error.loadFailed}</p>
          <p className="text-sm text-muted-foreground">
            {error instanceof Error ? error.message : labels.boot.unexpected}
          </p>
          <Button variant="outline" onClick={() => void router.invalidate()}>
            <RotateCw />
            {labels.boot.retry}
          </Button>
        </CardContent>
      </Card>
    </AppShell>
  )
}
