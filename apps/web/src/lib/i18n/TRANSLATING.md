# Interface texts and languages

French (`fr.ts`) defines the texts and their types, English (`en.ts`) is the source for every other language. The 38 others live in `translations/<code>.ts`. The codes are in `LANGUAGES` (`packages/core/src/types.ts`).

| You want to | Read |
| --- | --- |
| add a text to a screen | [Adding or changing a text](#adding-or-changing-a-text) |
| build a screen | [Rules for the screens](#rules-for-the-screens) |
| translate the app | [Adding a language](#adding-a-language) |

## Commands

```sh
bun run i18n:check          # every language: missing texts and errors
bun run i18n:check pl       # one language, with the warnings
bun run i18n:register       # after adding or removing a file in translations/
```

`i18n:check` fails when a text is missing or wrong. `bun run test` runs the same checks except the missing texts, so a new text does not have to wait for 38 translations: it shows in English until then.

## Adding or changing a text

1. Add the key to `fr.ts` and `en.ts`, at the same place in both.
2. Give a text with a value a function with named and typed parameters: `(name: string) =>`, `(count: number) =>`, `(names: readonly string[]) =>`, `(parent: string | null) =>`. The checker reads these types in `fr.ts`; it does not know others. A number named `index` is a rank, any other is a quantity.
3. Pass whole sentences. Do not build a sentence from pieces in a component: the order of words changes with the language.
4. Pass dates, times and numbers already written by `formatShortDate`, `formatTime`, `formatNumber` and the others of `src/lib/format.ts`. A `count` stays a number.
5. When the meaning of an existing text changes, rename its key: the old translations then show up as missing. If you keep the key, correct the translations yourself, nothing tells that they are out of date.
6. A text in a place of fixed size gets a line in `check/lengths.ts`.

## Rules for the screens

Arabic, Persian, Hebrew and Urdu mirror the whole interface.

| Do not write | Write |
| --- | --- |
| `ml-` `mr-` `pl-` `pr-` | `ms-` `me-` `ps-` `pe-` |
| `left-0` `right-0` | `start-0` `end-0` |
| `text-left` `text-right` | `text-start` `text-end` |
| `border-l` `rounded-r-lg` | `border-s` `rounded-e-lg` |
| `slide-in-from-left` | `slide-in-from-start` |

`check/physical-sides.test.ts` refuses the first column in `components` and `routes`. `left-1/2` and `left-[50%]` are fine for centering. When a side really is physical, say why in a comment that starts with `Physical side:` on the line above.

- An icon that points forward or back (chevron, arrow, skip, sign out) gets `rtl:-scale-x-100`. A check mark, a play button or a clock does not.
- A component that only knows left and right gets `sideAfter` of `locale.ts`. A horizontal movement in pixels changes sign with `isInterfaceRightToLeft`.
- Anything a person typed (task, project, label, file, member) goes in `<bdi>`, otherwise a French title moves its punctuation to the wrong side in Arabic. Names passed to a text of `labels` are already protected.
- Codes, keys and shortcuts get `dir="ltr"`.
- Leave room for text 40 % longer: `flex-wrap`, `min-w-0`, `truncate` with a `title`. No fixed width around a text.
- The first day of the week is `weekStartsOn()`, the names of days come from `weekdayName()`.
- A shortcut reads `shortcutKey(event)`, not `event.key`: the letters are elsewhere on an Arabic or Russian keyboard.

To see it without knowing Arabic, run the dev server and type in the console, then reload:

```js
localStorage.setItem("tickleaf.language", "en-XA") // 40 % longer
localStorage.setItem("tickleaf.language", "ar-XB") // 40 % longer, right to left
```

## Adding a language

1. Read `en.ts` in full, and `fr.ts` when an English text is ambiguous. Read `translations/de.ts`, the closest example. For a right-to-left language or one with many plural forms, read `translations/ar.ts`.
2. Fill in the glossary below for the language **before** translating, as a comment at the top of the new file.
3. Create `translations/<code>.ts`:

   ```ts
   import type { Translation } from "../dictionary"
   import { textTools } from "../text-tools"

   const { number, plural, list } = textTools("pl")

   export const translation: Translation = {
     // same keys and same order as en.ts
   }
   ```

4. `bun run i18n:register`, then `bun run i18n:check <code>` until there is no error. Look at each warning: "same as English" is right for `Status` in German, wrong for a forgotten text.
5. `bun run typecheck` and `bun run test`.
6. Translate the permission texts of iOS in `apps/desktop/src-tauri/gen/apple/tickleaf-desktop_iOS/<code>.lproj/InfoPlist.strings`, with the words of the language file. iOS also offers the languages that have this folder, and only those.
7. Open the app in the language at 390 and 1366 pixels: today, a task, a repeat, the settings.

Nothing else to change: the picker offers every registered language, and only the chosen one is downloaded.

### Tone

- Speak to one person, in the informal form when apps of the platform do in this language (German `du`, Spanish `tú`), in the polite form otherwise (French `vous`, Japanese です・ます). One choice for the whole file, noted in the glossary.
- Short and concrete. A button is an action: the infinitive, the imperative or the noun that apps use in this language.
- No gendered form for the user when the language allows it: "Aufgabe erledigt", not "Du hast als Nutzer…".
- An error says what happened, then what to do. No apology, no exclamation mark.
- Translate the meaning. `Upcoming` is a list of days, `Done` a state, `Open` a state in `export.open` and an action in `labels.links.open`: the path of the key tells which.

### Values and plurals

```ts
const tasks = (count: number) => plural(count, { one: "# zadanie", few: "# zadania", many: "# zadań" })
```

- `#` becomes the number, written for the region. The forms each language needs are in `plural-forms.ts`, and TypeScript asks for exactly those.
- `one` is not always 1: it is also 21 in Russian and 0 in Hindi. Write the number with `#` rather than "one", except in Arabic or Hebrew for `one` and `two`, where only that number is possible.
- Never put a name inside the forms: a `#` in it would be replaced. Write `` `${plural(count, …)}: ${name}` ``.
- Write other numbers with `number(value)`, and lists with `list(names)`.
- Every parameter appears in the text, in the order your language wants. When a case ending depends on the name, turn the sentence: `Projekt: ${name}`.
- Whole numbers of the English text stay (1 and 2 may become words).

### Repeats

`recurrence.*` texts are joined: `onDay(month(1), nth(1, "Monday"))` gives "Every month on the first Monday".

- `nth(index, "")` is also shown alone in a list: handle the empty day.
- The day is a name from the system, in the nominative. When the ordinal depends on the gender of the day, use a form that does not: `1. pondělí`, `يوم الاثنين الأول`.

### Quick add

Quick add understands French in the French interface and English in the others, plus dates in numbers (`24/12`, `24.12.`, `12/24` where the month comes first, `2026-12-24`) and times (`14:30`, `2pm`). `quickAdd.hintTokens` shows what can be typed: **do not translate `tomorrow` or `every monday`**, quick add would not read the translation. The checker tries each one. `#Project` and `@label` are free: translate the word. Give at least as many as in English.

### Characters

- The quotation marks of the language: „…“ in German, «…» in Arabic, 「…」 in Japanese. Never `"` or `'`.
- `…` in one character, `’` for the apostrophe, no long dash, no double space.
- No space before `?`, `!`, `:` or `;`, and none inside `«…»`. French is the exception: a no-break space (U+00A0) in each of these places, typed as such in `fr.ts`. The checker refuses an ordinary one, which would let the sign go alone to the next line.
- No direction marks (`\u200f`…): the app sets the direction.
- An arrow in a path (`Settings → Recovery key`) points in the direction of reading: `←` in Arabic, Persian, Hebrew and Urdu.
- Unchanged everywhere: Tickleaf, Microsoft To Do, GitHub, Claude Code, Android, iPhone, iPad, App Store, IndexedDB, CSV, APK, MCP, QR, P1 to P4, `https://`, `XXXX`.

### Lengths

`check/lengths.ts` gives the width that fits for tabs, buttons and short labels; Chinese, Japanese and Korean characters count double. Prefer a shorter word to an abbreviation.

## Glossary

One word for one thing in the whole file. Copy this table in a comment at the top of the language file, with the term chosen, as in `de.ts` and `ar.ts`.

| Term | Meaning | French | German | Arabic |
| --- | --- | --- | --- | --- |
| task | something to do | tâche | Aufgabe | مهمة |
| subtask | step of a task | sous-tâche | Teilaufgabe | مهمة فرعية |
| project | group of tasks, private or shared | projet | Projekt | مشروع |
| section | part of a project | section | Abschnitt | قسم |
| inbox | tasks without a project | boîte de réception | Eingang | الوارد |
| upcoming | view of the next days | à venir | Demnächst | القادمة |
| focus | the few tasks chosen for today | focus | Fokus | التركيز |
| matrix | Eisenhower matrix, important and urgent | matrice | Matrix | المصفوفة |
| completed | done, for a task | terminée | erledigt | مكتملة |
| overdue | due before today | en retard | überfällig | متأخرة |
| due date | day a task must be done | échéance | Fälligkeit | تاريخ الاستحقاق |
| reminder | notification at a time | rappel | Erinnerung | تذكير |
| repeat | the task comes back | répétition | Wiederholung | تكرار |
| priority | P1 to P4 | priorité | Priorität | أولوية |
| label | free tag, typed `@label` | étiquette | Etikett | تصنيف |
| place | position where a reminder shows | lieu | Ort | مكان |
| assigned to | the member who does the task | assignée à | zugewiesen an | مُسندة إلى |
| list | another word for a project, on the screens to share and import | liste | Liste | قائمة |
| group | the people who share lists together | groupe | Gruppe | مجموعة |
| step | subtask, as Microsoft To Do calls it, on the import screen | étape | Schritt | خطوة |
| account | one key and its tasks, not a login | compte | Konto | حساب |
| recovery key | the only way to read the tasks elsewhere | clé de récupération | Wiederherstellungsschlüssel | مفتاح الاسترداد |
| server | stores encrypted data only | serveur | Server | خادم |
| sync | sending and receiving the changes | synchronisation | Synchronisierung | مزامنة |
| settings | page of the app | paramètres | Einstellungen | الإعدادات |

The encryption texts are promises: keep them exact. "Only you hold the key" must not become "your data is secure".
