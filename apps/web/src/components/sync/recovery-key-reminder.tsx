import { useQuery, useQueryClient } from "@tanstack/react-query"
import { KeyRound } from "lucide-react"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { activeAccount } from "@/lib/account/account-index"
import { changeAccount } from "@/lib/account/accounts"
import { deviceAccountsQuery, useDeviceAccounts } from "@/lib/account/accounts-query"
import { hideKeyReminder, isKeyReminderHidden } from "@/lib/crypto/key-reminder"
import { formatMasterKey } from "@/lib/crypto/master-key"
import { readRecoveryKey } from "@/lib/crypto/onboarding"
import { labels } from "@/lib/labels"
import { RecoveryKey } from "./recovery-key"

const text = labels.keyReminder

function KeyDialog({ open, onClose, onNoted }: { open: boolean; onClose: () => void; onNoted: () => void }) {
  const { data: phrase = "" } = useQuery({
    queryKey: ["recovery-phrase"],
    queryFn: async () => formatMasterKey(await readRecoveryKey()),
    enabled: open,
    gcTime: 0,
  })
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{labels.onboarding.yourKey}</DialogTitle>
          <DialogDescription>{text.dialogDescription}</DialogDescription>
        </DialogHeader>
        <RecoveryKey phrase={phrase} />
        <DialogFooter>
          <Button onClick={onNoted}>{text.noted}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** For an account opened by joining or importing: its key was not shown then. */
export function RecoveryKeyReminder() {
  const queryClient = useQueryClient()
  const { data: index } = useDeviceAccounts()
  const [hidden, setHidden] = useState(isKeyReminderHidden)
  const [open, setOpen] = useState(false)
  const account = index && activeAccount(index)
  if (!account?.keyUnsaved || hidden) return null

  const later = () => {
    hideKeyReminder()
    setHidden(true)
  }

  const noted = async () => {
    await changeAccount(account.id, { keyUnsaved: false })
    await queryClient.invalidateQueries({ queryKey: deviceAccountsQuery.queryKey })
  }

  return (
    <section
      aria-label={text.title}
      className="mx-auto mb-4 flex max-w-[712px] flex-col gap-3 rounded-2xl border border-border bg-section p-4 text-sm md:mt-6 md:mb-0"
    >
      <div className="flex gap-3">
        <KeyRound className="mt-0.5 size-5 shrink-0 text-foreground-secondary" aria-hidden="true" />
        <div className="min-w-0 space-y-1">
          <h2 className="font-semibold">{text.title}</h2>
          <p className="text-muted-foreground">{text.description}</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => setOpen(true)}>{text.show}</Button>
        <Button variant="outline" onClick={later}>
          {text.later}
        </Button>
      </div>
      <KeyDialog open={open} onClose={() => setOpen(false)} onNoted={() => void noted()} />
    </section>
  )
}
