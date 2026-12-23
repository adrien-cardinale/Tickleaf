/** node:fs and node:path as the relay imports them. It never touches a file here: its database is in memory. */
function unavailable(): never {
  throw new Error("No file system in a page")
}

export const mkdirSync = unavailable
export const renameSync = unavailable
export const rmSync = unavailable
export const dirname = unavailable
