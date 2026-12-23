import { describe, expect, test } from "bun:test"
import { isLocalAddress } from "./local-address"

describe("adresses du réseau local", () => {
  test("reconnaît cet appareil et le réseau privé, sous toutes leurs écritures", () => {
    for (const url of [
      "http://localhost:3000",
      "https://tickleaf.localhost",
      "http://127.0.0.1",
      "http://127.1",
      "http://2130706433",
      "http://0x7f.0.0.1",
      "http://0.0.0.0:80",
      "http://10.1.2.3",
      "http://100.100.1.2",
      "http://169.254.169.254",
      "http://172.16.0.1",
      "http://172.31.255.255",
      "http://192.168.1.10:8080",
      "http://[::1]",
      "http://[::]",
      "http://[fd00::1]",
      "http://[fe80::1]",
      "http://[::ffff:192.168.1.1]",
      "http://[64:ff9b::10.0.0.1]",
      "http://nas",
      "http://nas.local.",
      "http://fritz.box",
      "https://tickleaf.home.arpa",
      "https://tickleaf.internal",
      "pas une adresse",
    ]) {
      expect({ url, local: isLocalAddress(url) }).toEqual({ url, local: true })
    }
  })

  test("laisse passer les serveurs publics", () => {
    for (const url of [
      "https://tickleaf.example",
      "https://liste.famille.ch",
      "https://local.example",
      "http://172.32.0.1",
      "http://100.128.0.1",
      "http://9.9.9.9",
      "https://[2001:db8::1]",
      "https://[::ffff:9.9.9.9]",
      "https://fdr.example",
    ]) {
      expect({ url, local: isLocalAddress(url) }).toEqual({ url, local: false })
    }
  })
})
