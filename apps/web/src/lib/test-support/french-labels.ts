// Preloaded by bunfig.toml: the tests read the French texts, whatever the machine.
import { setActiveLocale } from "../i18n/active"
import { fr } from "../i18n/fr"
import { defaultTag } from "../i18n/languages"

setActiveLocale({ language: "fr", tag: defaultTag("fr"), rightToLeft: false, dictionary: fr })
