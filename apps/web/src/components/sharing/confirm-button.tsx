import type { ComponentProps, ReactNode } from "react"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import type { Button } from "@/components/ui/button"
import { labels } from "@/lib/labels"

type ConfirmButtonProps = {
  title: string
  description: string
  action: string
  variant?: ComponentProps<typeof Button>["variant"]
  onConfirm: () => void
  /** The button that asks. */
  children: ReactNode
}

export function ConfirmButton({
  title,
  description,
  action,
  variant = "destructive",
  onConfirm,
  children,
}: ConfirmButtonProps) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>{children}</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{labels.share.cancel}</AlertDialogCancel>
          <AlertDialogAction variant={variant} onClick={onConfirm}>
            {action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
