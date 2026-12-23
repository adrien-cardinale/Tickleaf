import { toast } from "sonner"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { labels } from "@/lib/labels"
import { closeExactAlarmOffer, openExactAlarmSettings, useExactAlarmOffer } from "@/lib/reminders/exact-alarms"

const text = labels.reminders.exact

export function showExactAlarmSettings(): void {
  openExactAlarmSettings().catch((error: unknown) =>
    toast.error(text.openFailed, { description: error instanceof Error ? error.message : String(error) }),
  )
}

export function ExactAlarmOffer() {
  const isOffered = useExactAlarmOffer()
  return (
    <AlertDialog open={isOffered} onOpenChange={(open) => !open && closeExactAlarmOffer()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{text.title}</AlertDialogTitle>
          <AlertDialogDescription>{text.needed}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{text.later}</AlertDialogCancel>
          <AlertDialogAction
            className="h-auto min-h-9 whitespace-normal pointer-coarse:h-auto pointer-coarse:min-h-11"
            onClick={showExactAlarmSettings}
          >
            {text.open}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
