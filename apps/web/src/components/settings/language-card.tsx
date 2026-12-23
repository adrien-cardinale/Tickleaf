import { isLanguage } from "@tickleaf/core"
import { toast } from "sonner"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { LANGUAGE_NAMES } from "@/lib/i18n/language-names"
import { isRightToLeft } from "@/lib/i18n/languages"
import { AVAILABLE_LANGUAGES } from "@/lib/i18n/load-dictionary"
import { activeLanguage } from "@/lib/i18n/locale"
import { switchLanguage } from "@/lib/i18n/switch-language"
import { labels } from "@/lib/labels"

const text = labels.settings.language

const choices = AVAILABLE_LANGUAGES.map((language) => ({ language, name: LANGUAGE_NAMES[language] })).sort((a, b) =>
  a.name.localeCompare(b.name),
)

function changeLanguage(next: string): void {
  if (!isLanguage(next) || next === activeLanguage) return
  void switchLanguage(next).catch(() => toast.error(labels.toast.failed))
}

export function LanguageCard() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{text.title}</CardTitle>
        <CardDescription>{text.description}</CardDescription>
      </CardHeader>
      <CardContent>
        <Select defaultValue={activeLanguage} onValueChange={changeLanguage}>
          <SelectTrigger className="w-60" aria-label={text.label}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {choices.map(({ language, name }) => (
              <SelectItem key={language} value={language} lang={language} dir={isRightToLeft(language) ? "rtl" : "ltr"}>
                {name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </CardContent>
    </Card>
  )
}
