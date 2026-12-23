import type { PhoneName, World } from "../shared/world"
import type { FakeMicrosoft } from "./microsoft"

const INVITATION = /https?:\/\/\S+\/join#\S+/

function replace(name: string, value: unknown): void {
  Object.defineProperty(window.navigator, name, { value, configurable: true })
}

/** What leaves the app: a message to someone, the window of Microsoft, a link to another site. */
export function connectOutside(phone: PhoneName, world: World, microsoft: FakeMicrosoft): void {
  replace("share", async ({ text = "", url = "" }: ShareData) => world.send(phone, { text, url }))
  replace("clipboard", {
    writeText: async (text: string) => {
      const [url] = INVITATION.exec(text) ?? []
      if (url) world.send(phone, { text: "", url })
    },
  })

  window.open = (url) => {
    const address = String(url ?? "")
    if (microsoft.isSignIn(address)) return microsoft.openSignIn(address) as Window
    world.tell(phone, "Dans la vraie application, ce lien ouvre une autre page.")
    return null
  }

  document.addEventListener(
    "click",
    (event) => {
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null
      if (!(link instanceof HTMLAnchorElement)) return
      const isDownload = link.hasAttribute("download") || link.protocol === "blob:"
      if (link.origin === window.location.origin && !isDownload) return
      event.preventDefault()
      const what = isDownload ? "ce fichier s’enregistre" : "ce lien ouvre une autre application"
      world.tell(phone, `Dans la vraie application, ${what}.`)
    },
    { capture: true },
  )
}
