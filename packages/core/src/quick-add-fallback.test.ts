import { describe, expect, test } from "bun:test"
import { parseQuickAdd } from "./quick-add"
import type { Language } from "./types"

const FRIDAY = "2026-10-16"

function parse(input: string, language: Language = "de") {
  return parseQuickAdd(input, FRIDAY, language)
}

describe("saisie rapide dans une langue sans vocabulaire propre", () => {
  test("lit les dates ISO, les heures, les priorités et les projets", () => {
    expect(parse("Miete zahlen 2026-12-01 14:30 p1 #Zuhause")).toMatchObject({
      title: "Miete zahlen",
      due: "2026-12-01",
      dueTime: "14:30",
      priority: 1,
      projectName: "Zuhause",
    })
  })

  test("lit les mots anglais complets", () => {
    expect(parse("Müll tomorrow")).toMatchObject({ title: "Müll", due: "2026-10-17" })
    expect(parse("Sport on monday at 2pm")).toMatchObject({ title: "Sport", due: "2026-10-19", dueTime: "14:00" })
    expect(parse("شراء الخبز every monday", "ar")).toMatchObject({
      title: "شراء الخبز",
      due: "2026-10-19",
      recurrence: { unit: "week", interval: 1 },
    })
    expect(parse("Urlaub 5 august").due).toBe("2027-08-05")
  })

  test("lit le jour et le mois dans l’ordre de la langue", () => {
    expect(parse("Geschenke 24.12.")).toMatchObject({ title: "Geschenke", due: "2026-12-24" })
    expect(parse("Regalos 24/12", "es").due).toBe("2026-12-24")
    expect(parse("買い物 12/24", "ja").due).toBe("2026-12-24")
    expect(parse("Ajándék 12. 24.", "hu").due).toBe("2026-12-24")
  })

  test("laisse dans le titre ce qui n’est pas une date", () => {
    for (const title of [
      "Treffen um 8 am Bahnhof",
      "1/2 Liter Milch",
      "Butter 3.10 kaufen",
      "may 2 áo",
      "Sat TV",
      "v1.2.3",
    ]) {
      expect(parse(title)).toMatchObject({ title, due: null, dueTime: null })
    }
  })

  test("garde entiers les noms écrits avec des signes au-dessus ou au-dessous des lettres", () => {
    expect(parse("ซื้อหลอดไฟ #บ้าน @ด่วน", "th")).toMatchObject({
      title: "ซื้อหลอดไฟ",
      projectName: "บ้าน",
      labels: ["ด่วน"],
    })
    expect(parse("दूध #घर_के_काम @ज़रूरी", "hi")).toMatchObject({
      title: "दूध",
      projectName: "घर_के_काम",
      labels: ["ज़रूरी"],
    })
  })
})
