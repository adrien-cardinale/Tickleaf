import { afterEach, describe, expect, test } from "bun:test"
import { restoreWindow, runOn } from "@/lib/test-support/tauri-window"
import { trustOfServer } from "./invite-server"

const RELAY_AT_HOME = "http://192.168.1.10:8080"

function browseFrom(origin: string): void {
  Object.defineProperty(globalThis, "window", { value: { location: { origin } }, configurable: true })
}

afterEach(restoreWindow)

describe("serveur d’une invitation", () => {
  test("un site public n’envoie personne sur son réseau local", () => {
    browseFrom("https://tickleaf.example")
    expect(trustOfServer(RELAY_AT_HOME, null)).toBe("refused")
    expect(trustOfServer("https://autre.example", null)).toBe("open")
  })

  test("un Tickleaf servi depuis la maison ouvre les invitations de la maison", () => {
    browseFrom("http://nas.local:3000")
    expect(trustOfServer(RELAY_AT_HOME, null)).toBe("open")
  })

  test("l’application demande avant de contacter un appareil du réseau, sauf si c’est déjà son serveur", () => {
    runOn("ios")
    expect(trustOfServer(RELAY_AT_HOME, null)).toBe("ask")
    expect(trustOfServer(RELAY_AT_HOME, "http://192.168.1.1")).toBe("ask")
    expect(trustOfServer(RELAY_AT_HOME, RELAY_AT_HOME)).toBe("open")
    expect(trustOfServer("https://autre.example", null)).toBe("open")
  })
})
