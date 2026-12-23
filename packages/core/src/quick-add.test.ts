import { describe, expect, test } from "bun:test"
import { parseQuickAdd } from "./quick-add"

const FRIDAY = "2026-10-16"

describe("parseQuickAdd in French", () => {
  test("keeps a plain title", () => {
    expect(parseQuickAdd("  Lire   la doc  ", FRIDAY, "fr")).toEqual({
      title: "Lire la doc",
      due: null,
      dueTime: null,
      priority: 4,
      projectName: null,
      recurrence: null,
      focusDate: null,
    })
  })

  test("reads aujourd'hui with both apostrophes", () => {
    expect(parseQuickAdd("Appeler aujourd'hui", FRIDAY, "fr").due).toBe(FRIDAY)
    expect(parseQuickAdd("Appeler aujourd’hui", FRIDAY, "fr")).toMatchObject({ title: "Appeler", due: FRIDAY })
  })

  test("reads demain and après-demain", () => {
    expect(parseQuickAdd("Payer demain", FRIDAY, "fr")).toMatchObject({ title: "Payer", due: "2026-10-17" })
    expect(parseQuickAdd("Payer après-demain", FRIDAY, "fr")).toMatchObject({ title: "Payer", due: "2026-10-18" })
  })

  test("reads dans N jours", () => {
    expect(parseQuickAdd("Relancer dans 3 jours", FRIDAY, "fr")).toMatchObject({ title: "Relancer", due: "2026-10-19" })
    expect(parseQuickAdd("Relancer dans 1 jour", FRIDAY, "fr").due).toBe("2026-10-17")
  })

  test("reads the next weekday, never today", () => {
    expect(parseQuickAdd("Cours lundi", FRIDAY, "fr").due).toBe("2026-10-19")
    expect(parseQuickAdd("Marché vendredi", FRIDAY, "fr").due).toBe("2026-10-23")
    expect(parseQuickAdd("Marché Samedi", FRIDAY, "fr").due).toBe("2026-10-17")
  })

  test("reads ISO dates", () => {
    expect(parseQuickAdd("Rendu 2026-12-01", FRIDAY, "fr")).toMatchObject({ title: "Rendu", due: "2026-12-01" })
  })

  test("ignores invalid ISO dates", () => {
    expect(parseQuickAdd("Rendu 2026-13-01", FRIDAY, "fr")).toMatchObject({ title: "Rendu 2026-13-01", due: null })
  })

  test("reads day and month in the current or next year", () => {
    expect(parseQuickAdd("Fête 24.12", FRIDAY, "fr")).toMatchObject({ title: "Fête", due: "2026-12-24" })
    expect(parseQuickAdd("Impôts 15/03", FRIDAY, "fr").due).toBe("2027-03-15")
    expect(parseQuickAdd("Rappel 16.10", FRIDAY, "fr").due).toBe(FRIDAY)
  })

  test("reads priorities with p or !", () => {
    expect(parseQuickAdd("Urgent p1", FRIDAY, "fr")).toMatchObject({ title: "Urgent", priority: 1 })
    expect(parseQuickAdd("!2 Important", FRIDAY, "fr")).toMatchObject({ title: "Important", priority: 2 })
    expect(parseQuickAdd("Version P3", FRIDAY, "fr").priority).toBe(3)
    expect(parseQuickAdd("Code p5", FRIDAY, "fr")).toMatchObject({ title: "Code p5", priority: 4 })
    expect(parseQuickAdd("Groupe p12", FRIDAY, "fr").priority).toBe(4)
  })

  test("reads the project name", () => {
    expect(parseQuickAdd("Ampoules #Maison", FRIDAY, "fr")).toMatchObject({ title: "Ampoules", projectName: "Maison" })
    expect(parseQuickAdd("Doc #Projet-été", FRIDAY, "fr").projectName).toBe("Projet-été")
  })

  test("combines every token", () => {
    expect(parseQuickAdd("Préparer le cours demain p1 #Travail", FRIDAY, "fr")).toEqual({
      title: "Préparer le cours",
      due: "2026-10-17",
      dueTime: null,
      priority: 1,
      projectName: "Travail",
      recurrence: null,
      focusDate: null,
    })
  })

  test("reads a daily, weekly, monthly or yearly recurrence starting today", () => {
    expect(parseQuickAdd("Méditer tous les jours", FRIDAY, "fr")).toMatchObject({
      title: "Méditer",
      due: FRIDAY,
      recurrence: { unit: "day", interval: 1 },
    })
    expect(parseQuickAdd("Arroser chaque semaine", FRIDAY, "fr").recurrence).toEqual({ unit: "week", interval: 1 })
    expect(parseQuickAdd("Loyer tous les mois", FRIDAY, "fr").recurrence).toEqual({ unit: "month", interval: 1 })
    expect(parseQuickAdd("Bilan chaque année", FRIDAY, "fr").recurrence).toEqual({ unit: "year", interval: 1 })
    expect(parseQuickAdd("Bilan tous les ans", FRIDAY, "fr").recurrence).toEqual({ unit: "year", interval: 1 })
  })

  test("reads a recurrence with an interval", () => {
    expect(parseQuickAdd("Sport tous les 2 jours", FRIDAY, "fr")).toMatchObject({
      title: "Sport",
      recurrence: { unit: "day", interval: 2 },
    })
    expect(parseQuickAdd("Courses toutes les 3 semaines", FRIDAY, "fr").recurrence).toEqual({
      unit: "week",
      interval: 3,
    })
  })

  test("reads working days", () => {
    expect(parseQuickAdd("Mails tous les jours ouvrés", FRIDAY, "fr")).toMatchObject({
      title: "Mails",
      recurrence: { unit: "weekday", interval: 1 },
    })
    expect(parseQuickAdd("Mails chaque jour ouvrable", FRIDAY, "fr").recurrence).toEqual({
      unit: "weekday",
      interval: 1,
    })
  })

  test("reads a weekday recurrence starting on that weekday", () => {
    expect(parseQuickAdd("Cours chaque lundi", FRIDAY, "fr")).toMatchObject({
      title: "Cours",
      due: "2026-10-19",
      recurrence: { unit: "week", interval: 1 },
    })
    expect(parseQuickAdd("Marché tous les vendredis", FRIDAY, "fr").due).toBe(FRIDAY)
  })

  test("lets an explicit date set the first occurrence", () => {
    expect(parseQuickAdd("Loyer tous les mois 01.11 #Maison", FRIDAY, "fr")).toMatchObject({
      title: "Loyer",
      due: "2026-11-01",
      projectName: "Maison",
      recurrence: { unit: "month", interval: 1 },
    })
  })

  test("uses only the first date token", () => {
    expect(parseQuickAdd("demain ou lundi", FRIDAY, "fr")).toMatchObject({ title: "ou lundi", due: "2026-10-17" })
  })

  test("reads a time in every format", () => {
    expect(parseQuickAdd("Dentiste demain 14h", FRIDAY, "fr")).toMatchObject({
      title: "Dentiste",
      due: "2026-10-17",
      dueTime: "14:00",
    })
    expect(parseQuickAdd("Appel 14h30", FRIDAY, "fr").dueTime).toBe("14:30")
    expect(parseQuickAdd("Appel 14:30", FRIDAY, "fr").dueTime).toBe("14:30")
    expect(parseQuickAdd("Café 9h", FRIDAY, "fr").dueTime).toBe("09:00")
    expect(parseQuickAdd("Café 09:05", FRIDAY, "fr").dueTime).toBe("09:05")
    expect(parseQuickAdd("Café 9H15", FRIDAY, "fr").dueTime).toBe("09:15")
  })

  test("removes an optional à before the time", () => {
    expect(parseQuickAdd("Réunion à 14h lundi", FRIDAY, "fr")).toMatchObject({
      title: "Réunion",
      due: "2026-10-19",
      dueTime: "14:00",
    })
    expect(parseQuickAdd("Réunion a 10h30", FRIDAY, "fr")).toMatchObject({ title: "Réunion", dueTime: "10:30" })
    expect(parseQuickAdd("Voilà 8h", FRIDAY, "fr")).toMatchObject({ title: "Voilà", dueTime: "08:00" })
  })

  test("dates a time without a date today", () => {
    expect(parseQuickAdd("Appeler à 18h", FRIDAY, "fr")).toMatchObject({
      title: "Appeler",
      due: FRIDAY,
      dueTime: "18:00",
    })
  })

  test("keeps the recurrence start for a timed recurrence", () => {
    expect(parseQuickAdd("Cours chaque lundi à 8h", FRIDAY, "fr")).toMatchObject({
      title: "Cours",
      due: "2026-10-19",
      dueTime: "08:00",
      recurrence: { unit: "week", interval: 1 },
    })
  })

  test("keeps an out of range time in the title", () => {
    expect(parseQuickAdd("Film 25h", FRIDAY, "fr")).toMatchObject({ title: "Film 25h", due: null, dueTime: null })
    expect(parseQuickAdd("Film 14h75", FRIDAY, "fr")).toMatchObject({ title: "Film 14h75", dueTime: null })
    expect(parseQuickAdd("Film 24:00", FRIDAY, "fr").dueTime).toBeNull()
  })

  test("reads a time only as a whole word", () => {
    expect(parseQuickAdd("Dormir 14heures", FRIDAY, "fr")).toMatchObject({ title: "Dormir 14heures", dueTime: null })
    expect(parseQuickAdd("Lire 14 pages", FRIDAY, "fr")).toMatchObject({ title: "Lire 14 pages", dueTime: null })
    expect(parseQuickAdd("Code a14h", FRIDAY, "fr").dueTime).toBeNull()
    expect(parseQuickAdd("Score 114h", FRIDAY, "fr").dueTime).toBeNull()
  })

  test("uses only the first valid time", () => {
    expect(parseQuickAdd("Train 9h ou 10h", FRIDAY, "fr")).toMatchObject({ title: "Train ou 10h", dueTime: "09:00" })
    expect(parseQuickAdd("Train 25h ou 10h", FRIDAY, "fr")).toMatchObject({ title: "Train 25h ou", dueTime: "10:00" })
  })

  test("puts the task in focus today with @focus or !focus", () => {
    expect(parseQuickAdd("Rédiger le rapport @focus", FRIDAY, "fr")).toMatchObject({
      title: "Rédiger le rapport",
      focusDate: FRIDAY,
    })
    expect(parseQuickAdd("!focus Rédiger le rapport p1", FRIDAY, "fr")).toMatchObject({
      title: "Rédiger le rapport",
      priority: 1,
      focusDate: FRIDAY,
    })
  })

  test("keeps focus inside a word", () => {
    expect(parseQuickAdd("Lire refocus", FRIDAY, "fr")).toMatchObject({ title: "Lire refocus", focusDate: null })
  })

  test("returns an empty title when only tokens remain", () => {
    expect(parseQuickAdd("demain p1", FRIDAY, "fr").title).toBe("")
  })

  test("starts working days on a working day", () => {
    const start = (input: string, today: string) => parseQuickAdd(input, today, "fr").due
    expect(start("Mails tous les jours ouvrés", FRIDAY)).toBe(FRIDAY)
    expect(start("Mails tous les jours ouvrés", "2026-10-17")).toBe("2026-10-19")
    expect(start("Mails chaque jour ouvrable", "2026-10-18")).toBe("2026-10-19")
    expect(start("Mails tous les jours ouvrés 24.10", "2026-10-17")).toBe("2026-10-24")
    expect(start("Mails tous les jours", "2026-10-17")).toBe("2026-10-17")
  })

  test("reads 29 February outside a leap year", () => {
    expect(parseQuickAdd("Anniversaire 29/02", FRIDAY, "fr")).toMatchObject({
      title: "Anniversaire",
      due: "2028-02-29",
    })
    expect(parseQuickAdd("Anniversaire 31/02", FRIDAY, "fr")).toMatchObject({ title: "Anniversaire 31/02", due: null })
  })

  test("keeps URLs intact", () => {
    for (const url of [
      "https://site.com/page#intro",
      "https://site.com/2026-01-02/",
      "https://site.com/a/14h30/lundi",
      "http://localhost:14:30/demain",
      "https://site.com/?q=$&x=#Maison",
      "www.site.com/24.12/#intro",
      "site.com/2026-01-02/#intro",
    ]) {
      expect(parseQuickAdd(`Lire ${url}`, FRIDAY, "fr")).toMatchObject({
        title: `Lire ${url}`,
        due: null,
        dueTime: null,
        projectName: null,
      })
    }
  })

  test("reads the tokens around URLs", () => {
    expect(
      parseQuickAdd("Lire https://a.com/#x demain 14h https://b.com/2026-01-02 p1 #Maison", FRIDAY, "fr"),
    ).toMatchObject({
      title: "Lire https://a.com/#x https://b.com/2026-01-02",
      due: "2026-10-17",
      dueTime: "14:00",
      priority: 1,
      projectName: "Maison",
    })
  })

  test("reads a project only at the start of a word", () => {
    expect(parseQuickAdd("Corriger bug#42", FRIDAY, "fr")).toMatchObject({
      title: "Corriger bug#42",
      projectName: null,
    })
    expect(parseQuickAdd("Apprendre C# #Travail", FRIDAY, "fr")).toMatchObject({
      title: "Apprendre C#",
      projectName: "Travail",
    })
    expect(parseQuickAdd("#Maison Ampoules", FRIDAY, "fr")).toMatchObject({ title: "Ampoules", projectName: "Maison" })
    expect(parseQuickAdd("Ampoules (#Maison)", FRIDAY, "fr").projectName).toBe("Maison")
  })

  test("removes the priority it reads, not a longer word", () => {
    expect(parseQuickAdd("Groupe p12 p1", FRIDAY, "fr")).toMatchObject({ title: "Groupe p12", priority: 1 })
  })
})

describe("parseQuickAdd in English", () => {
  const parse = (input: string) => parseQuickAdd(input, FRIDAY, "en")

  test("reads today, tomorrow and the day after tomorrow", () => {
    expect(parse("Call today")).toMatchObject({ title: "Call", due: FRIDAY })
    expect(parse("Pay tomorrow")).toMatchObject({ title: "Pay", due: "2026-10-17" })
    expect(parse("Pay the day after tomorrow")).toMatchObject({ title: "Pay", due: "2026-10-18" })
  })

  test("reads in N days", () => {
    expect(parse("Follow up in 3 days")).toMatchObject({ title: "Follow up", due: "2026-10-19" })
    expect(parse("Follow up in 1 day").due).toBe("2026-10-17")
  })

  test("reads the next weekday with an optional on or next", () => {
    expect(parse("Class monday").due).toBe("2026-10-19")
    expect(parse("Market on Friday")).toMatchObject({ title: "Market", due: "2026-10-23" })
    expect(parse("Market next saturday")).toMatchObject({ title: "Market", due: "2026-10-17" })
  })

  test("reads month names before or after the day", () => {
    expect(parse("Party december 24")).toMatchObject({ title: "Party", due: "2026-12-24" })
    expect(parse("Taxes Mar 15th").due).toBe("2027-03-15")
    expect(parse("Party on 24 Dec")).toMatchObject({ title: "Party", due: "2026-12-24" })
    expect(parse("Party 1st of november").due).toBe("2026-11-01")
  })

  test("keeps a month name without a day in the title", () => {
    expect(parse("Ask if we may go")).toMatchObject({ title: "Ask if we may go", due: null })
  })

  test("keeps numeric day and month in the title", () => {
    expect(parse("Party 24.12")).toMatchObject({ title: "Party 24.12", due: null })
  })

  test("reads ISO dates", () => {
    expect(parse("Report 2026-12-01")).toMatchObject({ title: "Report", due: "2026-12-01" })
  })

  test("reads 12-hour and 24-hour times", () => {
    expect(parse("Dentist tomorrow at 2pm")).toMatchObject({
      title: "Dentist",
      due: "2026-10-17",
      dueTime: "14:00",
    })
    expect(parse("Call 2:30 pm").dueTime).toBe("14:30")
    expect(parse("Coffee 9am").dueTime).toBe("09:00")
    expect(parse("Coffee at 12am").dueTime).toBe("00:00")
    expect(parse("Lunch 12pm").dueTime).toBe("12:00")
    expect(parse("Meeting at 14:00")).toMatchObject({ title: "Meeting", due: FRIDAY, dueTime: "14:00" })
  })

  test("keeps an invalid time in the title", () => {
    expect(parse("Movie 13pm")).toMatchObject({ title: "Movie 13pm", dueTime: null })
    expect(parse("Movie 24:00").dueTime).toBeNull()
    expect(parse("Read 14 pages")).toMatchObject({ title: "Read 14 pages", dueTime: null })
  })

  test("ignores the French syntax", () => {
    expect(parse("Payer demain 14h")).toMatchObject({ title: "Payer demain 14h", due: null, dueTime: null })
  })

  test("reads recurrences", () => {
    expect(parse("Meditate every day")).toMatchObject({
      title: "Meditate",
      due: FRIDAY,
      recurrence: { unit: "day", interval: 1 },
    })
    expect(parse("Water every week").recurrence).toEqual({ unit: "week", interval: 1 })
    expect(parse("Rent every month").recurrence).toEqual({ unit: "month", interval: 1 })
    expect(parse("Review every year").recurrence).toEqual({ unit: "year", interval: 1 })
    expect(parse("Sport every 2 days").recurrence).toEqual({ unit: "day", interval: 2 })
    expect(parse("Groceries every 3 weeks").recurrence).toEqual({ unit: "week", interval: 3 })
    expect(parse("Email every weekday").recurrence).toEqual({ unit: "weekday", interval: 1 })
    expect(parse("Email every business day").recurrence).toEqual({ unit: "weekday", interval: 1 })
  })

  test("reads a weekday recurrence starting on that weekday", () => {
    expect(parse("Class every monday at 8am")).toMatchObject({
      title: "Class",
      due: "2026-10-19",
      dueTime: "08:00",
      recurrence: { unit: "week", interval: 1 },
    })
    expect(parse("Market every Friday").due).toBe(FRIDAY)
  })

  test("starts weekdays on a working day", () => {
    expect(parse("Email every weekday").due).toBe(FRIDAY)
    expect(parseQuickAdd("Email every weekday", "2026-10-17", "en").due).toBe("2026-10-19")
    expect(parseQuickAdd("Email every business day", "2026-10-18", "en").due).toBe("2026-10-19")
    expect(parseQuickAdd("Email every weekday 2026-10-24", "2026-10-17", "en").due).toBe("2026-10-24")
  })

  test("reads 29 February outside a leap year", () => {
    expect(parse("Birthday feb 29")).toMatchObject({ title: "Birthday", due: "2028-02-29" })
    expect(parse("Birthday 31 feb")).toMatchObject({ title: "Birthday 31 feb", due: null })
  })

  test("keeps URLs intact and reads the tokens around them", () => {
    expect(parse("Read https://site.com/today/2pm/2026-01-02#intro")).toMatchObject({
      title: "Read https://site.com/today/2pm/2026-01-02#intro",
      due: null,
      dueTime: null,
      projectName: null,
    })
    expect(parse("Read https://site.com/page#intro tomorrow at 2pm p2 #Work")).toMatchObject({
      title: "Read https://site.com/page#intro",
      due: "2026-10-17",
      dueTime: "14:00",
      priority: 2,
      projectName: "Work",
    })
  })

  test("reads a project only at the start of a word", () => {
    expect(parse("Fix bug#42 in C#")).toMatchObject({ title: "Fix bug#42 in C#", projectName: null })
  })

  test("keeps the language-neutral markers", () => {
    expect(parse("Prepare the class tomorrow p1 #Work !focus")).toEqual({
      title: "Prepare the class",
      due: "2026-10-17",
      dueTime: null,
      priority: 1,
      projectName: "Work",
      recurrence: null,
      focusDate: FRIDAY,
    })
  })
})
