import type { QueryClient } from "@tanstack/react-query"
import { invoke } from "@tauri-apps/api/core"
import { useSyncExternalStore } from "react"
import { isAndroid, isTauri } from "@/lib/runtime"
import { listenForMcpRequests, stopListeningForMcpRequests } from "./mcp-bridge"
import { generateMcpToken, type McpSettings, readMcpSettings, saveMcpSettings } from "./mcp-settings"
import { errorMessage } from "./tool"

export type McpServerStatus = "stopped" | "starting" | "running" | "error"

export type McpServerState = { settings: McpSettings; status: McpServerStatus; error: string | null }

let state: McpServerState | null = null
const listeners = new Set<() => void>()
let queryClient: QueryClient | null = null

function currentState(): McpServerState {
  state ??= { settings: readMcpSettings(), status: "stopped", error: null }
  return state
}

function setState(changes: Partial<McpServerState>): void {
  state = { ...currentState(), ...changes }
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useMcpServer(): McpServerState {
  return useSyncExternalStore(subscribe, currentState)
}

export function isMcpAvailable(): boolean {
  return isTauri() && !isAndroid()
}

export function mcpUrl(port: number): string {
  return `http://127.0.0.1:${port}/mcp`
}

export function claudeMcpCommand(port: number, token: string): string {
  return `claude mcp add --transport http tickleaf ${mcpUrl(port)} --header "Authorization: Bearer ${token}"`
}

async function startServer(settings: McpSettings): Promise<void> {
  if (!queryClient) throw new Error("Tickleaf is still starting")
  setState({ status: "starting", error: null })
  try {
    await listenForMcpRequests(queryClient)
    await invoke("mcp_start", { port: settings.port, token: settings.token })
    setState({ status: "running", error: null })
  } catch (error) {
    setState({ status: "error", error: errorMessage(error) })
  }
}

async function stopServer(): Promise<void> {
  try {
    await invoke("mcp_stop")
  } finally {
    await stopListeningForMcpRequests()
    setState({ status: "stopped", error: null })
  }
}

async function applySettings(settings: McpSettings): Promise<void> {
  saveMcpSettings(settings)
  setState({ settings })
  if (settings.enabled) await startServer(settings)
  else if (currentState().status !== "stopped") await stopServer()
}

export function restoreMcpServer(client: QueryClient): void {
  queryClient = client
  if (!isMcpAvailable()) return
  const { settings } = currentState()
  if (settings.enabled) void startServer(settings)
}

export function setMcpEnabled(enabled: boolean): Promise<void> {
  return applySettings({ ...currentState().settings, enabled })
}

export function changeMcpPort(port: number): Promise<void> {
  return applySettings({ ...currentState().settings, port })
}

export function regenerateMcpToken(): Promise<void> {
  return applySettings({ ...currentState().settings, token: generateMcpToken() })
}
