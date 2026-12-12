import { z } from "zod"

export type TextContent = { type: "text"; text: string }

export type ToolResult = { content: TextContent[]; isError: boolean }

export type ToolAnnotations = {
  readOnlyHint: boolean
  destructiveHint?: boolean
  idempotentHint?: boolean
  openWorldHint: boolean
}

export type McpTool = {
  name: string
  title: string
  description: string
  inputSchema: Record<string, unknown>
  annotations: ToolAnnotations
  call: (args: unknown) => Promise<ToolResult>
}

type ToolSpec<Schema extends z.ZodType> = Omit<McpTool, "inputSchema" | "call"> & {
  input: Schema
  run: (args: z.output<Schema>) => Promise<unknown>
}

function textResult(text: string, isError: boolean): ToolResult {
  return { content: [{ type: "text", text }], isError }
}

export function toolError(message: string): ToolResult {
  return textResult(message, true)
}

export function errorMessage(error: unknown): string {
  if (typeof error === "string") return error
  return error instanceof Error ? error.message : String(error)
}

function invalidArguments(error: z.ZodError): ToolResult {
  return toolError(`Invalid arguments:\n${z.prettifyError(error)}`)
}

export function defineTool<Schema extends z.ZodType>({ input, run, ...metadata }: ToolSpec<Schema>): McpTool {
  return {
    ...metadata,
    inputSchema: z.toJSONSchema(input, { io: "input" }) as Record<string, unknown>,
    call: async (args) => {
      const parsed = input.safeParse(args ?? {})
      if (!parsed.success) return invalidArguments(parsed.error)
      try {
        return textResult(JSON.stringify(await run(parsed.data)), false)
      } catch (error) {
        return toolError(errorMessage(error))
      }
    },
  }
}
