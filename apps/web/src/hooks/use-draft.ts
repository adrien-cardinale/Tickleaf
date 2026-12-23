import { useState } from "react"

type Draft = {
  value: string
  onFocus: () => void
  onChange: (value: string) => void
  onBlur: () => void
}

/** A field that saves as one types. What others write shows up, except while the field is being edited. */
export function useDraft(saved: string, onSave: (value: string) => void): Draft {
  const [draft, setDraft] = useState<string | null>(null)
  return {
    value: draft ?? saved,
    onFocus: () => setDraft(saved),
    onChange: (value) => {
      setDraft(value)
      onSave(value)
    },
    onBlur: () => setDraft(null),
  }
}
