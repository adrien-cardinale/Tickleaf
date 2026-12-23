import { downloadDir, join } from "@tauri-apps/api/path"
import { mkdir, writeFile } from "@tauri-apps/plugin-fs"
import { numberedName } from "@/lib/files/file-name"
import { shareFileOnIos } from "@/lib/ios-native"
import { isAndroid, isIos } from "@/lib/runtime"

const MAX_NAME_ATTEMPTS = 100
// EEXIST on Android and Linux
const FILE_EXISTS = /os error 17\b/

/** `cancelled` when the person closed the iOS share sheet without choosing where to put the file. */
export type SavedFile = { path: string | null; cancelled: boolean }

function triggerBrowserDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = fileName
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

async function saveToDownloadDir(blob: Blob, fileName: string): Promise<string> {
  const directory = await downloadDir()
  const path = await join(directory, fileName)
  await mkdir(directory, { recursive: true })
  await writeFile(path, new Uint8Array(await blob.arrayBuffer()))
  return path
}

async function saveNewToDownloadDir(blob: Blob, fileName: string): Promise<string> {
  const directory = await downloadDir()
  await mkdir(directory, { recursive: true })
  const bytes = new Uint8Array(await blob.arrayBuffer())
  for (let attempt = 0; ; attempt += 1) {
    const path = await join(directory, numberedName(fileName, attempt))
    try {
      await writeFile(path, bytes, { createNew: true })
      return path
    } catch (error) {
      if (attempt >= MAX_NAME_ATTEMPTS || !FILE_EXISTS.test(String(error))) throw error
    }
  }
}

async function shareOnIos(blob: Blob, fileName: string): Promise<SavedFile> {
  const shared = await shareFileOnIos(fileName, new Uint8Array(await blob.arrayBuffer()))
  return { path: null, cancelled: !shared }
}

/** Unlike an export, a file with a name chosen by someone else must not replace one of the same name. */
export async function downloadNewFile(blob: Blob, fileName: string): Promise<SavedFile> {
  if (isIos()) return shareOnIos(blob, fileName)
  if (isAndroid()) return { path: await saveNewToDownloadDir(blob, fileName), cancelled: false }
  triggerBrowserDownload(blob, fileName)
  return { path: null, cancelled: false }
}

export async function downloadBlob(blob: Blob, fileName: string): Promise<SavedFile> {
  if (isIos()) return shareOnIos(blob, fileName)
  if (isAndroid()) return { path: await saveToDownloadDir(blob, fileName), cancelled: false }
  triggerBrowserDownload(blob, fileName)
  return { path: null, cancelled: false }
}
