// navigator.clipboard only exists in a secure context: an instance served over plain HTTP has no access to it.
function copyWithSelection(text: string, container: HTMLElement): boolean {
  const textarea = document.createElement("textarea")
  textarea.value = text
  textarea.setAttribute("readonly", "")
  textarea.style.position = "fixed"
  textarea.style.opacity = "0"
  container.appendChild(textarea)
  textarea.select()
  try {
    return document.execCommand("copy")
  } finally {
    textarea.remove()
  }
}

/** The container has to be inside the open dialog, which keeps the focus to itself. */
export async function copyText(text: string, container: HTMLElement = document.body): Promise<boolean> {
  try {
    if (!navigator.clipboard) return copyWithSelection(text, container)
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}
