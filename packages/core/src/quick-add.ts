import { englishVocabulary } from "./quick-add-en"
import { fallbackVocabulary } from "./quick-add-fallback"
import { frenchVocabulary } from "./quick-add-fr"
import { extractRepeat } from "./quick-add-repeat"
import type { QuickAddVocabulary } from "./quick-add-vocabulary"
import { type Recurrence, recurrenceRule } from "./recurrence"
import { withLabel } from "./task-labels"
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
  /** Only when the text names some. */
  labels?: string[]
}

const VOCABULARIES: Partial<Record<Language, QuickAddVocabulary>> = {
  fr: frenchVocabulary,
  en: englishVocabulary,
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
// A word also holds the vowel signs of Hindi and Thai (\p{M}) and the joiners of Persian and Hindi (U+200C, U+200D).
const PROJECT_PATTERN = /(?<=^|[\s([{"«,;])#([\p{L}\p{M}\p{Join_Control}\d_-]+)/u
const FOCUS_PATTERN = /(?:^|\s)[@!]focus(?=\s|$)/i

const LABEL_PATTERN =
  /(?<=^|[\s([{"«,;])@(?:"([^"]+)"|(\p{L}[\p{L}\p{M}\p{Join_Control}\d_-]*))(?=$|[\s)\]}"»,;:!?]|\.(?:\s|$))/gu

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

function extractLabels(text: string): { text: string; labels: string[] } {
  let labels: string[] = []
  const rest = text.replace(LABEL_PATTERN, (_, quoted: string | undefined, word: string | undefined) => {
    labels = withLabel(labels, quoted ?? word ?? "")
    return " "
  })
  return { text: rest, labels }
}

function extractProject(text: string): { text: string; projectName: string | null } {
  const match = text.match(PROJECT_PATTERN)
  if (!match) return { text, projectName: null }
  return { text: text.replace(PROJECT_PATTERN, " "), projectName: match[1] ?? null }
}

function withoutAnchor(recurrence: Recurrence | null): Recurrence | null {
  return recurrence === null ? null : recurrenceRule(recurrence)
}

export function parseQuickAdd(input: string, today: IsoDate, language: Language): QuickAddResult {
  const vocabulary = VOCABULARIES[language] ?? fallbackVocabulary(language)
  const { text, urls } = hideUrls(input.trim())
  const focused = extractFocus(text, today)
  const labelled = extractLabels(focused.text)
  const repeated = extractRepeat(labelled.text, today, vocabulary)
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
    recurrence: dated.due === null ? repeated.recurrence : withoutAnchor(repeated.recurrence),
    focusDate: focused.focusDate,
    ...(labelled.labels.length > 0 && { labels: labelled.labels }),
  }
}
