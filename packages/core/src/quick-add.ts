import { upcomingWeekday, upcomingWorkday } from "./dates"
import { englishVocabulary } from "./quick-add-en"
import { frenchVocabulary } from "./quick-add-fr"
import type { QuickAddVocabulary } from "./quick-add-vocabulary"
import type { Recurrence } from "./recurrence"
import type { DueTime, IsoDate, Language, Priority } from "./types"
import { DEFAULT_PRIORITY } from "./types"

export type QuickAddResult = {
  title: string
  due: IsoDate | null
  dueTime: DueTime | null
  priority: Priority
  projectName: string | null
  recurrence: Recurrence | null
  focusDate: IsoDate | null
}

const VOCABULARIES: Record<Language, QuickAddVocabulary> = {
  fr: frenchVocabulary,
  en: englishVocabulary,
}

type ExtractedRecurrence = { text: string; recurrence: Recurrence | null; start: IsoDate | null }

function extractRecurrence(text: string, today: IsoDate, vocabulary: QuickAddVocabulary): ExtractedRecurrence {
  const weekly = text.match(vocabulary.weeklyPattern)
  if (weekly) {
    return {
      text: text.replace(vocabulary.weeklyPattern, " "),
      recurrence: { unit: "week", interval: 1 },
      start: upcomingWeekday(vocabulary.weekdayOf(String(weekly[1])), today),
    }
  }
  const periodic = text.match(vocabulary.intervalPattern)
  if (!periodic) return { text, recurrence: null, start: null }
  const interval = Number(periodic[1] ?? 1)
  if (interval < 1) return { text, recurrence: null, start: null }
  const unit = vocabulary.unitOf(String(periodic[2]))
  return {
    text: text.replace(vocabulary.intervalPattern, " "),
    recurrence: { unit, interval },
    start: unit === "weekday" ? upcomingWorkday(today) : today,
  }
}

function extractTime(text: string, vocabulary: QuickAddVocabulary): { text: string; dueTime: DueTime | null } {
  for (const match of text.matchAll(vocabulary.timePattern)) {
    const dueTime = vocabulary.timeOf(match)
    if (dueTime === null) continue
    const start = match.index ?? 0
    return { text: `${text.slice(0, start)} ${text.slice(start + match[0].length)}`, dueTime }
  }
  return { text, dueTime: null }
}

const PRIORITY_PATTERN = /(?:^|\s)[p!]([1-4])(?=\s|$)/i
const PROJECT_PATTERN = /(?<=^|[\s([{"«,;])#([\p{L}\d_-]+)/u
const FOCUS_PATTERN = /(?:^|\s)[@!]focus(?=\s|$)/i

const URL_PLACEHOLDER = "\uE000"
const URL_OR_PLACEHOLDER_PATTERN =
  /[a-z][a-z\d+.-]*:\/\/\S+|(?<![\p{L}\d])www\.\S+|(?<![\p{L}\d])(?:[\p{L}\d-]+\.)+\p{L}{2,}\/\S+|\uE000/giu

function hideUrls(input: string): { text: string; urls: string[] } {
  const urls = input.match(URL_OR_PLACEHOLDER_PATTERN) ?? []
  return { text: input.replace(URL_OR_PLACEHOLDER_PATTERN, URL_PLACEHOLDER), urls: [...urls] }
}

function restoreUrls(text: string, urls: readonly string[]): string {
  const remaining = urls.values()
  return text.replaceAll(URL_PLACEHOLDER, () => remaining.next().value ?? "")
}

function extractDate(
  text: string,
  today: IsoDate,
  vocabulary: QuickAddVocabulary,
): { text: string; due: IsoDate | null } {
  for (const rule of vocabulary.dateRules) {
    const match = text.match(rule.pattern)
    if (!match) continue
    const due = rule.resolve(match, today)
    if (due === null) continue
    return { text: text.replace(rule.pattern, " "), due }
  }
  return { text, due: null }
}

function extractPriority(text: string): { text: string; priority: Priority } {
  const match = text.match(PRIORITY_PATTERN)
  if (!match) return { text, priority: DEFAULT_PRIORITY }
  return { text: text.replace(PRIORITY_PATTERN, " "), priority: Number(match[1]) as Priority }
}

function extractFocus(text: string, today: IsoDate): { text: string; focusDate: IsoDate | null } {
  const match = text.match(FOCUS_PATTERN)
  if (!match) return { text, focusDate: null }
  return { text: text.replace(FOCUS_PATTERN, " "), focusDate: today }
}

function extractProject(text: string): { text: string; projectName: string | null } {
  const match = text.match(PROJECT_PATTERN)
  if (!match) return { text, projectName: null }
  return { text: text.replace(PROJECT_PATTERN, " "), projectName: match[1] ?? null }
}

export function parseQuickAdd(input: string, today: IsoDate, language: Language): QuickAddResult {
  const vocabulary = VOCABULARIES[language]
  const { text, urls } = hideUrls(input.trim())
  const focused = extractFocus(text, today)
  const repeated = extractRecurrence(focused.text, today, vocabulary)
  const timed = extractTime(repeated.text, vocabulary)
  const dated = extractDate(timed.text, today, vocabulary)
  const prioritized = extractPriority(dated.text)
  const assigned = extractProject(prioritized.text)
  return {
    title: restoreUrls(assigned.text.replace(/\s+/g, " ").trim(), urls),
    due: dated.due ?? repeated.start ?? (timed.dueTime === null ? null : today),
    dueTime: timed.dueTime,
    priority: prioritized.priority,
    projectName: assigned.projectName,
    recurrence: repeated.recurrence,
    focusDate: focused.focusDate,
  }
}
