import {
  dayOfMonth,
  dueForRule,
  type IsoDate,
  isSameCadence,
  type NthWeekday,
  RECURRENCE_UNITS,
  type Recurrence,
  type RecurrenceRule,
  type RecurrenceUnit,
  type Task,
  type Weekday,
} from "@tickleaf/core"
import { type FormEvent, type ReactNode, useId, useState } from "react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  formatShortDate,
  joinWords,
  nthDayName,
  recurrenceLabel,
  sortWeekdays,
  weekdayButtonName,
  weekdayName,
} from "@/lib/format"
import { labels } from "@/lib/labels"
import {
  draftFromRule,
  previewDates,
  type RecurrenceDraft,
  type RecurrenceEnd,
  ruleFromDraft,
} from "@/lib/recurrence-draft"
import { cn } from "@/lib/utils"

const text = labels.recurrence

const WEEKDAYS = sortWeekdays([0, 1, 2, 3, 4, 5, 6])
const NTH_INDEXES: readonly NthWeekday["index"][] = [1, 2, 3, 4, -1]
const NTH_DAYS: readonly (readonly Weekday[])[] = [
  ...WEEKDAYS.map((weekday) => [weekday]),
  [0, 1, 2, 3, 4, 5, 6],
  [1, 2, 3, 4, 5],
  [0, 6],
]
const PREVIEW_COUNT = 3

type ChangeDraft = (patch: Partial<RecurrenceDraft>) => void

type DraftProps = { draft: RecurrenceDraft; change: ChangeDraft }

type OptionSelectProps<Value extends string> = {
  value: Value
  options: readonly { value: Value; label: string }[]
  onChange: (value: Value) => void
  label: string
  className?: string
}

function OptionSelect<Value extends string>({ value, options, onChange, label, className }: OptionSelectProps<Value>) {
  return (
    <Select value={value} onValueChange={(selected) => onChange(selected as Value)}>
      <SelectTrigger aria-label={label} className={cn("w-full min-w-0", className)}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

function FieldGroup({ title, children }: { title: string; children: ReactNode }) {
  const id = useId()
  return (
    // biome-ignore lint/a11y/useSemanticElements: fieldset ne se met pas en page avec flex dans tous les navigateurs
    <div role="group" aria-labelledby={id} className="flex flex-col gap-1.5">
      <Label asChild className="text-xs text-muted-foreground">
        <span id={id}>{title}</span>
      </Label>
      {children}
    </div>
  )
}

function FrequencyField({ draft, change }: DraftProps) {
  const count = Number(draft.interval) || 1
  return (
    <FieldGroup title={text.every}>
      <div className="flex gap-2">
        <Input
          type="number"
          inputMode="numeric"
          min={1}
          max={999}
          value={draft.interval}
          aria-label={text.interval}
          onChange={(event) => change({ interval: event.target.value })}
          className="w-20 shrink-0"
        />
        <OptionSelect<RecurrenceUnit>
          value={draft.unit}
          label={text.unit}
          options={RECURRENCE_UNITS.map((unit) => ({ value: unit, label: text.units[unit](count) }))}
          onChange={(unit) => change({ unit })}
        />
      </div>
    </FieldGroup>
  )
}

function WeekdaysField({ draft, change }: DraftProps) {
  const toggle = (weekday: Weekday) => {
    const chosen = draft.weekdays.includes(weekday)
    change({
      weekdays: chosen ? draft.weekdays.filter((other) => other !== weekday) : [...draft.weekdays, weekday],
    })
  }
  return (
    <FieldGroup title={text.weekdays}>
      <div className="flex justify-between gap-1">
        {WEEKDAYS.map((weekday) => {
          const chosen = draft.weekdays.includes(weekday)
          return (
            <button
              key={weekday}
              type="button"
              aria-pressed={chosen}
              aria-label={weekdayName(weekday)}
              title={weekdayName(weekday)}
              onClick={() => toggle(weekday)}
              className={cn(
                "grid h-10 min-w-9 flex-auto place-items-center rounded-full border border-border px-1 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                chosen ? "border-primary bg-primary text-primary-foreground" : "hover:bg-app",
              )}
            >
              {weekdayButtonName(weekday)}
            </button>
          )
        })}
      </div>
    </FieldGroup>
  )
}

function keyOf(weekdays: readonly Weekday[]): string {
  return [...weekdays].sort().join("")
}

function NthFields({ draft, change }: DraftProps) {
  const { index, weekdays } = draft.nth
  const isListed = NTH_DAYS.some((days) => keyOf(days) === keyOf(weekdays))
  const choices = isListed ? NTH_DAYS : [...NTH_DAYS, weekdays]
  return (
    <div className="flex gap-2">
      <OptionSelect
        value={String(index)}
        label={text.nthIndex}
        options={NTH_INDEXES.map((value) => ({ value: String(value), label: text.nth(value, "").trim() }))}
        onChange={(value) => change({ nth: { index: Number(value) as NthWeekday["index"], weekdays } })}
      />
      <OptionSelect
        value={keyOf(weekdays)}
        label={text.nthName}
        options={choices.map((days) => ({ value: keyOf(days), label: nthDayName(days) }))}
        onChange={(value) => change({ nth: { index, weekdays: [...value].map((day) => Number(day) as Weekday) } })}
      />
    </div>
  )
}

function MonthDayField({ draft, change, day }: DraftProps & { day: number }) {
  return (
    <FieldGroup title={text.monthDay}>
      <OptionSelect
        value={draft.usesNth ? "nth" : "same"}
        label={text.monthDay}
        options={[
          { value: "same", label: draft.unit === "year" ? text.sameDate : text.sameDay(day) },
          { value: "nth", label: text.nthDay },
        ]}
        onChange={(value) => change({ usesNth: value === "nth" })}
      />
      {draft.usesNth && <NthFields draft={draft} change={change} />}
    </FieldGroup>
  )
}

function EndField({ draft, change, first }: DraftProps & { first: IsoDate }) {
  const countId = useId()
  return (
    <FieldGroup title={text.ends}>
      <OptionSelect<RecurrenceEnd>
        value={draft.end}
        label={text.ends}
        options={[
          { value: "never", label: text.endNever },
          { value: "on", label: text.endOn },
          { value: "after", label: text.endAfter },
        ]}
        onChange={(end) => change({ end })}
      />
      {draft.end === "on" && (
        <Input
          type="date"
          min={first}
          value={draft.until}
          aria-label={text.endDate}
          onChange={(event) => change({ until: event.target.value })}
        />
      )}
      {draft.end === "after" && (
        <div className="flex items-center gap-3">
          <Input
            id={countId}
            type="number"
            inputMode="numeric"
            min={1}
            max={999}
            value={draft.remaining}
            onChange={(event) => change({ remaining: event.target.value })}
            className="w-20 shrink-0"
          />
          <Label htmlFor={countId} className="text-sm font-normal text-foreground-secondary">
            {text.endCount}
          </Label>
        </div>
      )}
    </FieldGroup>
  )
}

function Preview({ rule, first }: { rule: Recurrence; first: IsoDate }) {
  const dates = previewDates(first, rule, PREVIEW_COUNT)
  return (
    <div className="flex flex-col gap-0.5 rounded-xl bg-app px-3 py-2 text-sm" aria-live="polite">
      <p className="font-medium">{recurrenceLabel(rule, first)}</p>
      <p className="text-xs text-muted-foreground">
        {dates.length > 1 ? text.nextDates(joinWords(dates.map((date) => formatShortDate(date)))) : text.onlyOnce}
      </p>
    </div>
  )
}

type RecurrenceFormProps = {
  task: Pick<Task, "due" | "recurrence">
  today: IsoDate
  onCancel: () => void
  onSave: (rule: RecurrenceRule) => void
}

function withAnchorOf(task: Pick<Task, "recurrence">, rule: RecurrenceRule): Recurrence {
  const { recurrence } = task
  return recurrence !== null && isSameCadence(recurrence, rule) ? { ...rule, anchorDay: recurrence.anchorDay } : rule
}

function RecurrenceForm({ task, today, onCancel, onSave }: RecurrenceFormProps) {
  const date = task.due ?? today
  const [draft, setDraft] = useState(() => draftFromRule(task.recurrence, date))
  const change: ChangeDraft = (patch) => setDraft((current) => ({ ...current, ...patch }))
  const rule = ruleFromDraft(draft, date)
  const byMonth = draft.unit === "month" || draft.unit === "year"

  const submit = (event: FormEvent) => {
    event.preventDefault()
    event.stopPropagation()
    if (rule !== null) onSave(rule)
  }

  return (
    <form onSubmit={submit} className="flex min-w-0 flex-col gap-4">
      <FrequencyField draft={draft} change={change} />
      {draft.unit === "week" && <WeekdaysField draft={draft} change={change} />}
      {byMonth && <MonthDayField draft={draft} change={change} day={task.recurrence?.anchorDay ?? dayOfMonth(date)} />}
      <EndField draft={draft} change={change} first={date} />
      {rule !== null && <Preview rule={withAnchorOf(task, rule)} first={dueForRule(task, rule, today)} />}
      <DialogFooter className="flex-row justify-end">
        <Button type="button" variant="outline" onClick={onCancel}>
          {text.cancel}
        </Button>
        <Button type="submit" disabled={rule === null}>
          {text.save}
        </Button>
      </DialogFooter>
    </form>
  )
}

type RecurrenceDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  task: Pick<Task, "due" | "recurrence">
  today: IsoDate
  onSave: (rule: RecurrenceRule) => void
}

export function RecurrenceDialog({ open, onOpenChange, task, today, onSave }: RecurrenceDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader className="text-start">
          <DialogTitle>{text.customTitle}</DialogTitle>
          <DialogDescription>{text.customDescription}</DialogDescription>
        </DialogHeader>
        <RecurrenceForm
          task={task}
          today={today}
          onCancel={() => onOpenChange(false)}
          onSave={(rule) => {
            onOpenChange(false)
            onSave(rule)
          }}
        />
      </DialogContent>
    </Dialog>
  )
}
