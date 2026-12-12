import { z } from "zod"

const MCP_SETTINGS_KEY = "tickleaf.mcp"

const TOKEN_BYTES = 32

export const DEFAULT_MCP_PORT = 47821

export const MIN_MCP_PORT = 1024

export const MAX_MCP_PORT = 65535

const settingsSchema = z.object({
  enabled: z.boolean(),
  port: z.number().int().min(MIN_MCP_PORT).max(MAX_MCP_PORT),
  token: z.string().min(TOKEN_BYTES),
})

export type McpSettings = z.infer<typeof settingsSchema>

function base64Url(bytes: Uint8Array): string {
  const binary = Array.from(bytes, (byte) => String.fromCharCode(byte)).join("")
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

export function generateMcpToken(): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(TOKEN_BYTES)))
}

export function isValidMcpPort(port: number): boolean {
  return Number.isInteger(port) && port >= MIN_MCP_PORT && port <= MAX_MCP_PORT
}

export function saveMcpSettings(settings: McpSettings): void {
  localStorage.setItem(MCP_SETTINGS_KEY, JSON.stringify(settings))
}

function storedSettings(): McpSettings | null {
  try {
    const parsed = settingsSchema.safeParse(JSON.parse(localStorage.getItem(MCP_SETTINGS_KEY) ?? "null"))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

export function readMcpSettings(): McpSettings {
  const stored = storedSettings()
  if (stored) return stored
  const initial = { enabled: false, port: DEFAULT_MCP_PORT, token: generateMcpToken() }
  saveMcpSettings(initial)
  return initial
}
