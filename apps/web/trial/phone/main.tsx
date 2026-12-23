import { connectNetwork } from "./network"
import { connectOutside } from "./outside"
import { prepareSurroundings } from "./surroundings"
import "@fontsource-variable/dm-sans"
import "./phone.css"

/** Starts the app as apps/web/src/main.tsx does, once this phone has its own storage and network. */
async function start(): Promise<void> {
  const { phone, world, drawer } = prepareSurroundings()
  const { createMicrosoft } = await import("./microsoft")
  const microsoft = await createMicrosoft(phone, new Date(world.startedAt.getTime()))
  connectNetwork(phone, world, microsoft)
  connectOutside(phone, world, microsoft)
  const { startLanguage } = await import("@/lib/i18n/start-language")
  await startLanguage()
  if (phone === "marc" && !drawer.isPrepared) {
    const { prepareMarc } = await import("./prepare-marc")
    const groceriesId = await prepareMarc(microsoft)
    window.history.replaceState(null, "", `/project/${groceriesId}`)
    drawer.isPrepared = true
  }
  await import("@/app")
  const { watchPhone } = await import("./watch")
  watchPhone(phone, world)
  world.started(phone)
}

start().catch((error: unknown) => {
  console.error(error)
  window.parent.trial?.tell("lea", error instanceof Error ? error.message : String(error))
})
