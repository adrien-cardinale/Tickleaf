import { describe, expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import { Label } from "./label"
import { Select, SelectTrigger, SelectValue } from "./select"

function elementWithId(markup: string, id: string): { attributes: string; text: string } {
  const start = markup.indexOf(`id="${id}"`)
  expect(start).toBeGreaterThan(-1)
  const open = markup.lastIndexOf("<", start)
  const end = markup.indexOf(">", start)
  return { attributes: markup.slice(open, end), text: markup.slice(end + 1, markup.indexOf("<", end)) }
}

function attribute(attributes: string, name: string): string | undefined {
  return attributes.match(new RegExp(` ${name}="([^"]*)"`))?.[1]
}

function accessibleName(markup: string): string {
  const trigger = markup.slice(markup.indexOf("<button"))
  const ids = attribute(trigger.slice(0, trigger.indexOf(">")), "aria-labelledby")?.split(" ") ?? []
  return ids
    .map((id) => {
      const { attributes, text } = elementWithId(markup, id)
      return attribute(attributes, "aria-label") ?? text
    })
    .join(" ")
}

describe("nom accessible d'une liste de choix", () => {
  test("le libellé du champ, puis la valeur choisie", () => {
    const markup = renderToStaticMarkup(
      <>
        <Label id="reminder-label" htmlFor="reminder">
          Rappel
        </Label>
        <Select value="0">
          <SelectTrigger id="reminder" labelId="reminder-label">
            <SelectValue>À l’échéance</SelectValue>
          </SelectTrigger>
        </Select>
      </>,
    )
    expect(accessibleName(markup)).toBe("Rappel À l’échéance")
  })

  test("sans libellé visible, aria-label puis la valeur choisie", () => {
    const markup = renderToStaticMarkup(
      <Select value="fr">
        <SelectTrigger aria-label="Langue de l’interface">
          <SelectValue>Français</SelectValue>
        </SelectTrigger>
      </Select>,
    )
    expect(accessibleName(markup)).toBe("Langue de l’interface Français")
  })

  test("un bouton qui ouvre une liste, sans rôle combobox dont iOS tait la valeur", () => {
    const markup = renderToStaticMarkup(
      <Select value="fr">
        <SelectTrigger aria-label="Langue">
          <SelectValue>Français</SelectValue>
        </SelectTrigger>
      </Select>,
    )
    expect(markup).toContain('role="button"')
    expect(markup).toContain('aria-haspopup="listbox"')
    expect(markup).not.toContain("combobox")
  })
})
