import { fr } from "@/lib/i18n/fr"
import type { FieldCount, ImportReport, SourceObject } from "@/lib/import/report"

const OBJECTS: readonly [SourceObject, string][] = [
  ["list", "Listes"],
  ["task", "Tâches"],
  ["step", "Étapes"],
  ["link", "Liens"],
  ["file", "Fichiers"],
]

const FIELD_NAMES: Record<string, string> = {
  "list.displayName": "Nom",
  "list.isOwner": "Qui l’a créée",
  "list.isShared": "Partagée ou non",
  "list.wellknownListName": "Liste de départ, courriels marqués",
  "task.title": "Titre",
  "task.body": "Note",
  "task.status": "État",
  "task.completedDateTime": "Date d’achèvement",
  "task.importance": "Importance",
  "task.dueDateTime": "Échéance",
  "task.reminderDateTime": "Rappel",
  "task.isReminderOn": "Rappel activé ou non",
  "task.recurrence": "Répétition",
  "task.categories": "Catégories",
  "task.startDateTime": "Date de début",
  "task.createdDateTime": "Date de création",
  "task.lastModifiedDateTime": "Date de modification",
  "task.bodyLastModifiedDateTime": "Date de modification de la note",
  "step.displayName": "Texte",
  "step.isChecked": "Cochée ou non",
  "step.checkedDateTime": "Date de coche",
  "step.createdDateTime": "Date de création",
  "link.webUrl": "Adresse",
  "link.displayName": "Titre",
  "link.applicationName": "Application d’origine",
  "file.contentBytes": "Contenu",
  "file.name": "Nom",
  "file.contentType": "Type",
  "file.size": "Taille",
  "file.lastModifiedDateTime": "Date de modification",
}

function element<Tag extends keyof HTMLElementTagNameMap>(tag: Tag, text = "", className = "") {
  const created = document.createElement(tag)
  created.textContent = text
  if (className) created.className = className
  return created
}

function reasonsFor({ issues }: ImportReport, { object, field }: FieldCount): string {
  const own = issues.filter((issue) => issue.object === object && issue.field === field)
  return [...new Set(own.map(({ reason }) => fr.import.reasons[reason]))].join(" ")
}

function rowFor(report: ImportReport, count: FieldCount): HTMLTableRowElement {
  const row = element("tr")
  const name = element("th", FIELD_NAMES[`${count.object}.${count.field}`] ?? count.field)
  name.scope = "row"
  const numbers = [count.moved, count.converted, count.lost].map((value, index) =>
    element("td", value === 0 ? "" : String(value), index > 0 && value > 0 ? "noted" : ""),
  )
  row.append(name, ...numbers, element("td", reasonsFor(report, count), "why"))
  return row
}

function groupFor(report: ImportReport, object: SourceObject, title: string): HTMLElement | null {
  const counts = report.fields.filter((count) => count.object === object)
  if (counts.length === 0) return null
  const group = element("tbody")
  const heading = element("th", title, "group")
  heading.colSpan = 5
  heading.scope = "rowgroup"
  const headingRow = element("tr")
  headingRow.append(heading)
  group.append(headingRow, ...counts.map((count) => rowFor(report, count)))
  return group
}

function totals({ lists, tasks, steps, files }: ImportReport): HTMLElement {
  const figures: [number, string][] = [
    [lists.read, "listes"],
    [tasks.read, "tâches"],
    [steps.read, "étapes"],
    [files.read, files.read > 1 ? "fichiers" : "fichier"],
  ]
  const list = element("ul", "", "figures")
  list.append(
    ...figures.map(([value, label]) => {
      const item = element("li", ` ${label}`)
      item.prepend(element("strong", String(value)))
      return item
    }),
  )
  return list
}

/** Everything here comes from the report of the import: no figure is written by hand. */
export function showImportTable(target: HTMLElement, report: ImportReport): void {
  const table = element("table")
  const head = element("thead")
  const titles = element("tr")
  titles.append(...["Information", "Repris", "Adapté", "Non repris", "Pourquoi"].map((title) => element("th", title)))
  head.append(titles)
  const groups = OBJECTS.map(([object, title]) => groupFor(report, object, title)).filter((group) => group !== null)
  table.append(head, ...groups)
  const scroller = element("div", "", "table")
  scroller.append(table)

  const never = element("div", "", "never")
  const subjects = element("ul")
  subjects.append(...report.notShared.map((subject) => element("li", fr.import.notShared[subject])))
  never.append(element("h3", "Ce que Microsoft ne donne à aucune application"), subjects)

  target.replaceChildren(totals(report), scroller, never)
}
