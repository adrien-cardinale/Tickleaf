import { isLanguage, LANGUAGES } from "@tickleaf/core"
import { toast } from "sonner"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { activeLanguage, LANGUAGE_NAMES } from "@/lib/i18n/locale"
import { switchLanguage } from "@/lib/i18n/switch-language"
import { labels } from "@/lib/labels"

const text = labels.settings.language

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
          <SelectTrigger className="w-48" aria-label={text.label}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {LANGUAGES.map((language) => (
              <SelectItem key={language} value={language} lang={language}>
                {LANGUAGE_NAMES[language]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </CardContent>
    </Card>
  )
}
