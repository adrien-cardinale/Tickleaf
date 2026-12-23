import { type Drawer, PHONES, type PhoneName, type World } from "../shared/world"
import { memoryDatabases } from "./memory-databases"
import { memoryStorage } from "./memory-storage"
import { ownHistory } from "./own-history"

function namedPhone(): PhoneName {
  const name = new URLSearchParams(window.location.search).get("phone")
  const phone = PHONES.find((one) => one === name)
  if (!phone) throw new Error("This page is one of the phones of the trial")
  return phone
}

function requireWorld(): World {
  const world = window.parent.trial
  if (!world) throw new Error("The phone only works inside the trial page")
  return world
}

function replace(target: object, name: string, value: unknown): void {
  Object.defineProperty(target, name, { value, configurable: true, writable: true })
}

/** A browser refuses to move the focus to a frame that nobody has touched yet, and complains in the console. */
function waitForTouchToFocus(): void {
  const { focus } = HTMLElement.prototype
  HTMLElement.prototype.focus = function (this: HTMLElement, options?: FocusOptions) {
    if (navigator.userActivation.hasBeenActive) focus.call(this, options)
  }
}

export type Surroundings = { phone: PhoneName; world: World; drawer: Drawer }

/** Gives the app its own storage, history and address. To be called before any module of the app is loaded. */
export function prepareSurroundings(): Surroundings {
  const phone = namedPhone()
  const world = requireWorld()
  const drawer = world.drawer(phone)
  const firstAddress = window.location.href
  replace(window, "indexedDB", memoryDatabases(drawer.databases))
  replace(window, "localStorage", memoryStorage(drawer.local))
  replace(window, "sessionStorage", memoryStorage(drawer.session))
  ownHistory(drawer.path, (path) => {
    drawer.path = path
  })
  waitForTouchToFocus()
  window.restartPhone = () => window.location.replace(firstAddress)
  return { phone, world, drawer }
}
