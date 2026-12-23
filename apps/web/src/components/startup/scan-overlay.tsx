import { createPortal } from "react-dom"
import { Button } from "@/components/ui/button"
import { labels } from "@/lib/labels"

export function ScanOverlay({ onCancel }: { onCancel: () => void }) {
  return createPortal(
    <div
      data-scan-overlay=""
      className="pointer-events-auto fixed inset-0 z-[100] flex flex-col items-center justify-between px-6 pt-[calc(1.5rem+env(safe-area-inset-top))] pb-[calc(1.5rem+env(safe-area-inset-bottom))]"
    >
      <p className="rounded-full bg-background px-4 py-2 text-center text-sm">{labels.onboarding.scan.aim}</p>
      <div className="aspect-square w-full max-w-72 rounded-2xl border-4 border-brand" />
      <Button size="lg" onClick={onCancel}>
        {labels.settings.cancel}
      </Button>
    </div>,
    document.body,
  )
}
