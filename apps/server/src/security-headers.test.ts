import { describe, expect, test } from "bun:test"
import { Hono } from "hono"
import { securityHeaders } from "./security-headers"

async function policyOf(directive: string): Promise<string[]> {
  const app = new Hono().use(securityHeaders()).get("/", (c) => c.html("<!doctype html>"))
  const header = (await app.request("/")).headers.get("Content-Security-Policy") ?? ""
  const found = header.split("; ").find((part) => part.startsWith(`${directive} `))
  return found?.split(" ").slice(1) ?? []
}

describe("Content-Security-Policy", () => {
  test("n'autorise que les scripts du relais et WebAssembly", async () => {
    expect(await policyOf("script-src")).toEqual(["'self'", "'wasm-unsafe-eval'"])
  })

  test("autorise les tuiles de la carte et la recherche de lieux", async () => {
    expect(await policyOf("img-src")).toContain("https://tile.openstreetmap.org")
    expect(await policyOf("connect-src")).toContain("https://nominatim.openstreetmap.org")
  })

  test("autorise l'import depuis Microsoft To Do", async () => {
    const allowed = await policyOf("connect-src")
    expect(allowed).toContain("https://login.microsoftonline.com")
    expect(allowed).toContain("https://graph.microsoft.com")
  })
})
