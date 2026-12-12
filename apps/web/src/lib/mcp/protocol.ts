import { errorMessage, type McpTool } from "./tool"

export const MODERN_PROTOCOL_VERSIONS = ["2026-07-28"] as const

export const LEGACY_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"] as const

export const SUPPORTED_PROTOCOL_VERSIONS: readonly string[] = [...MODERN_PROTOCOL_VERSIONS, ...LEGACY_PROTOCOL_VERSIONS]

export type McpServer = {
  name: string
  version: string
  instructions: string
  tools: readonly McpTool[]
}

export type McpReply = { status: number; body: string | null }

export const ERROR_CODES = {
  parse: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  internal: -32603,
  unsupportedProtocolVersion: -32022,
} as const

const META_KEYS = {
  protocolVersion: "io.modelcontextprotocol/protocolVersion",
  clientCapabilities: "io.modelcontextprotocol/clientCapabilities",
  serverInfo: "io.modelcontextprotocol/serverInfo",
} as const

const CACHE_TTL_MS = 3_600_000

type Params = Record<string, unknown>

type RequestId = string | number

type Request = { id: RequestId; method: string; params: Params }

type Era = "modern" | "legacy"

class RpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
    readonly status = 200,
    readonly data?: unknown,
  ) {
    super(message)
  }
}

const ACCEPTED: McpReply = { status: 202, body: null }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function isRequestId(value: unknown): value is RequestId {
  return typeof value === "string" || (typeof value === "number" && Number.isInteger(value))
}

function errorReply(id: RequestId | null, error: RpcError): McpReply {
  const body = { code: error.code, message: error.message, ...(error.data === undefined ? {} : { data: error.data }) }
  return { status: error.status, body: JSON.stringify({ jsonrpc: "2.0", id, error: body }) }
}

function resultReply(id: RequestId, result: unknown): McpReply {
  return { status: 200, body: JSON.stringify({ jsonrpc: "2.0", id, result }) }
}

function parseJson(rawBody: string): unknown {
  try {
    return JSON.parse(rawBody)
  } catch {
    throw new RpcError(ERROR_CODES.parse, "Parse error: the body is not valid JSON", 400)
  }
}

function invalidRequest(message: string, id: RequestId | null = null): McpReply {
  return errorReply(id, new RpcError(ERROR_CODES.invalidRequest, `Invalid request: ${message}`, 400))
}

function metaOf(params: Params): Params {
  return isRecord(params._meta) ? params._meta : {}
}

function eraOf(params: Params): Era {
  const version = metaOf(params)[META_KEYS.protocolVersion]
  if (version === undefined) return "legacy"
  if (typeof version !== "string") {
    throw new RpcError(ERROR_CODES.invalidParams, `${META_KEYS.protocolVersion} must be a string`, 400)
  }
  if ((LEGACY_PROTOCOL_VERSIONS as readonly string[]).includes(version)) return "legacy"
  if (!(MODERN_PROTOCOL_VERSIONS as readonly string[]).includes(version)) {
    throw new RpcError(ERROR_CODES.unsupportedProtocolVersion, "Unsupported protocol version", 400, {
      supported: SUPPORTED_PROTOCOL_VERSIONS,
      requested: version,
    })
  }
  if (!isRecord(metaOf(params)[META_KEYS.clientCapabilities])) {
    throw new RpcError(ERROR_CODES.invalidParams, `Missing ${META_KEYS.clientCapabilities} in _meta`, 400)
  }
  return "modern"
}

function serverInfo(server: McpServer) {
  return { name: server.name, version: server.version }
}

function negotiatedLegacyVersion(params: Params): string {
  const requested = params.protocolVersion
  const supported = typeof requested === "string" && (LEGACY_PROTOCOL_VERSIONS as readonly string[]).includes(requested)
  return supported ? requested : LEGACY_PROTOCOL_VERSIONS[0]
}

function initializeResult(params: Params, server: McpServer) {
  return {
    protocolVersion: negotiatedLegacyVersion(params),
    capabilities: { tools: {} },
    serverInfo: serverInfo(server),
    instructions: server.instructions,
  }
}

function discoverResult(server: McpServer) {
  return {
    supportedVersions: SUPPORTED_PROTOCOL_VERSIONS,
    capabilities: { tools: {} },
    instructions: server.instructions,
    ttlMs: CACHE_TTL_MS,
    cacheScope: "private",
  }
}

function toolsListResult(server: McpServer, era: Era) {
  const tools = server.tools.map(({ call: _call, ...definition }) => definition)
  return era === "modern" ? { tools, ttlMs: CACHE_TTL_MS, cacheScope: "private" } : { tools }
}

async function callTool(params: Params, server: McpServer) {
  const { name, arguments: args } = params
  if (typeof name !== "string") throw new RpcError(ERROR_CODES.invalidParams, "Missing tool name")
  if (args !== undefined && !isRecord(args)) {
    throw new RpcError(ERROR_CODES.invalidParams, "Tool arguments must be an object")
  }
  const tool = server.tools.find((candidate) => candidate.name === name)
  if (!tool) throw new RpcError(ERROR_CODES.invalidParams, `Unknown tool: ${name}`)
  return tool.call(args ?? {})
}

function methodNotFound(method: string, era: Era): RpcError {
  return new RpcError(ERROR_CODES.methodNotFound, `Method not found: ${method}`, era === "modern" ? 404 : 200)
}

async function legacyResult(request: Request, server: McpServer): Promise<unknown> {
  switch (request.method) {
    case "initialize":
      return initializeResult(request.params, server)
    case "ping":
      return {}
    case "tools/list":
      return toolsListResult(server, "legacy")
    case "tools/call":
      return callTool(request.params, server)
    default:
      throw methodNotFound(request.method, "legacy")
  }
}

async function modernPayload(request: Request, server: McpServer): Promise<object> {
  switch (request.method) {
    case "server/discover":
      return discoverResult(server)
    case "tools/list":
      return toolsListResult(server, "modern")
    case "tools/call":
      return callTool(request.params, server)
    default:
      throw methodNotFound(request.method, "modern")
  }
}

async function modernResult(request: Request, server: McpServer): Promise<unknown> {
  const payload = await modernPayload(request, server)
  return { resultType: "complete", ...payload, _meta: { [META_KEYS.serverInfo]: serverInfo(server) } }
}

async function answer(request: Request, server: McpServer): Promise<McpReply> {
  try {
    const era = eraOf(request.params)
    const result = era === "modern" ? await modernResult(request, server) : await legacyResult(request, server)
    return resultReply(request.id, result)
  } catch (error) {
    if (error instanceof RpcError) return errorReply(request.id, error)
    return errorReply(request.id, new RpcError(ERROR_CODES.internal, `Internal error: ${errorMessage(error)}`))
  }
}

function isResponse(message: Record<string, unknown>): boolean {
  return !("method" in message) && ("result" in message || "error" in message)
}

function routeMessage(message: unknown, server: McpServer): McpReply | Promise<McpReply> {
  if (Array.isArray(message)) return invalidRequest("batch requests are not supported")
  if (!isRecord(message)) return invalidRequest("expected a JSON-RPC object")
  if (isResponse(message)) return ACCEPTED
  const id = isRequestId(message.id) ? message.id : null
  if (message.jsonrpc !== "2.0") return invalidRequest('jsonrpc must be "2.0"', id)
  if (typeof message.method !== "string") return invalidRequest("method must be a string", id)
  if (!("id" in message)) return ACCEPTED
  if (id === null) return invalidRequest("id must be a string or an integer")
  if (message.params !== undefined && !isRecord(message.params)) return invalidRequest("params must be an object", id)
  return answer({ id, method: message.method, params: message.params ?? {} }, server)
}

export async function handleMcpMessage(rawBody: string, server: McpServer): Promise<McpReply> {
  try {
    return await routeMessage(parseJson(rawBody), server)
  } catch (error) {
    if (error instanceof RpcError) return errorReply(null, error)
    return errorReply(null, new RpcError(ERROR_CODES.internal, `Internal error: ${errorMessage(error)}`))
  }
}
