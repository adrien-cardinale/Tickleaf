import { Link, useMatchRoute } from "@tanstack/react-router"
import { AccountSwitcherItems } from "@/components/account-switcher"
import { settingsItem } from "@/components/navigation"
import { SyncIndicator, SyncMenuItems } from "@/components/sync/sync-indicator"
import { ThemeSubmenu } from "@/components/theme-toggle"
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { useSidebar } from "@/components/ui/sidebar"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { activeAccount } from "@/lib/account/account-index"
import { useDeviceAccounts } from "@/lib/account/accounts-query"
import { activeLanguage, sideAfter } from "@/lib/i18n/locale"
import { labels } from "@/lib/labels"
import { cn } from "@/lib/utils"

const ROUND_CONTROL =
  "rounded-full ring-ring ring-offset-background outline-hidden focus-visible:ring-2 focus-visible:ring-offset-1"

function initialOf(label: string): string {
  return Array.from(label.trim())[0]?.toLocaleUpperCase(activeLanguage) ?? ""
}

function useActiveAccountLabel(): string {
  const { data: index } = useDeviceAccounts()
  return (index && activeAccount(index)?.label) || labels.app.name
}

function AccountMenu() {
  const { isMobile, state } = useSidebar()
  const accountLabel = useActiveAccountLabel()

  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className={cn(
                "relative flex min-w-0 flex-1 items-center gap-2.5 text-start group-data-[collapsible=icon]:flex-none pointer-coarse:after:absolute pointer-coarse:after:-inset-2",
                ROUND_CONTROL,
              )}
            >
              <span
                aria-hidden="true"
                className="grid size-7 shrink-0 place-items-center rounded-full bg-primary text-xs font-semibold text-primary-foreground"
              >
                {initialOf(accountLabel)}
              </span>
              <span className="flex min-w-0 flex-col leading-tight group-data-[collapsible=icon]:sr-only">
                <span className="truncate font-semibold">{accountLabel}</span>
                <SyncIndicator />
              </span>
            </button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side={sideAfter} align="center" hidden={state !== "collapsed" || isMobile}>
          {accountLabel}
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent side="top" align="start" className="min-w-56">
        <AccountSwitcherItems />
        <SyncMenuItems />
        <ThemeSubmenu />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function SettingsLink({ onNavigate }: { onNavigate: () => void }) {
  const matchRoute = useMatchRoute()
  const { isMobile, state } = useSidebar()
  const isActive = Boolean(matchRoute({ to: settingsItem.to }))

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Link
          to={settingsItem.to}
          replace={isMobile}
          onClick={onNavigate}
          aria-label={settingsItem.title}
          aria-current={isActive ? "page" : undefined}
          className={cn(
            "relative grid size-[30px] shrink-0 place-items-center pointer-coarse:after:absolute pointer-coarse:after:-inset-0.5 text-foreground-secondary hover:bg-sidebar-accent hover:text-foreground aria-[current=page]:bg-sidebar-accent aria-[current=page]:text-foreground pointer-coarse:size-10 [&>svg]:size-4",
            ROUND_CONTROL,
          )}
        >
          <settingsItem.icon />
        </Link>
      </TooltipTrigger>
      <TooltipContent side={state === "collapsed" && !isMobile ? sideAfter : "top"}>
        {settingsItem.title}
      </TooltipContent>
    </Tooltip>
  )
}

export function AccountBlock({ onNavigate }: { onNavigate: () => void }) {
  return (
    <div className="flex items-center gap-2.5 rounded-full border border-border bg-background p-2 text-sm group-data-[collapsible=icon]:flex-col group-data-[collapsible=icon]:gap-1 group-data-[collapsible=icon]:border-0 group-data-[collapsible=icon]:bg-transparent group-data-[collapsible=icon]:p-0">
      <AccountMenu />
      <SettingsLink onNavigate={onNavigate} />
    </div>
  )
}
