/**
 * Texts that sit in a place of fixed size, with the widest text that fits there at 390 pixels, in Latin letters.
 * `*` stands for one level of the path.
 */
const MAX_WIDTHS: Readonly<Record<string, number>> = {
  "nav.today": 14,
  "nav.focus": 14,
  "nav.projects": 14,
  "nav.more": 14,
  "nav.inbox": 22,
  "nav.upcoming": 22,
  "nav.matrix": 22,
  "nav.completed": 22,
  "nav.settings": 22,
  "quickAdd.submit": 14,
  "quickAdd.placeholder": 32,
  "quickAdd.placeholderToday": 38,
  "views.today.reschedule": 26,
  "views.focus.start": 14,
  "views.focus.addAll": 28,
  "views.focus.suggestions": 16,
  "views.completed.restore": 18,
  "views.matrix.quadrants.*.action": 14,
  "views.project.save": 16,
  "views.project.cancel": 16,
  "views.project.archive": 16,
  "task.menu.*": 30,
  "detail.fieldDue": 24,
  "detail.fieldPriority": 24,
  "detail.confirm": 16,
  "priority.*": 18,
  "toast.undo": 14,
  "focusSession.start": 18,
  "focusSession.pause": 18,
  "focusSession.resume": 18,
  "focusSession.complete": 18,
  "focusSession.skip": 18,
  "focusSession.quit": 18,
  "focusSession.minutes": 10,
  "pwa.reload": 16,
  "onboarding.back": 18,
  "onboarding.continue": 18,
  "onboarding.copy": 18,
  "onboarding.restore": 30,
  "places.confirm": 18,
  "places.cancel": 18,
  "places.search": 18,
  "settings.cancel": 18,
  "settings.accounts.active": 14,
  "settings.sync.serverSave": 14,
  "settings.mcp.portApply": 14,
  "sync.state.local": 32,
  "sync.state.syncing": 28,
  "sync.state.offline": 24,
  "sync.state.error": 25,
}

function matches(pattern: string, path: string): boolean {
  const expected = pattern.split(".")
  const actual = path.split(".")
  return expected.length === actual.length && expected.every((part, index) => part === "*" || part === actual[index])
}

export function maxWidthOf(path: string): number | null {
  const found = Object.entries(MAX_WIDTHS).find(([pattern]) => matches(pattern, path))
  return found?.[1] ?? null
}

const SHORT = 24
const GROWTH = 2.2
const MARGIN = 6

/** For the other short texts, mostly buttons and titles: worth a look, not an error. */
export function looksOverlong(width: number, sourceWidth: number): boolean {
  return sourceWidth <= SHORT && width > sourceWidth * GROWTH + MARGIN
}
