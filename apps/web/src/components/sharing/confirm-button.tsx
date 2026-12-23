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

type Question = {
  title: string
  description: string
  action: string
  variant?: ComponentProps<typeof Button>["variant"]
  onConfirm: () => void
}

function QuestionContent({ title, description, action, variant = "destructive", onConfirm }: Question) {
  return (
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
  )
}

/** `children`: the button that asks. */
export function ConfirmButton({ children, ...question }: Question & { children: ReactNode }) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>{children}</AlertDialogTrigger>
      <QuestionContent {...question} />
    </AlertDialog>
  )
}

type ConfirmDialogProps = Question & { open: boolean; onOpenChange: (open: boolean) => void }

/** The same question, when something else than a button brings it up. */
export function ConfirmDialog({ open, onOpenChange, ...question }: ConfirmDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <QuestionContent {...question} />
    </AlertDialog>
  )
}
