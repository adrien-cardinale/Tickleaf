import type { Relay } from "./relay"

const SHOWN_CHARACTERS = 420

function write(id: string, text: string): void {
  const target = document.getElementById(id)
  if (target && target.textContent !== text) target.textContent = text
}

function plural(count: number, one: string, many: string): string {
  return `${count.toLocaleString("fr")} ${count > 1 ? many : one}`
}

/** What someone who opens the database of the relay would read. */
export function showRelay(relay: Relay, texts: readonly string[]): void {
  const { logs, invitations, messages, files, bytes, latest, found } = relay.look(texts)
  write("relay-logs", plural(logs, "espace sans nom", "espaces sans nom"))
  write("relay-invitations", plural(invitations, "invitation", "invitations"))
  write("relay-messages", plural(messages, "message chiffré", "messages chiffrés"))
  write("relay-files", plural(files, "morceau de fichier chiffré", "morceaux de fichier chiffrés"))
  write("relay-bytes", `${Math.ceil(bytes / 1000).toLocaleString("fr")} Ko`)
  write("relay-latest", latest === "" ? "Rien pour l’instant." : `${latest.slice(0, SHOWN_CHARACTERS)}…`)
  if (texts.length === 0 || messages === 0) return
  const answer = found === 0 ? "aucun ne s’y trouve" : `${found} s’y trouvent`
  write(
    "relay-search",
    `Je viens de chercher dans toute sa base les ${texts.length} titres de listes et de tâches des deux téléphones : ${answer}.`,
  )
}
