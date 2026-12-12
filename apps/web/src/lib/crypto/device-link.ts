import { labels } from "@/lib/labels"
import { parseServerUrl } from "@/lib/sync/server-url"
import { formatMasterKey, parseMasterKey } from "./master-key"

const SCHEME = "tickleaf:"
const HOST = "link"
const VERSION = "1"

export type DeviceLink = { key: Uint8Array; serverUrl: string | null }

export async function buildDeviceLink(key: Uint8Array, serverUrl: string | null): Promise<string> {
  const phrase = await formatMasterKey(key)
  const params = new URLSearchParams({ v: VERSION, k: phrase.replaceAll("-", "") })
  if (serverUrl !== null) params.set("s", serverUrl)
  return `${SCHEME}//${HOST}?${params.toString()}`
}

export async function parseDeviceLink(text: string): Promise<DeviceLink> {
  let url: URL
  try {
    url = new URL(text.trim())
  } catch {
    throw new Error(labels.errors.invalidDeviceLink)
  }
  if (url.protocol !== SCHEME || url.host !== HOST || url.searchParams.get("v") !== VERSION) {
    throw new Error(labels.errors.invalidDeviceLink)
  }
  const phrase = url.searchParams.get("k")
  if (phrase === null) throw new Error(labels.errors.invalidDeviceLink)
  const server = url.searchParams.get("s")
  return { key: await parseMasterKey(phrase), serverUrl: server === null ? null : parseServerUrl(server) }
}
