const HIDDEN = "tickleaf.key-reminder-hidden"

/** Leaves people alone until the next time they open the app: first the reason they came, then the key. */
export function hideKeyReminder(): void {
  sessionStorage.setItem(HIDDEN, "1")
}

export function isKeyReminderHidden(): boolean {
  return sessionStorage.getItem(HIDDEN) !== null
}
