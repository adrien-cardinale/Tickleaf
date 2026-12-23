import { startLanguage } from "@/lib/i18n/start-language"
import "@fontsource-variable/dm-sans"
import "./index.css"

// No text can be shown when none could be loaded: the button only carries a symbol.
function offerReload(error: unknown): void {
  console.error(error)
  const button = document.createElement("button")
  button.textContent = "↻ Tickleaf"
  button.className = "m-auto grid h-dvh w-full place-items-center text-2xl"
  button.addEventListener("click", () => window.location.reload())
  document.getElementById("root")?.replaceChildren(button)
}

startLanguage()
  .then(() => import("./app"))
  .catch(offerReload)
