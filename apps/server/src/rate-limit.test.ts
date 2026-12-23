import { describe, expect, test } from "bun:test"
import { clientNetwork } from "./client-address"
import { createRequestCounter } from "./rate-limit"

describe("compteur de requêtes", () => {
  test("repart de 1 après une minute", () => {
    const counter = createRequestCounter()
    expect(counter.count("a", 0)).toBe(1)
    expect(counter.count("a", 59_999)).toBe(2)
    expect(counter.count("a", 60_000)).toBe(1)
  })

  test("borne le nombre de clients suivis en oubliant le plus ancien", () => {
    const counter = createRequestCounter(2)
    for (const key of ["a", "b", "c"]) counter.count(key, 0)
    expect(counter.trackedClients()).toBe(2)
    expect(counter.count("c", 1)).toBe(2)
    expect(counter.count("a", 1)).toBe(1)
  })
})

describe("réseau du client", () => {
  test("garde une adresse IPv4 entière, même encapsulée en IPv6", () => {
    expect(clientNetwork("192.0.2.1")).toBe("192.0.2.1")
    expect(clientNetwork("::ffff:192.0.2.1")).toBe("192.0.2.1")
  })

  test("regroupe les adresses IPv6 par /64", () => {
    expect(clientNetwork("2001:db8:1:2:3:4:5:6")).toBe("2001:db8:1:2::/64")
    expect(clientNetwork("2001:db8:1:2::9")).toBe("2001:db8:1:2::/64")
    expect(clientNetwork("2001:db8::1")).toBe("2001:db8:0:0::/64")
    expect(clientNetwork("::1")).toBe("0:0:0:0::/64")
  })
})
