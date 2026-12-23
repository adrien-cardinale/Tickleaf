import { describe, expect, test } from "bun:test"
import type { Weekday } from "./dates"
import { firstOccurrence, nextRepetition, type Recurrence } from "./recurrence"

// Oracle volontairement naïf : il avance jour par jour et n'utilise aucune fonction de dates.ts ni de recurrence.ts.

const DAY_MS = 86_400_000
const EPOCH_WEEKDAY = 4

type Day = number

const toDay = (iso: string): Day => Date.parse(`${iso}T00:00:00Z`) / DAY_MS
const toIso = (day: Day): string => new Date(day * DAY_MS).toISOString().slice(0, 10)
const weekdayOfDay = (day: Day): number => (((day + EPOCH_WEEKDAY) % 7) + 7) % 7
const partsOf = (day: Day): number[] => toIso(day).split("-").map(Number)
const monthNumber = (day: Day): number => {
  const [year = 0, month = 0] = partsOf(day)
  return year * 12 + month
}
const dayNumber = (day: Day): number => partsOf(day)[2] ?? 0

function daysOfMonth(day: Day): Day[] {
  const first = day - dayNumber(day) + 1
  const days: Day[] = []
  for (let current = first; monthNumber(current) === monthNumber(day); current += 1) days.push(current)
  return days
}

function countDays(from: Day, to: Day, matches: (day: Day) => boolean): number {
  let count = 0
  for (let day = from + 1; day <= to; day += 1) if (matches(day)) count += 1
  return count
}

function followsMonths(base: Day, day: Day, rule: Recurrence): boolean {
  const months = monthNumber(day) - monthNumber(base)
  if (months % (rule.unit === "year" ? 12 * rule.interval : rule.interval) !== 0) return false
  const month = daysOfMonth(day)
  if (rule.nth) {
    const { index, weekdays } = rule.nth
    const named = month.filter((candidate) => (weekdays as number[]).includes(weekdayOfDay(candidate)))
    return day === (index === -1 ? named[named.length - 1] : named[index - 1])
  }
  return dayNumber(day) === Math.min(rule.anchorDay ?? dayNumber(base), month.length)
}

function followsWeeks(base: Day, day: Day, rule: Recurrence): boolean {
  if (!rule.weekdays) return (day - base) % (7 * rule.interval) === 0
  if (!(rule.weekdays as number[]).includes(weekdayOfDay(day))) return false
  const weeksStarted = countDays(base, day, (current) => weekdayOfDay(current) === (rule.weekStart ?? 1))
  return weeksStarted % rule.interval === 0
}

function isOccurrence(base: Day, day: Day, rule: Recurrence): boolean {
  if (rule.unit === "day") return (day - base) % rule.interval === 0
  if (rule.unit === "week") return followsWeeks(base, day, rule)
  if (rule.unit !== "weekday") return followsMonths(base, day, rule)
  const isWorkday = (current: Day) => weekdayOfDay(current) !== 0 && weekdayOfDay(current) !== 6
  return isWorkday(day) && countDays(base, day, isWorkday) % rule.interval === 0
}

function expectedNext(due: string, rule: Recurrence, today: string): { due: string; remaining?: number } | null {
  const base = toDay(due)
  let remaining = rule.remaining
  for (let day = base + 1; ; day += 1) {
    if (rule.until !== undefined && toIso(day) > rule.until) return null
    if (!isOccurrence(base, day, rule)) continue
    if (remaining !== undefined) {
      remaining -= 1
      if (remaining === 0) return null
    }
    if (toIso(day) > today) return remaining === undefined ? { due: toIso(day) } : { due: toIso(day), remaining }
  }
}

function seededRandom(seed: number): () => number {
  let state = seed
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648
    return state / 2_147_483_648
  }
}

function makeGenerators(seed: number) {
  const random = seededRandom(seed)
  const below = (limit: number) => Math.floor(random() * limit)
  const pick = <Item>(items: readonly Item[]): Item => items[below(items.length)] as Item
  const weekdays = (): Weekday[] => {
    const chosen = ([0, 1, 2, 3, 4, 5, 6] as const).filter(() => random() < 0.4)
    return chosen.length === 0 ? [pick([0, 1, 2, 3, 4, 5, 6] as const)] : [...chosen].reverse()
  }
  const date = () => toIso(toDay("2023-06-01") + below(1500))
  const rule = (): Recurrence => {
    const unit = pick(["day", "weekday", "week", "week", "month", "month", "year"] as const)
    const interval = unit === "year" ? 1 + below(2) : 1 + below(4)
    const named = random() < 0.7
    return {
      unit,
      interval,
      ...(unit === "week" && named && { weekdays: weekdays() }),
      ...(unit === "week" && named && random() < 0.5 && { weekStart: pick([0, 1, 6] as const) }),
      ...((unit === "month" || unit === "year") &&
        named && { nth: { index: pick([1, 2, 3, 4, -1] as const), weekdays: weekdays() } }),
      ...(random() < 0.3 && { until: date() }),
      ...(random() < 0.3 && { remaining: 1 + below(8) }),
    }
  }
  return { below, date, rule }
}

// Beaucoup de calcul : le délai par défaut de 5 s ne suffit pas sur une machine chargée.
const TIMEOUT_MS = 60_000

describe("répétition comparée à un oracle jour par jour", () => {
  test(
    "donne la même suite quand la tâche est terminée à l’heure, en avance ou en retard",
    () => {
      const { below, date, rule } = makeGenerators(20_261_223)
      for (let run = 0; run < 500; run += 1) {
        const start = { due: date(), recurrence: rule() }
        let current: { due: string; recurrence: Recurrence } | null = start
        // L'ancre de l'oracle : le jour d'origine de la série, jamais celui d'un mois court.
        const plainMonth =
          (start.recurrence.unit === "month" || start.recurrence.unit === "year") && !start.recurrence.nth
        const anchor = plainMonth ? { anchorDay: dayNumber(toDay(start.due)) } : {}
        for (let step = 0; step < 6 && current !== null; step += 1) {
          const today = toIso(toDay(current.due) + below(60) - 15)
          const expected = expectedNext(current.due, { ...current.recurrence, ...anchor }, today)
          const next = nextRepetition(current.due, current.recurrence, today)
          const context = JSON.stringify({ start, current, today })
          expect(`${next?.due} ${next?.recurrence.remaining} ${context}`).toBe(
            `${expected?.due} ${expected?.remaining} ${context}`,
          )
          current = next
        }
      }
    },
    TIMEOUT_MS,
  )

  test(
    "commence une série au premier jour nommé, à partir de la date choisie",
    () => {
      const { date, rule } = makeGenerators(7)
      for (let run = 0; run < 800; run += 1) {
        const recurrence: Recurrence = { ...rule(), interval: 1, until: undefined, remaining: undefined }
        const from = date()
        const first = firstOccurrence(from, recurrence)
        const namesDays = recurrence.unit === "weekday" || recurrence.weekdays || recurrence.nth
        let expected = toDay(from)
        while (namesDays && !isOccurrence(toDay(from), expected, recurrence)) expected += 1
        expect(`${first} ${JSON.stringify({ from, recurrence })}`).toBe(
          `${toIso(expected)} ${JSON.stringify({ from, recurrence })}`,
        )
      }
    },
    TIMEOUT_MS,
  )
})
