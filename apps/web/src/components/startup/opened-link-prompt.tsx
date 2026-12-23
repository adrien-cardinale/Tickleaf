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
import { parseDeviceLink } from "@/lib/crypto/device-link"
import { completeOnboarding } from "@/lib/crypto/onboarding"
import { discardDeepLink, usePendingDeepLink } from "@/lib/deep-links"
import { labels } from "@/lib/labels"

const text = labels.onboarding.openedLink

export function OpenedLinkPrompt({ onDone }: { onDone: () => void }) {
  const link = usePendingDeepLink("link")

  const accept = async () => {
    if (link === null) return
    try {
      const { key, serverUrl } = await parseDeviceLink(link.url)
      await completeOnboarding({ key, created: false, serverUrl })
      onDone()
    } catch (error) {
      toast.error(text.failed, { description: error instanceof Error ? error.message : String(error) })
    }
  }

  return (
    <AlertDialog open={link !== null} onOpenChange={(open) => !open && discardDeepLink(link?.url)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{text.title}</AlertDialogTitle>
          <AlertDialogDescription>{text.description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{labels.settings.cancel}</AlertDialogCancel>
          <AlertDialogAction onClick={() => void accept()}>{text.confirm}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
