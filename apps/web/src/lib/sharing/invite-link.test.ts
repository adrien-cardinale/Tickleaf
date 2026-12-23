import { describe, expect, test } from "bun:test"
import { labels } from "../labels"
import { formatAppInviteLink, formatInviteLink, parseInviteLink } from "./invite-link"

const secret = crypto.getRandomValues(new Uint8Array(16))
const link = { serverUrl: "https://tickleaf.test", secret }

describe("lien d’invitation", () => {
  test("se relit tel quel, sur le web comme dans l’app", async () => {
    expect(await parseInviteLink(formatInviteLink(link))).toEqual(link)
    expect(await parseInviteLink(formatAppInviteLink(link))).toEqual(link)
  })

  test("accepte un relais dans un sous-dossier ou sur un port", async () => {
    for (const serverUrl of ["https://exemple.test/taches", "http://192.168.1.4:3000"]) {
      expect(await parseInviteLink(formatInviteLink({ serverUrl, secret }))).toEqual({ serverUrl, secret })
      expect(await parseInviteLink(formatAppInviteLink({ serverUrl, secret }))).toEqual({ serverUrl, secret })
    }
  })

  test("le secret n’apparaît que dans le fragment", () => {
    const url = new URL(formatInviteLink(link))
    expect(url.pathname).toBe("/join")
    expect(url.search).toBe("")
    expect(url.hash).toMatch(/^#1\.[A-Za-z0-9_-]{22}$/)
  })

  test("supporte les espaces et la ponctuation autour du lien", async () => {
    expect(await parseInviteLink(` ${formatInviteLink(link)}. \n`)).toEqual(link)
    expect(await parseInviteLink(`${formatInviteLink(link)})`)).toEqual(link)
  })

  test("refuse un lien incomplet, étranger ou d’une version inconnue", async () => {
    const good = formatInviteLink(link)
    const refused = ["", "bonjour", "https://tickleaf.test/join", good.slice(0, -1), good.replace("/join", "/autre")]
    for (const text of [...refused, good.replace("https:", "ftp:"), "tickleaf://link?v=1&k=ABC"]) {
      await expect(parseInviteLink(text)).rejects.toThrow(labels.sharing.errors.invalidInvite)
    }
    await expect(parseInviteLink(good.replace("#1.", "#2."))).rejects.toThrow(labels.sharing.errors.newerInvite)
  })
})
