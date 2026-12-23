import { fetch as tauriFetch } from "@tauri-apps/plugin-http"
import { platform } from "@tauri-apps/plugin-os"

export type RuntimeKind = "web" | "desktop" | "android" | "ios"

export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window
}

export function isStaticBuild(): boolean {
  return import.meta.env.MODE === "static"
}

/** The build packaged by Tauri, for computers and phones alike. */
export function isDesktopBuild(): boolean {
  return import.meta.env.MODE === "desktop"
}

export function asksForServerUrl(): boolean {
  return isStaticBuild() || isDesktopBuild()
}

export function runtimeKind(): RuntimeKind {
  if (!isTauri()) return "web"
  const system = platform()
  return system === "android" || system === "ios" ? system : "desktop"
}

export function isAndroid(): boolean {
  return runtimeKind() === "android"
}

/** iPhone and iPad. */
export function isIos(): boolean {
  return runtimeKind() === "ios"
}

export function isMobileApp(): boolean {
  return isAndroid() || isIos()
}

export function isDesktopApp(): boolean {
  return runtimeKind() === "desktop"
}

export function runtimeFetch(input: string, init?: RequestInit): Promise<Response> {
  return isTauri() ? tauriFetch(input, init) : fetch(input, init)
}
