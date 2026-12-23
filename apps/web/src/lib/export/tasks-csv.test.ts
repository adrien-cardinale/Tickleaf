import { describe, expect, test } from "bun:test"
import type { Member, Project, Task } from "@tickleaf/core"
import { tasksToCsv } from "./tasks-csv"

const project: Project = {
  id: "p1",
  name: "Maison",
  color: "gray",
  parentId: null,
  position: 0,
  archivedAt: null,
  spaceId: null,
  source: null,
  createdAt: "2026-10-01T08:00:00.000Z",
  updatedAt: "2026-10-01T08:00:00.000Z",
}

function task(overrides: Partial<Task>): Task {
  return {
    id: "t1",
    title: "Tâche",
    description: "",
    due: null,
    dueTime: null,
    dueTimeZone: null,
    reminderAt: null,
    recurrence: null,
    place: null,
    priority: 4,
    projectId: null,
    sectionId: null,
    parentId: null,
    position: 0,
    completedAt: null,
    focusDate: null,
    labels: [],
    links: [],
    assigneeId: null,
    spaceId: null,
    source: null,
    createdAt: "2026-10-02T08:00:00.000Z",
    updatedAt: "2026-10-02T08:00:00.000Z",
    ...overrides,
  }
}

describe("export CSV des tâches", () => {
  test("commence par le BOM et l'en-tête", () => {
    const [header] = tasksToCsv([], []).split("\r\n")
    expect(header).toBe(
      "﻿Titre;Description;Projet;Tâche parente;Échéance;Heure;Répétition;Lieu;Priorité;Focus;Statut;Terminée le;Créée le;Étiquettes;Liens;Assignée à",
    )
  })

  test("écrit une ligne par tâche, triée par création", () => {
    const later = task({ id: "t2", title: "Après", createdAt: "2026-10-03T08:00:00.000Z" })
    const done = task({
      title: "Payer",
      projectId: "p1",
      due: "2026-10-05",
      dueTime: "14:30",
      reminderAt: null,
      recurrence: { unit: "week", interval: 2 },
      place: { latitude: 46.5197, longitude: 6.6323, radius: 100, label: "Bureau" },
      priority: 1,
      completedAt: "2026-10-04T08:00:00.000Z",
    })
    const lines = tasksToCsv([later, done], [project]).split("\r\n")
    expect(lines[1]).toBe(
      "Payer;;Maison;;2026-10-05;14:30;Toutes les 2 semaines;Bureau;P1;;Terminée;2026-10-04T08:00:00.000Z;2026-10-02T08:00:00.000Z;;;",
    )
    expect(lines[2]).toBe("Après;;Boîte de réception;;;;;;P4;;Ouverte;;2026-10-03T08:00:00.000Z;;;")
  })

  test("écrit l’heure dans le fuseau de l’appareil", () => {
    const zoned = task({ due: "2026-10-05", dueTime: "14:30", dueTimeZone: "Asia/Kolkata" })
    const instant = new Date("2026-10-05T09:00:00.000Z")
    const local = `${String(instant.getHours()).padStart(2, "0")}:${String(instant.getMinutes()).padStart(2, "0")}`
    const [, line] = tasksToCsv([zoned], []).split("\r\n")
    expect(line?.split(";")[5]).toBe(local)
  })

  test("écrit la date de focus", () => {
    const [, line] = tasksToCsv([task({ focusDate: "2026-10-05" })], []).split("\r\n")
    expect(line?.split(";")[9]).toBe("2026-10-05")
  })

  test("indique le titre de la tâche parente d'une sous-tâche", () => {
    const parent = task({ id: "parent", title: "Déménager" })
    const subtask = task({ id: "sub", title: "Cartons", parentId: "parent", createdAt: "2026-10-03T08:00:00.000Z" })
    const lines = tasksToCsv([parent, subtask], []).split("\r\n")
    expect(lines[2]).toBe("Cartons;;Boîte de réception;Déménager;;;;;P4;;Ouverte;;2026-10-03T08:00:00.000Z;;;")
  })

  test("écrit les coordonnées d'un lieu sans nom", () => {
    const placed = task({ place: { latitude: 46.5197, longitude: 6.6323, radius: 100, label: "" } })
    const [, line] = tasksToCsv([placed], []).split("\r\n")
    expect(line).toBe("Tâche;;Boîte de réception;;;;;46.5197,6.6323;P4;;Ouverte;;2026-10-02T08:00:00.000Z;;;")
  })

  test("met entre guillemets les cellules avec séparateur, guillemet ou saut de ligne", () => {
    const csv = tasksToCsv([task({ title: 'Dire "oui"; vite', description: "a\nb" })], [])
    expect(csv).toContain('"Dire ""oui""; vite";"a\nb";')
  })

  test("ne laisse aucune cellule devenir une formule", () => {
    const member: Member = {
      id: "m1",
      spaceId: "s1",
      name: "@Léa",
      color: "teal",
      publicKey: "k",
      createdAt: "2026-10-01T08:00:00.000Z",
      updatedAt: "2026-10-01T08:00:00.000Z",
    }
    const hostile = task({
      title: '=HYPERLINK("https://pirate.example";"Facture")',
      description: "\t=1+1",
      projectId: "p1",
      labels: ["+cmd|' /C calc'!A0"],
      assigneeId: "m1",
    })
    const csv = tasksToCsv([hostile], [{ ...project, name: "-2+3" }], [member])
    expect(csv).toContain(`"'=HYPERLINK(""https://pirate.example"";""Facture"")";'\t=1+1;'-2+3;`)
    expect(csv).toContain(`;'+cmd|' /C calc'!A0;;'@Léa`)
  })

  test("laisse tels quels un nombre et des coordonnées négatives", () => {
    const placed = task({ title: "-12.5", place: { latitude: -33.8688, longitude: -70.6693, radius: 100, label: "" } })
    const cells = tasksToCsv([placed], []).split("\r\n")[1]?.split(";")
    expect([cells?.[0], cells?.[7]]).toEqual(["-12.5", "-33.8688,-70.6693"])
  })

  test("écrit les étiquettes, les liens et la personne assignée", () => {
    const member: Member = {
      id: "m1",
      spaceId: "s1",
      name: "Léa",
      color: "teal",
      publicKey: "k",
      createdAt: "2026-10-01T08:00:00.000Z",
      updatedAt: "2026-10-01T08:00:00.000Z",
    }
    const shared = task({
      labels: ["Maison", "Travaux"],
      links: [{ url: "https://site.ch/devis", title: "Devis", app: "" }],
      assigneeId: "m1",
    })
    const [, line] = tasksToCsv([shared], [], [member]).split("\r\n")
    expect(line?.split(";").slice(-3)).toEqual(["Maison, Travaux", "https://site.ch/devis", "Léa"])
  })

  test("écrit la règle de répétition en entier", () => {
    const recurrence: Task["recurrence"] = { unit: "week", interval: 1, weekdays: [1, 4], until: "2027-03-03" }
    const [, line] = tasksToCsv([task({ recurrence, due: "2026-10-05" })], []).split("\r\n")
    expect(line?.split(";")[6]).toBe("Chaque lundi et jeudi, jusqu’au 3 mars 2027")
  })
})
