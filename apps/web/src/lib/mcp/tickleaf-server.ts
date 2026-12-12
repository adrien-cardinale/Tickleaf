import type { McpDataAccess } from "./data-access"
import type { McpServer } from "./protocol"
import { readTools } from "./read-tools"
import { writeTools } from "./write-tools"

const INSTRUCTIONS =
  "Tickleaf is the user's task manager. Tools read and change the account open in the Tickleaf desktop app. Dates are YYYY-MM-DD and times HH:mm (24-hour) in the user's local time. Priority 1 is the highest, 4 the lowest and the default. Call list_projects to get project and section ids before creating or moving tasks."

export function createTickleafServer(access: McpDataAccess, version: string): McpServer {
  return {
    name: "tickleaf",
    version,
    instructions: INSTRUCTIONS,
    tools: [...readTools(access), ...writeTools(access)],
  }
}
