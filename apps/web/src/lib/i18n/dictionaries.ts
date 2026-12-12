import type { Language } from "@tickleaf/core"
import type { Dictionary } from "./dictionary"
import { en } from "./en"
import { fr } from "./fr"

export const dictionaries: Record<Language, Dictionary> = { fr, en }
