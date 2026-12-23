import { isIos } from "@/lib/runtime"

const VIEWPORT_SELECTOR = 'meta[name="viewport"]'

// Below 16 px, iPhone zooms on the focused field and stays zoomed: some fields shrink to 14 px in landscape or in dialogs.
function preventFocusZoom(): void {
  const viewport = document.querySelector<HTMLMetaElement>(VIEWPORT_SELECTOR)
  if (viewport) viewport.content = `${viewport.content}, maximum-scale=1`
}

// The keyboard shrinks the page (see KeyboardAvoidance.swift) but WebKit leaves the scroll position as it was.
function keepFocusedFieldVisible(): void {
  window.addEventListener("resize", () => {
    const field = document.activeElement
    if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
      field.scrollIntoView({ block: "nearest" })
    }
  })
}

export function prepareIosShell(): void {
  if (!isIos()) return
  preventFocusZoom()
  keepFocusedFieldVisible()
}
