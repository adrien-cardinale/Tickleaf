import type { QueryClient } from "@tanstack/react-query"
import { invoke } from "@tauri-apps/api/core"
import { listen, type UnlistenFn } from "@tauri-apps/api/event"
import type { Db } from "@tickleaf/db"
import { getLocalDatabase, isLocalDatabaseOpen } from "@/lib/local-db/current-database"
import { runLocalWrite } from "@/lib/queries"
import { APP_VERSION } from "@/lib/updates/update-service"
import type { McpDataAccess } from "./data-access"
import { ERROR_CODES, handleMcpMessage, type McpReply, type McpServer } from "./protocol"
import { createTickleafServer } from "./tickleaf-server"
import { errorMessage } from "./tool"

const MCP_REQUEST_EVENT = "tickleaf://mcp-request"

const NO_ACCOUNT_OPEN = "No Tickleaf account is open. Open or unlock an account in the Tickleaf app, then try again."

type McpRequestEvent = { id: string; body: string }

let listening: Promise<UnlistenFn> | null = null

function openDatabase() {
  if (!isLocalDatabaseOpen()) throw new Error(NO_ACCOUNT_OPEN)
  return getLocalDatabase()
}

function dataAccess(queryClient: QueryClient): McpDataAccess {
  return {
    read: (task) => openDatabase().run(task),
    write: <Result>(task: (db: Db) => Promise<Result>) => {
      openDatabase()
      return runLocalWrite(queryClient, task)
    },
    now: () => new Date(),
  }
}

function internalErrorReply(error: unknown): McpReply {
  const body = { code: ERROR_CODES.internal, message: `Internal error: ${errorMessage(error)}` }
  return { status: 500, body: JSON.stringify({ jsonrpc: "2.0", id: null, error: body }) }
}

async function answer(request: McpRequestEvent, server: McpServer): Promise<void> {
  const reply = await handleMcpMessage(request.body, server).catch(internalErrorReply)
  try {
    await invoke("mcp_respond", { id: request.id, status: reply.status, body: reply.body })
  } catch (error) {
    console.error("MCP response not delivered", error)
  }
}

export function listenForMcpRequests(queryClient: QueryClient): Promise<UnlistenFn> {
  const server = createTickleafServer(dataAccess(queryClient), APP_VERSION)
  listening ??= listen<McpRequestEvent>(MCP_REQUEST_EVENT, (event) => void answer(event.payload, server)).catch(
    (error: unknown) => {
      listening = null
      throw error
    },
  )
  return listening
}

export async function stopListeningForMcpRequests(): Promise<void> {
  const current = listening
  listening = null
  if (current) (await current.catch(() => null))?.()
}
