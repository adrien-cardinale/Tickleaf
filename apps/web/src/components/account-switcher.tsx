import { Check } from "lucide-react"
import { toast } from "sonner"
import { DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator } from "@/components/ui/dropdown-menu"
import { switchAccount } from "@/lib/account/account-actions"
import { useDeviceAccounts } from "@/lib/account/accounts-query"
import { labels } from "@/lib/labels"

function openAccount(id: string) {
  switchAccount(id).catch((error: unknown) =>
    toast.error(labels.settings.accounts.failed, {
      description: error instanceof Error ? error.message : String(error),
    }),
  )
}

export function AccountSwitcherItems() {
  const { data: index } = useDeviceAccounts()
  if (!index || index.accounts.length < 2) return null

  return (
    <>
      <DropdownMenuLabel>{labels.accounts.switcher}</DropdownMenuLabel>
      {index.accounts.map((account) => (
        <DropdownMenuItem
          key={account.id}
          disabled={account.id === index.activeId}
          onClick={() => openAccount(account.id)}
        >
          <span className="min-w-0 flex-1 truncate">
            <bdi>{account.label}</bdi>
          </span>
          {account.id === index.activeId && <Check />}
        </DropdownMenuItem>
      ))}
      <DropdownMenuSeparator />
    </>
  )
}
