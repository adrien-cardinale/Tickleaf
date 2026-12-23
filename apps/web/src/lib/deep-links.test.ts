import { afterEach, describe, expect, test } from "bun:test"
import {
  confirmJoin,
  discardDeepLink,
  listenForDeepLinks,
  openJoinLink,
  parseDeepLink,
  pendingDeepLink,
  receiveDeepLinks,
} from "./deep-links"

const page = globalThis as { window?: unknown }

afterEach(() => {
  discardDeepLink()
  delete page.window
})

/** A browser tab opened at this address. Returns the address bar after each change. */
async function openTab(address: string): Promise<string[]> {
  const { href, pathname, search, hash } = new URL(address)
  const shown: string[] = []
  page.window = {
    location: { href, pathname, search, hash },
    history: { state: null, replaceState: (_state: unknown, _title: string, url: string) => shown.push(url) },
    addEventListener: () => {},
  }
  await listenForDeepLinks()
  return shown
}

describe("invitation ouverte dans le navigateur", () => {
  test("garde le lien et retire le secret de l’adresse", async () => {
    expect(await openTab("https://tickleaf.test/join#1.secret")).toEqual(["/join"])
    expect(pendingDeepLink("join")?.url).toBe("https://tickleaf.test/join#1.secret")
  })

  test("marche aussi dans un sous-dossier, et laisse les autres pages tranquilles", async () => {
    expect(await openTab("https://tickleaf.test/app/join/?a=1#1.secret")).toEqual(["/app/join/?a=1"])
    discardDeepLink()
    expect(await openTab("https://tickleaf.test/today#1.secret")).toEqual([])
    expect(await openTab("https://tickleaf.test/join")).toEqual([])
    expect(pendingDeepLink("join")).toBeNull()
  })

  test("ne rejoint qu’une fois le prénom donné", () => {
    openJoinLink(" https://tickleaf.test/join#1.secret\n")
    expect(pendingDeepLink("join")).toEqual({ kind: "join", url: "https://tickleaf.test/join#1.secret" })
    confirmJoin("https://tickleaf.test/join#1.secret", "Ben")
    expect(pendingDeepLink("join")?.memberName).toBe("Ben")
  })

  test("un lien arrivé pendant la réponse n’est ni accepté ni effacé à la place du premier", () => {
    openJoinLink("https://tickleaf.test/join#1.famille")
    openJoinLink("https://pirate.test/join#1.piege")
    confirmJoin("https://tickleaf.test/join#1.famille", "Ben")
    expect(pendingDeepLink("join")).toEqual({
      kind: "join",
      url: "https://tickleaf.test/join#1.famille",
      memberName: "Ben",
    })
    openJoinLink("https://tickleaf.test/join#1.amis")
    discardDeepLink("https://tickleaf.test/join#1.famille")
    expect(pendingDeepLink("join")).toEqual({ kind: "join", url: "https://tickleaf.test/join#1.amis" })
  })
})

describe("liens tickleaf://", () => {
  test("reconnaît l’appairage et l’invitation", () => {
    expect(parseDeepLink("tickleaf://link?v=1&k=ABCD")).toEqual({ kind: "link", url: "tickleaf://link?v=1&k=ABCD" })
    expect(parseDeepLink("tickleaf://join?s=https%3A%2F%2Fexample.ch#secret")?.kind).toBe("join")
    expect(parseDeepLink("tickleaf://join/")?.kind).toBe("join")
  })

  test("ignore les autres adresses", () => {
    for (const text of ["", "link", "https://link", "tickleaf://autre", "tickleaf:link", "javascript:alert(1)"]) {
      expect(parseDeepLink(text)).toBeNull()
    }
  })

  test("garde le lien reçu jusqu’à ce qu’il soit traité", () => {
    receiveDeepLinks(["https://example.ch", "tickleaf://join#secret"])
    expect(pendingDeepLink("link")).toBeNull()
    expect(pendingDeepLink("join")?.url).toBe("tickleaf://join#secret")
    discardDeepLink()
    expect(pendingDeepLink("join")).toBeNull()
  })

  test("une adresse inconnue n’efface pas un lien en attente", () => {
    receiveDeepLinks(["tickleaf://link?v=1"])
    receiveDeepLinks(["tickleaf://autre"])
    expect(pendingDeepLink("link")).not.toBeNull()
  })
})
