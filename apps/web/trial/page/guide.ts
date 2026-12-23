import { fr } from "@/lib/i18n/fr"
import type { PhoneName } from "../shared/world"
import { countShared, isSharing, isTogether, openSharedList, type Story } from "./story"

export const MILESTONES = [
  "Léa importe Microsoft To Do",
  "Elle partage deux listes",
  "Marc ouvre le lien",
  "Les deux copies n’en font qu’une",
  "Un changement arrive chez l’autre",
] as const

export type Step = {
  /** How many milestones are behind. */
  done: number
  /** Where to look now. */
  phone: PhoneName | null
  text: string
  note?: string
}

export const NAMES: Record<PhoneName, string> = { lea: "Léa", marc: "Marc" }

function button(label: string): string {
  return `« ${label} »`
}

function importStep({ importing, phones: { lea } }: Story): Step {
  const at = (text: string, note?: string): Step => ({ done: 0, phone: "lea", text, note })
  if (!lea.isOpen) return at(`Chez Léa, touche ${button(fr.importScreen.onboarding)}.`)
  switch (importing.step) {
    case "signing-in":
      return at("Continue : ici, un écran de démo remplace la page de Microsoft.")
    case "running":
      return at("Ses listes arrivent.")
    default:
      return at(`Touche ${button(fr.importScreen.start)}.`)
  }
}

function joinStep({ phones: { marc } }: Story): Step {
  const at = (text: string, note?: string): Step => ({ done: 2, phone: "marc", text, note })
  if (marc.path !== "/join") return at("Un message vient d’arriver chez Marc. Ouvre-le.")
  return at(`Écris le prénom de Marc, puis touche ${button(fr.join.submit)}.`)
}

function formatDelay(delayMs: number): string {
  if (delayMs < 100) return "moins de 0,1 s"
  return `${(delayMs / 1000).toLocaleString("fr", { maximumFractionDigits: 1 })} s`
}

/** Said only once the two phones hold the same thing. */
function countsNote({ before, phones }: Story): string | undefined {
  const together = countShared(phones.marc)
  if (!before || countShared(phones.lea) !== together) return
  return `Léa avait ${before.lea} tâches, Marc ${before.marc}. Ensemble, ${together}, sans doublon.`
}

function lastStep(story: Story): Step {
  const { latest, phones } = story
  if (latest) {
    const from = latest.from === "lea" ? "de Léa" : "de Marc"
    return {
      done: 5,
      phone: latest.to,
      text: `Le changement ${from} est arrivé chez ${NAMES[latest.to]} en ${formatDelay(latest.delayMs)}.`,
      note: "C’est toute l’histoire. Explore les deux téléphones, ou recommence.",
    }
  }
  const note = countsNote(story)
  const [marcList, leaList] = [openSharedList(phones.marc), openSharedList(phones.lea)]
  if (!marcList) {
    return { done: 4, phone: "marc", text: "C’est réuni. Chez Marc, ouvre « Courses ».", note }
  }
  if (!leaList) {
    return { done: 4, phone: "lea", text: "Chez Léa, descends un peu et touche « Courses ».", note }
  }
  return { done: 4, phone: null, text: "Coche ou ajoute une tâche sur un téléphone, et regarde l’autre.", note }
}

/** The next thing to do, from what the two apps hold and never from what was clicked. */
export function nextStep(story: Story): Step {
  const { started, importing, phones, isSent } = story
  if (!started.lea) return { done: 0, phone: null, text: "Les deux téléphones démarrent." }
  if (isTogether(story)) return lastStep(story)
  if (isSharing(phones.marc)) {
    const marcMerges = phones.marc.copies.length > 1 ? fr.merge.all : fr.merge.submit
    return {
      done: 3,
      phone: "marc",
      text: `Marc avait déjà sa copie de ces listes. Touche ${button(marcMerges)}.`,
      note: `Avec ${button(fr.merge.keep)}, l’histoire s’arrête ici : recommence pour voir la suite.`,
    }
  }
  if (isSent) return joinStep(story)
  if (isSharing(phones.lea)) {
    return { done: 1, phone: "lea", text: `Le lien est prêt. Touche ${button(fr.share.send)}.` }
  }
  if (importing.step === "done") {
    return {
      done: 1,
      phone: "lea",
      text: `Descends un peu, écris le prénom de Léa, puis touche ${button(fr.share.submit)}.`,
      note: "L’import a reconnu ses listes partagées.",
    }
  }
  return importStep(story)
}
