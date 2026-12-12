import { describe, expect, test } from "bun:test"
import { z } from "zod"
import { ERROR_CODES, handleMcpMessage, type McpServer, SUPPORTED_PROTOCOL_VERSIONS } from "./protocol"
import { defineTool } from "./tool"

const echo = defineTool({
  name: "echo",
  title: "Echo",
  description: "Repeat a word",
  annotations: { readOnlyHint: true, openWorldHint: false },
  input: z.object({ word: z.string().min(1) }),
  run: async ({ word }) => {
    if (word === "boom") throw new Error("Exploded")
    return { word }
  },
})

const server: McpServer = { name: "tickleaf", version: "1.2.3", instructions: "Use the tools.", tools: [echo] }

const MODERN_META = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientCapabilities": {},
}

function request(method: string, params?: Record<string, unknown>, id: string | number = 1): string {
  return JSON.stringify({ jsonrpc: "2.0", id, method, ...(params === undefined ? {} : { params }) })
}

async function send(body: string) {
  const reply = await handleMcpMessage(body, server)
  return { status: reply.status, message: reply.body === null ? null : JSON.parse(reply.body) }
}

describe("initialize", () => {
  test("renvoie la version demandée quand elle est prise en charge", async () => {
    const { status, message } = await send(request("initialize", { protocolVersion: "2025-06-18", capabilities: {} }))
    expect(status).toBe(200)
    expect(message.id).toBe(1)
    expect(message.result.protocolVersion).toBe("2025-06-18")
    expect(message.result.capabilities).toEqual({ tools: {} })
    expect(message.result.serverInfo).toEqual({ name: "tickleaf", version: "1.2.3" })
    expect(message.result.instructions).toBe("Use the tools.")
  })

  test("propose la version la plus récente avec poignée de main si la version demandée est inconnue", async () => {
    const { message } = await send(request("initialize", { protocolVersion: "2024-01-01", capabilities: {} }))
    expect(message.result.protocolVersion).toBe("2025-11-25")
  })
})

describe("notifications et réponses", () => {
  test("accepte notifications/initialized sans corps", async () => {
    const reply = await handleMcpMessage(
      JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
      server,
    )
    expect(reply).toEqual({ status: 202, body: null })
  })

  test("accepte une réponse JSON-RPC du client sans corps", async () => {
    const reply = await handleMcpMessage(JSON.stringify({ jsonrpc: "2.0", id: 4, result: {} }), server)
    expect(reply).toEqual({ status: 202, body: null })
  })
})

describe("erreurs de message", () => {
  test("refuse un JSON invalide avec -32700", async () => {
    const { status, message } = await send("{ not json")
    expect(status).toBe(400)
    expect(message.id).toBeNull()
    expect(message.error.code).toBe(ERROR_CODES.parse)
  })

  test("refuse un lot avec -32600", async () => {
    const { status, message } = await send(JSON.stringify([JSON.parse(request("ping"))]))
    expect(status).toBe(400)
    expect(message.error.code).toBe(ERROR_CODES.invalidRequest)
  })

  test("refuse une méthode inconnue avec -32601", async () => {
    const { status, message } = await send(request("resources/list", {}, "abc"))
    expect(status).toBe(200)
    expect(message.id).toBe("abc")
    expect(message.error.code).toBe(ERROR_CODES.methodNotFound)
  })

  test("répond 404 à une méthode inconnue en version sans état", async () => {
    const { status, message } = await send(request("ping", { _meta: MODERN_META }))
    expect(status).toBe(404)
    expect(message.error.code).toBe(ERROR_CODES.methodNotFound)
  })
})

describe("ping", () => {
  test("renvoie un résultat vide", async () => {
    const { status, message } = await send(request("ping"))
    expect(status).toBe(200)
    expect(message.result).toEqual({})
  })
})

describe("tools/list", () => {
  test("décrit les outils avec leur schéma JSON", async () => {
    const { message } = await send(request("tools/list"))
    const [tool] = message.result.tools
    expect(tool.name).toBe("echo")
    expect(tool.title).toBe("Echo")
    expect(tool.description).toBe("Repeat a word")
    expect(tool.annotations).toEqual({ readOnlyHint: true, openWorldHint: false })
    expect(tool.inputSchema.type).toBe("object")
    expect(tool.inputSchema.required).toEqual(["word"])
    expect(tool.call).toBeUndefined()
  })

  test("ajoute resultType, le cache et serverInfo en version sans état", async () => {
    const { message } = await send(request("tools/list", { _meta: MODERN_META }))
    expect(message.result.resultType).toBe("complete")
    expect(message.result.cacheScope).toBe("private")
    expect(message.result.ttlMs).toBeGreaterThan(0)
    expect(message.result._meta["io.modelcontextprotocol/serverInfo"]).toEqual({ name: "tickleaf", version: "1.2.3" })
  })
})

describe("tools/call", () => {
  test("renvoie le résultat en texte JSON", async () => {
    const { status, message } = await send(request("tools/call", { name: "echo", arguments: { word: "hi" } }))
    expect(status).toBe(200)
    expect(message.result.isError).toBe(false)
    expect(message.result.content).toEqual([{ type: "text", text: '{"word":"hi"}' }])
  })

  test("signale une erreur d’exécution dans le résultat", async () => {
    const { message } = await send(request("tools/call", { name: "echo", arguments: { word: "boom" } }))
    expect(message.error).toBeUndefined()
    expect(message.result.isError).toBe(true)
    expect(message.result.content[0].text).toBe("Exploded")
  })

  test("explique des arguments invalides dans le résultat", async () => {
    const { message } = await send(request("tools/call", { name: "echo", arguments: { word: 3 } }))
    expect(message.result.isError).toBe(true)
    expect(message.result.content[0].text).toContain("Invalid arguments")
    expect(message.result.content[0].text).toContain("word")
  })

  test("refuse un outil inconnu avec -32602", async () => {
    const { message } = await send(request("tools/call", { name: "missing", arguments: {} }))
    expect(message.error.code).toBe(ERROR_CODES.invalidParams)
  })
})

describe("version sans état", () => {
  test("server/discover annonce les versions, les capacités et l’identité", async () => {
    const { status, message } = await send(request("server/discover", { _meta: MODERN_META }))
    expect(status).toBe(200)
    expect(message.result.resultType).toBe("complete")
    expect(message.result.supportedVersions).toEqual(SUPPORTED_PROTOCOL_VERSIONS)
    expect(message.result.capabilities).toEqual({ tools: {} })
    expect(message.result.instructions).toBe("Use the tools.")
  })

  test("refuse une version inconnue avec -32022 et la liste des versions", async () => {
    const meta = { ...MODERN_META, "io.modelcontextprotocol/protocolVersion": "1900-01-01" }
    const { status, message } = await send(request("tools/list", { _meta: meta }))
    expect(status).toBe(400)
    expect(message.error.code).toBe(ERROR_CODES.unsupportedProtocolVersion)
    expect(message.error.data).toEqual({ supported: SUPPORTED_PROTOCOL_VERSIONS, requested: "1900-01-01" })
  })

  test("refuse une requête sans capacités client avec -32602", async () => {
    const meta = { "io.modelcontextprotocol/protocolVersion": "2026-07-28" }
    const { status, message } = await send(request("tools/list", { _meta: meta }))
    expect(status).toBe(400)
    expect(message.error.code).toBe(ERROR_CODES.invalidParams)
  })

  test("appelle un outil avec resultType complete", async () => {
    const params = { name: "echo", arguments: { word: "hi" }, _meta: MODERN_META }
    const { message } = await send(request("tools/call", params))
    expect(message.result.resultType).toBe("complete")
    expect(message.result.isError).toBe(false)
  })
})
