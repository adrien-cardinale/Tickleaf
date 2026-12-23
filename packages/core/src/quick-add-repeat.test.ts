import { describe, expect, test } from "bun:test"
import { parseQuickAdd } from "./quick-add"
import type { Recurrence } from "./recurrence"
import type { Language } from "./types"

const FRIDAY = "2026-10-16"

type Expected = [input: string, recurrence: Recurrence, due: string]

const mondayAndThursday: Recurrence = { unit: "week", interval: 1, weekdays: [1, 4] }
const lastFriday: Recurrence = { unit: "month", interval: 1, nth: { index: -1, weekdays: [5] } }
const firstMonday: Recurrence = { unit: "month", interval: 1, nth: { index: 1, weekdays: [1] } }
const lastWorkday: Recurrence = { unit: "month", interval: 1, nth: { index: -1, weekdays: [1, 2, 3, 4, 5] } }
const lastDay: Recurrence = { unit: "month", interval: 1, nth: { index: -1, weekdays: [0, 1, 2, 3, 4, 5, 6] } }
const weekend: Recurrence = { unit: "week", interval: 1, weekdays: [0, 6] }
const monthly: Recurrence = { unit: "month", interval: 1 }
const yearly: Recurrence = { unit: "year", interval: 1 }

const french: Expected[] = [
  ["chaque lundi et jeudi", mondayAndThursday, "2026-10-19"],
  ["tous les lundis et jeudis", mondayAndThursday, "2026-10-19"],
  ["tous les lundis et tous les jeudis", mondayAndThursday, "2026-10-19"],
  ["les lundis et jeudis", mondayAndThursday, "2026-10-19"],
  ["chaque lun. et jeu", mondayAndThursday, "2026-10-19"],
  ["chaque lundi, mercredi et vendredi", { unit: "week", interval: 1, weekdays: [1, 3, 5] }, FRIDAY],
  ["toutes les 2 semaines le lundi et le jeudi", { ...mondayAndThursday, interval: 2 }, "2026-10-19"],
  ["une semaine sur deux, le lundi et le jeudi", { ...mondayAndThursday, interval: 2 }, "2026-10-19"],
  ["chaque lundi", { unit: "week", interval: 1, weekdays: [1] }, "2026-10-19"],
  ["un lundi sur deux", { unit: "week", interval: 2, weekdays: [1] }, "2026-10-19"],
  ["un jour sur deux", { unit: "day", interval: 2 }, FRIDAY],
  ["toutes les deux semaines", { unit: "week", interval: 2 }, FRIDAY],
  ["chaque week-end", weekend, "2026-10-17"],
  ["tous les weekends", weekend, "2026-10-17"],
  ["chaque dernier vendredi", lastFriday, "2026-10-30"],
  ["chaque dernier vendredi du mois", lastFriday, "2026-10-30"],
  ["le dernier vendredi de chaque mois", lastFriday, "2026-10-30"],
  ["tous les derniers vendredis du mois", lastFriday, "2026-10-30"],
  ["tous les mois, le dernier vendredi", lastFriday, "2026-10-30"],
  ["le premier lundi de chaque mois", firstMonday, "2026-11-02"],
  ["tous les 3 mois le premier lundi", { ...firstMonday, interval: 3 }, "2026-11-02"],
  ["chaque trimestre", { unit: "month", interval: 3 }, FRIDAY],
  ["chaque dernier jour ouvré", lastWorkday, "2026-10-30"],
  ["le dernier jour de chaque mois", lastDay, "2026-10-31"],
  ["chaque 1er du mois", monthly, "2026-11-01"],
  ["le 20 de chaque mois", monthly, "2026-10-20"],
  ["tous les mois le 15", monthly, "2026-11-15"],
  ["tous les 15 jours", { unit: "day", interval: 15 }, FRIDAY],
  ["chaque 3 mars", yearly, "2027-03-03"],
  ["chaque année le 3 mars", yearly, "2027-03-03"],
  ["le premier lundi de chaque septembre", { ...firstMonday, unit: "year" }, "2027-09-06"],
  ["chaque année le premier lundi de septembre", { ...firstMonday, unit: "year" }, "2027-09-06"],
  ["tous les jours jusqu’au 3 mars", { unit: "day", interval: 1, until: "2027-03-03" }, FRIDAY],
  ["chaque lundi et jeudi jusqu'au 03.03.2028", { ...mondayAndThursday, until: "2028-03-03" }, "2026-10-19"],
  ["chaque jour jusqu’à vendredi", { unit: "day", interval: 1, until: "2026-10-23" }, FRIDAY],
  ["chaque jour pendant 3 semaines", { unit: "day", interval: 1, until: "2026-11-05" }, FRIDAY],
  ["chaque lundi pour 6 fois", { unit: "week", interval: 1, weekdays: [1], remaining: 6 }, "2026-10-19"],
  ["chaque lundi et jeudi à partir du 3 novembre", mondayAndThursday, "2026-11-05"],
]

const english: Expected[] = [
  ["every monday and thursday", mondayAndThursday, "2026-10-19"],
  ["each monday and thursday", mondayAndThursday, "2026-10-19"],
  ["every Mon & Thu", mondayAndThursday, "2026-10-19"],
  ["on mondays and thursdays", mondayAndThursday, "2026-10-19"],
  ["every monday, wednesday, and friday", { unit: "week", interval: 1, weekdays: [1, 3, 5] }, FRIDAY],
  ["every 2 weeks on monday and thursday", { ...mondayAndThursday, interval: 2 }, "2026-10-19"],
  ["every other week on monday and thursday", { ...mondayAndThursday, interval: 2 }, "2026-10-19"],
  ["every friday", { unit: "week", interval: 1, weekdays: [5] }, FRIDAY],
  ["every other monday", { unit: "week", interval: 2, weekdays: [1] }, "2026-10-19"],
  ["every other day", { unit: "day", interval: 2 }, FRIDAY],
  ["every two weeks", { unit: "week", interval: 2 }, FRIDAY],
  ["every second month", { unit: "month", interval: 2 }, FRIDAY],
  ["every weekend", weekend, "2026-10-17"],
  ["every last friday", lastFriday, "2026-10-30"],
  ["every last friday of the month", lastFriday, "2026-10-30"],
  ["on the last friday of every month", lastFriday, "2026-10-30"],
  ["every month on the last friday", lastFriday, "2026-10-30"],
  ["every first monday", firstMonday, "2026-11-02"],
  ["every 3 months on the first monday", { ...firstMonday, interval: 3 }, "2026-11-02"],
  ["every quarter", { unit: "month", interval: 3 }, FRIDAY],
  ["every last business day", lastWorkday, "2026-10-30"],
  ["every last weekday of the month", lastWorkday, "2026-10-30"],
  ["the last day of each month", lastDay, "2026-10-31"],
  ["every 15th", monthly, "2026-11-15"],
  ["every month on the 20th", monthly, "2026-10-20"],
  ["the 1st of every month", monthly, "2026-11-01"],
  ["every 3rd day", { unit: "day", interval: 3 }, FRIDAY],
  ["every march 3", yearly, "2027-03-03"],
  ["every 3rd of march", yearly, "2027-03-03"],
  ["every year on march 3", yearly, "2027-03-03"],
  ["every first monday of september", { ...firstMonday, unit: "year" }, "2027-09-06"],
  ["every year on the first monday of september", { ...firstMonday, unit: "year" }, "2027-09-06"],
  ["every day until 3 march", { unit: "day", interval: 1, until: "2027-03-03" }, FRIDAY],
  ["every monday and thursday until march 3rd, 2028", { ...mondayAndThursday, until: "2028-03-03" }, "2026-10-19"],
  ["every day until next friday", { unit: "day", interval: 1, until: "2026-10-23" }, FRIDAY],
  ["every day for 3 weeks", { unit: "day", interval: 1, until: "2026-11-05" }, FRIDAY],
  ["every monday for 6 times", { unit: "week", interval: 1, weekdays: [1], remaining: 6 }, "2026-10-19"],
  ["every monday and thursday starting november 3", mondayAndThursday, "2026-11-05"],
]

function checkAll(cases: readonly Expected[], language: Language) {
  for (const [input, recurrence, due] of cases) {
    expect({ input, ...parseQuickAdd(`Sport ${input} p1`, FRIDAY, language) }).toEqual({
      input,
      title: "Sport",
      due,
      dueTime: null,
      priority: 1,
      projectName: null,
      recurrence,
      focusDate: null,
    })
  }
}

describe("répétitions dans l’ajout rapide", () => {
  test("lit les formes françaises", () => checkAll(french, "fr"))

  test("lit les formes anglaises", () => checkAll(english, "en"))

  test("garde le 31 après un mois court", () => {
    expect(parseQuickAdd("Loyer le 31 de chaque mois", "2026-11-05", "fr")).toMatchObject({
      due: "2026-11-30",
      recurrence: { ...monthly, anchorDay: 31 },
    })
    expect(parseQuickAdd("Rent every 31st", "2026-11-05", "en").recurrence).toEqual({ ...monthly, anchorDay: 31 })
  })

  test("se combine avec une heure et une étiquette", () => {
    expect(parseQuickAdd("Piscine chaque lundi et jeudi à 18h jusqu’au 3 mars @sport", FRIDAY, "fr")).toMatchObject({
      title: "Piscine",
      due: "2026-10-19",
      dueTime: "18:00",
      labels: ["sport"],
      recurrence: { ...mondayAndThursday, until: "2027-03-03" },
    })
    expect(parseQuickAdd("Pool every monday and thursday at 6pm until 3 march", FRIDAY, "en")).toMatchObject({
      title: "Pool",
      dueTime: "18:00",
      recurrence: { ...mondayAndThursday, until: "2027-03-03" },
    })
  })

  test("garde le mot qui suit une liste de jours", () => {
    expect(parseQuickAdd("every monday and pay the rent", FRIDAY, "en")).toMatchObject({
      title: "and pay the rent",
      recurrence: { unit: "week", interval: 1 },
    })
    expect(parseQuickAdd("Sport chaque mardi et marcher", FRIDAY, "fr").title).toBe("Sport et marcher")
  })

  test("laisse « jusqu’au » et « pendant » sans répétition", () => {
    expect(parseQuickAdd("Rester jusqu’à lundi", FRIDAY, "fr")).toMatchObject({
      title: "Rester jusqu’à",
      due: "2026-10-19",
      recurrence: null,
    })
    expect(parseQuickAdd("Rent the car for 3 weeks", FRIDAY, "en")).toMatchObject({
      title: "Rent the car for 3 weeks",
      due: null,
    })
    expect(parseQuickAdd("Méditer chaque jour pendant 10 minutes", FRIDAY, "fr").title).toBe(
      "Méditer pendant 10 minutes",
    )
  })

  test("ignore un intervalle nul ou un jour impossible", () => {
    expect(parseQuickAdd("Sport tous les 0 jours", FRIDAY, "fr")).toMatchObject({ recurrence: null, due: null })
    expect(parseQuickAdd("Sport every 32nd", FRIDAY, "en")).toMatchObject({
      title: "Sport every 32nd",
      recurrence: null,
    })
  })
})

describe("mois en toutes lettres et années", () => {
  test("lit le jour, le mois et l’année", () => {
    expect(parseQuickAdd("Fête le 3 mars", FRIDAY, "fr")).toMatchObject({ title: "Fête", due: "2027-03-03" })
    expect(parseQuickAdd("Fête 1er août 2028", FRIDAY, "fr")).toMatchObject({ title: "Fête", due: "2028-08-01" })
    expect(parseQuickAdd("Fête 24.12.2027", FRIDAY, "fr")).toMatchObject({ title: "Fête", due: "2027-12-24" })
    expect(parseQuickAdd("Party march 3, 2028", FRIDAY, "en")).toMatchObject({ title: "Party", due: "2028-03-03" })
  })
})

describe("étiquettes dans l’ajout rapide", () => {
  const labelsOf = (input: string) => parseQuickAdd(input, FRIDAY, "fr").labels

  test("lit plusieurs étiquettes et les retire du titre", () => {
    expect(parseQuickAdd('Peindre @maison @"Travaux d’été" demain', FRIDAY, "fr")).toMatchObject({
      title: "Peindre",
      due: "2026-10-17",
      labels: ["maison", "Travaux d’été"],
    })
  })

  test("ne garde qu’une fois une étiquette répétée", () => {
    expect(labelsOf("Peindre @maison @Maison")).toEqual(["maison"])
  })

  test("lit un mot entier dans les écritures à signes voyelles et à liant", () => {
    expect(parseQuickAdd("दूध #प्रोजेक्ट @लेबल", FRIDAY, "hi")).toMatchObject({
      title: "दूध",
      projectName: "प्रोजेक्ट",
      labels: ["लेबल"],
    })
    expect(parseQuickAdd("شیر @خرید\u200cها", FRIDAY, "fa")).toMatchObject({ title: "شیر", labels: ["خرید\u200cها"] })
  })

  test("ne lit ni une adresse, ni une heure, ni @focus", () => {
    expect(parseQuickAdd("Écrire à lea@site.ch", FRIDAY, "fr")).toMatchObject({ title: "Écrire à lea@site.ch" })
    expect(labelsOf("Écrire à lea@site.ch")).toBeUndefined()
    expect(labelsOf("Voir @lea.dupont")).toBeUndefined()
    expect(labelsOf("Réunion @14h")).toBeUndefined()
    expect(parseQuickAdd("Rapport @focus", FRIDAY, "fr")).toMatchObject({ title: "Rapport", focusDate: FRIDAY })
  })

  test("ne lit pas de date dans une étiquette", () => {
    expect(parseQuickAdd("Courses @lundi", FRIDAY, "fr")).toMatchObject({ due: null, labels: ["lundi"] })
  })
})
