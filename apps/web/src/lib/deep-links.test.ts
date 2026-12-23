import { afterEach, describe, expect, test } from "bun:test"
import { discardDeepLink, parseDeepLink, pendingDeepLink, receiveDeepLinks } from "./deep-links"

afterEach(discardDeepLink)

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
