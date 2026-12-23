import { createFileRoute } from "@tanstack/react-router"
import { AccountsCard } from "@/components/settings/accounts-card"
import { DeviceCard } from "@/components/settings/device-card"
import { ExactAlarmsCard } from "@/components/settings/exact-alarms-card"
import { ExportCard } from "@/components/settings/export-card"
import { FavoritePlacesCard } from "@/components/settings/favorite-places-card"
import { GroupsCard } from "@/components/settings/groups-card"
import { ImportCard } from "@/components/settings/import-card"
import { LanguageCard } from "@/components/settings/language-card"
import { McpCard } from "@/components/settings/mcp-card"
import { PlacesCard } from "@/components/settings/places-card"
import { RecoveryKeyCard } from "@/components/settings/recovery-key-card"
import { ShortcutsCard } from "@/components/settings/shortcuts-card"
import { SyncCard } from "@/components/settings/sync-card"
import { UpdateCard } from "@/components/settings/update-card"
import { ViewPage } from "@/components/view-page"
import { canSignInWithMicrosoft } from "@/lib/import/microsoft-auth"
import { labels } from "@/lib/labels"
import { isMcpAvailable } from "@/lib/mcp/mcp-server"
import { isAndroid } from "@/lib/runtime"
import { isSyncConfigured, useSyncState } from "@/lib/sync/sync-store"

export const Route = createFileRoute("/_app/settings")({
  component: SettingsPage,
})

function SettingsPage() {
  const state = useSyncState()

  return (
    <ViewPage title={labels.settings.title} documentTitle={labels.settings.title}>
      <div className="space-y-4">
        {canSignInWithMicrosoft() && <ImportCard />}
        <GroupsCard />
        <SyncCard state={state} />
        <RecoveryKeyCard serverUrl={state.serverUrl} />
        <AccountsCard />
        <ExportCard />
        {isAndroid() && <ExactAlarmsCard />}
        {isAndroid() && <PlacesCard />}
        <FavoritePlacesCard />
        <LanguageCard />
        <ShortcutsCard />
        {isMcpAvailable() && <McpCard />}
        <UpdateCard />
        <DeviceCard pendingCount={state.pendingCount} syncConfigured={isSyncConfigured(state)} />
      </div>
    </ViewPage>
  )
}
