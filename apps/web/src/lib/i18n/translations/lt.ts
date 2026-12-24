import type { Translation } from "../dictionary"
import { textTools } from "../text-tools"

/*
 * Form of address: jūs (lower case). Quotation marks: „…“. Buttons: infinitive.
 * A name typed by a person is never declined: it stands in „…“ after its noun, or after a colon. The past tense shows
 * no gender ("pridėjo Rasa", "pridėjo Jonas"), a participle does.
 *
 * - task: užduotis (an open one is neužbaigta)
 * - subtask: antrinė užduotis
 * - project: projektas
 * - section: skiltis
 * - inbox: Gautieji
 * - upcoming: Būsimos
 * - focus: fokusas
 * - matrix: matrica
 * - completed: užbaigta
 * - overdue: vėluojanti
 * - due date: terminas
 * - reminder: priminimas
 * - repeat: kartojimas
 * - priority: prioritetas
 * - label: žyma
 * - place: vieta
 * - assigned to: priskirta
 * - list: sąrašas
 * - group: grupė
 * - step: žingsnis
 * - account: paskyra
 * - recovery key: atkūrimo raktas
 * - server: serveris
 * - sync: sinchronizavimas
 * - settings: nustatymai
 */

const { number, plural } = textTools("lt")

const tasks = (count: number) => plural(count, { one: "# užduotis", few: "# užduotys", other: "# užduočių" })

const openTasks = (count: number) =>
  plural(count, { one: "# neužbaigta užduotis", few: "# neužbaigtos užduotys", other: "# neužbaigtų užduočių" })

const completedTasks = (count: number) =>
  plural(count, { one: "# užduotis užbaigta", few: "# užduotys užbaigtos", other: "# užduočių užbaigta" })

const files = (count: number) => plural(count, { one: "# failas", few: "# failai", other: "# failų" })

const lists = (count: number) => plural(count, { one: "# sąrašas", few: "# sąrašai", other: "# sąrašų" })

const everyWeek = (interval: number) =>
  interval === 1
    ? "Kas savaitę"
    : plural(interval, { one: "Kas # savaitę", few: "Kas # savaites", other: "Kas # savaičių" })

type Rank = { name: string; masculine: string; feminine: string }

const RANKS: Readonly<Record<number, Rank>> = {
  1: { name: "pirmasis", masculine: "pirmąjį", feminine: "pirmąją" },
  2: { name: "antrasis", masculine: "antrąjį", feminine: "antrąją" },
  3: { name: "trečiasis", masculine: "trečiąjį", feminine: "trečiąją" },
  4: { name: "ketvirtasis", masculine: "ketvirtąjį", feminine: "ketvirtąją" },
}

const LAST: Rank = { name: "paskutinis", masculine: "paskutinį", feminine: "paskutinę" }

/** "pirmadienis" gives "pirmadienį", "darbo diena" gives "darbo dieną". */
function onDays(days: string): string {
  return days.replaceAll("dienis", "dienį").replaceAll("diena", "dieną")
}

function onNthDay(index: number, day: string): string {
  const rank = RANKS[index] ?? LAST
  if (day.includes(" ir ")) return `${rank.feminine} iš dienų (${day})`
  return `${day.endsWith("diena") ? rank.feminine : rank.masculine} ${onDays(day)}`
}

const MONTHS: Readonly<Record<string, string>> = {
  sausis: "sausio",
  vasaris: "vasario",
  kovas: "kovo",
  balandis: "balandžio",
  gegužė: "gegužės",
  birželis: "birželio",
  liepa: "liepos",
  rugpjūtis: "rugpjūčio",
  rugsėjis: "rugsėjo",
  spalis: "spalio",
  lapkritis: "lapkričio",
  gruodis: "gruodžio",
}

export const translation: Translation = {
  app: {
    name: "Tickleaf",
  },
  common: {
    close: "Uždaryti",
  },
  boot: {
    opening: "Atidaromos jūsų užduotys…",
    openFailed: "Nepavyko atidaryti vietinės duomenų bazės",
    noIndexedDb:
      "Naršyklės saugykla (IndexedDB) nepasiekiama. Išjunkite privatųjį naršymą arba leiskite šiai svetainei saugoti duomenis.",
    retry: "Bandyti dar kartą",
    unexpected: "Netikėta klaida",
    saveFailed: "Nepavyko išsaugoti įrenginyje, bandoma dar kartą. Neuždarykite programos.",
    blockedTitle: "Tickleaf jau atidaryta kitame skirtuke",
    blockedDescription: "Tęskite tame skirtuke arba jį uždarykite: tada Tickleaf pati atsidarys čia.",
    newerDatabase:
      "Jūsų užduotys buvo atvertos naujesne Tickleaf versija. Atnaujinkite programą arba įkelkite puslapį iš naujo. Niekas neprarasta.",
    storageFull:
      "Šiame įrenginyje nepakanka vietos. Atlaisvinkite jos ir bandykite dar kartą. Jūsų užduotys tebėra čia.",
    olderChanges:
      "Kai kurie senesne Tickleaf versija atlikti pakeitimai susiję su užduotimis ar sąrašais, kurie vėliau buvo ištrinti arba bendrinami. Pakeistos užduotys sugrįžo, į „Gautuosius“, jei jų sąrašo nebėra. Kiti iš šių pakeitimų neišsaugoti.",
  },
  nav: {
    views: "Apžvalga",
    inbox: "Gautieji",
    today: "Šiandien",
    focus: "Fokusas",
    upcoming: "Būsimos",
    matrix: "Matrica",
    completed: "Užbaigtos",
    projects: "Projektai",
    newProject: "Naujas projektas",
    projectName: "Projekto pavadinimas",
    projectNamePlaceholder: "Projekto pavadinimas, tada Enter",
    subprojectNamePlaceholder: "Vidinio projekto pavadinimas, tada Enter",
    expandProject: (name) => `Išskleisti „${name}“`,
    collapseProject: (name) => `Suskleisti „${name}“`,
    settings: "Nustatymai",
    more: "Daugiau",
    openMenu: "Atidaryti meniu",
    breadcrumb: "Kelias iki puslapio",
    drawerTitle: "Naršymas",
    drawerDescription: "Apžvalga ir projektai.",
  },
  colors: {
    gray: "Pilka",
    red: "Raudona",
    orange: "Oranžinė",
    yellow: "Geltona",
    green: "Žalia",
    teal: "Žalsvai mėlyna",
    blue: "Mėlyna",
    indigo: "Indigo",
    purple: "Violetinė",
    pink: "Rožinė",
  },
  search: {
    label: "Paieška",
    placeholder: "Ieškoti šiame puslapyje…",
  },
  shortcuts: {
    title: "Spartieji klavišai",
    description: "Jie neveikia, kol rašote lauke.",
    groups: {
      navigation: "Naršymas",
      tasks: "Užduotys",
      general: "Bendrieji",
    },
    sequence: "tada",
    or: "arba",
    keys: {
      enter: "Enter",
      escape: "Esc",
      down: "↓",
      up: "↑",
      click: "Spustelėjimas",
      shift: "Shift",
    },
    goInbox: "Atidaryti gautuosius",
    goToday: "Atidaryti šiandienos užduotis",
    goFocus: "Atidaryti fokusą",
    goUpcoming: "Atidaryti būsimas užduotis",
    goMatrix: "Atidaryti Eisenhowerio matricą",
    goCompleted: "Atidaryti užbaigtas užduotis",
    goSettings: "Atidaryti nustatymus",
    focusQuickAdd: "Pridėti užduotį",
    nextTask: "Kita užduotis",
    previousTask: "Ankstesnė užduotis",
    openTask: "Atidaryti užduotį",
    toggleTask: "Užbaigti arba grąžinti užduotį",
    selectTask: "Pasirinkti užduotį arba atšaukti pasirinkimą",
    clearSelection: "Atšaukti visų užduočių pasirinkimą",
    focusSearch: "Atidaryti paiešką",
    leaveField: "Išvalyti paiešką arba išeiti iš lauko",
    toggleSidebar: "Rodyti arba slėpti šoninę juostą",
    showShortcuts: "Rodyti sparčiuosius klavišus",
  },
  theme: {
    title: "Tema",
    light: "Šviesi",
    dark: "Tamsi",
    system: "Kaip sistemoje",
  },
  quickAdd: {
    label: "Pridėti užduotį",
    placeholder: "Pridėti užduotį…",
    placeholderToday: "Užduotis šiandienai…",
    placeholderProject: (project) => `Pridėti užduotį į „${project}“…`,
    submit: "Pridėti",
    hintLabel: "Ką galima nurodyti",
    hintTokens: [
      "2026-12-24",
      "14:30",
      "tomorrow",
      "every monday and thursday",
      "!focus",
      "p1…p4",
      "#Projektas",
      "@žyma",
    ],
  },
  views: {
    today: {
      title: "Šiandien",
      overdue: "Vėluojančios",
      reschedule: "Perkelti į šiandieną",
      section: "Šiandien",
      emptyAfterOverdue: "Daugiau šiandien nieko nesuplanuota.",
      empty: "Laisva diena. Pridėkite užduotį arba pailsėkite.",
    },
    focus: {
      title: "Fokusas",
      description: (count, limit) => `${number(count)} iš ${number(limit)}`,
      overLimit: (count, limit) =>
        `Fokuse yra ${tasks(count)}. Jei jų daugiau nei ${number(limit)}, palikite tik tai, kas svarbiausia.`,
      section: "Mano diena",
      empty: "Pasirinkite nuo 3 iki 5 šios dienos užduočių ir pradėkite fokuso sesiją.",
      suggestions: "Pasiūlymai",
      addAll: "Įtraukti visas į fokusą",
      start: "Pradėti",
    },
    upcoming: {
      title: "Būsimos",
      description: "Artimiausios 7 dienos, tada visa kita.",
      emptyDay: "Nieko nesuplanuota.",
      later: "Vėliau",
      empty: "Būsimų terminų nėra.",
    },
    matrix: {
      title: "Eisenhowerio matrica",
      description: "Svarbu: prioritetas P1 arba P2. Skubu: terminas baigiasi per 2 dienas arba jau praėjo.",
      quadrants: {
        doFirst: { title: "Skubu ir svarbu", action: "Atlikti", empty: "Nėra nieko skubaus ir svarbaus." },
        schedule: { title: "Svarbu, bet neskubu", action: "Suplanuoti", empty: "Nėra ko planuoti." },
        delegate: { title: "Skubu, bet nesvarbu", action: "Perduoti", empty: "Nėra ko perduoti." },
        eliminate: { title: "Neskubu ir nesvarbu", action: "Atsisakyti", empty: "Nėra ko atsisakyti." },
      },
    },
    completed: {
      title: "Užbaigtos",
      description: completedTasks,
      section: "Istorija",
      empty: "Užbaigtų užduočių dar nėra.",
      restore: "Grąžinti",
    },
    inbox: {
      title: "Gautieji",
      description: "Užduotys be projekto, kurias reikia sutvarkyti.",
      section: "Sutvarkyti",
      empty: "Gautųjų nėra. Puikus darbas.",
    },
    project: {
      fallbackTitle: "Projektas",
      description: openTasks,
      section: "Užduotys",
      distribution: (parts) => `Pasiskirstymas: ${parts.join(", ")}`,
      empty: "Šiame projekte neužbaigtų užduočių nėra.",
      notFound: "Tokio projekto nėra arba jis perkeltas į archyvą.",
      backToInbox: "Atidaryti gautuosius",
      actions: "Projekto veiksmai",
      rename: "Pervardyti",
      renameLabel: "Projekto pavadinimas",
      renameTitle: "Pervardyti projektą",
      save: "Išsaugoti",
      archive: "Archyvuoti",
      archiveTitle: "Archyvuoti šį projektą?",
      archiveDescription:
        "Projektas ir jo vidiniai projektai dings iš šoninės juostos. Neužbaigtos jų užduotys grįš į gautuosius.",
      cancel: "Atšaukti",
      addSubproject: "Pridėti vidinį projektą",
      newSubproject: "Naujas vidinis projektas",
      newSubprojectDescription: (parent) => `Vidinis projektas atsiras projekte „${parent}“.`,
      color: "Spalva",
      move: "Perkelti į…",
      moveTitle: "Perkelti projektą",
      moveDescription: (name) => `Pasirinkite, kuriame projekte bus „${name}“.`,
      moveToRoot: "Jokiame (aukščiausias lygis)",
      subprojects: "Vidiniai projektai",
      subprojectCount: openTasks,
    },
    section: {
      add: "Pridėti skiltį",
      nameLabel: "Skilties pavadinimas",
      namePlaceholder: "Skilties pavadinimas, tada Enter",
      actions: (name) => `Skilties „${name}“ veiksmai`,
      rename: "Pervardyti",
      delete: "Ištrinti",
      addTask: "Pridėti užduotį",
      addTaskPlaceholder: (name) => `Pridėti užduotį į „${name}“…`,
    },
    emptySection: "Čia nieko nėra.",
  },
  task: {
    complete: (title) => `Užbaigti: ${title}`,
    reopen: (title) => `Grąžinti: ${title}`,
    untitled: "Be pavadinimo",
    subtaskProgress: (done, total) =>
      `Užbaigta ${number(done)} iš ${plural(total, {
        one: "# antrinės užduoties",
        few: "# antrinių užduočių",
        other: "# antrinių užduočių",
      })}`,
    dragHandle: (title) => `Perkelti užduotį: ${title}`,
    menu: {
      open: "Atidaryti",
      complete: "Užbaigti",
      reopen: "Grąžinti",
      due: "Terminas",
      noDue: "Be termino",
      priority: "Prioritetas",
      project: "Projektas",
      repeat: "Kartojimas",
      labels: "Žymos",
      newLabel: "Nauja žyma…",
      delete: "Ištrinti",
      select: "Pasirinkti",
      deselect: "Atšaukti pasirinkimą",
      focus: "Įtraukti į fokusą",
      unfocus: "Pašalinti iš fokuso",
    },
  },
  selection: {
    toolbar: "Veiksmai su pasirinktomis užduotimis",
    count: (count) =>
      plural(count, {
        one: "Pasirinkta # užduotis",
        few: "Pasirinktos # užduotys",
        other: "Pasirinkta # užduočių",
      }),
    select: (title) => `Pasirinkti: ${title}`,
    clear: "Atšaukti pasirinkimą",
  },
  reorder: {
    instructions:
      "Norėdami perkelti užduotį, paspauskite tarpo klavišą arba Enter. Judinkite ją rodyklėmis aukštyn ir žemyn. Dar kartą paspauskite tarpo klavišą arba Enter, kad paliktumėte ją naujoje vietoje, arba Escape, kad atšauktumėte.",
    picked: (title, position, total) => `Užduotis paimta: ${title}. Vieta ${number(position)} iš ${number(total)}.`,
    moved: (title, position, total) => `Užduotis perkelta: ${title}. Vieta ${number(position)} iš ${number(total)}.`,
    dropped: (title, position, total) => `Užduotis padėta: ${title}. Vieta ${number(position)} iš ${number(total)}.`,
    cancelled: (title) => `Perkėlimas atšauktas. Užduotis vėl savo vietoje: ${title}.`,
  },
  due: {
    today: "Šiandien",
    tomorrow: "Rytoj",
    yesterday: "Vakar",
    savedTime: (time, zone) => `${time} (${zone})`,
  },
  detail: {
    title: "Užduotis",
    description: "Pakeiskite užduotį. Pakeitimai išsaugomi automatiškai.",
    fieldTitle: "Pavadinimas",
    fieldDescription: "Aprašas",
    descriptionPlaceholder: "Pastabos, nuorodos, išsamesnė informacija…",
    fieldSubtasks: "Antrinės užduotys",
    subtaskPlaceholder: "Pridėkite antrinę užduotį, tada Enter",
    subtaskTitle: "Antrinės užduoties pavadinimas",
    deleteSubtask: (title) => `Ištrinti antrinę užduotį: ${title}`,
    fieldDue: "Terminas",
    fieldDueTime: "Laikas",
    clearDueTime: "Pašalinti laiką",
    dueTimeSavedIn: (time, zone) => `Išsaugota kaip ${time} (${zone}).`,
    fieldPriority: "Prioritetas",
    fieldFocus: "Fokusas",
    focusToday: "Šiandien fokuse",
    fieldRecurrence: "Kartojimas",
    fieldReminder: "Priminimas",
    reminderNone: "Be priminimo",
    reminderBefore: (minutes) => {
      if (minutes === 0) return "Suėjus terminui"
      if (minutes % 1440 === 0) {
        return plural(minutes / 1440, { one: "Prieš # dieną", few: "Prieš # dienas", other: "Prieš # dienų" })
      }
      if (minutes % 60 === 0) return `Prieš ${number(minutes / 60)} val.`
      return `Prieš ${number(minutes)} min.`
    },
    reminderCustom: (date) => `Priminti: ${date}`,
    reminderPast: "Šio priminimo laikas jau praėjo.",
    reminderWebHint: "Priminimai su garsu veikia kompiuterio, iPhone ir Android programose.",
    fieldPlace: "Vieta",
    fieldProject: "Projektas",
    fieldSection: "Skiltis",
    noSection: "Be skilties",
    inbox: "Gautieji",
    created: (date) => `Sukurta: ${date}`,
    completed: (date) => `Užbaigta: ${date}`,
    delete: "Ištrinti užduotį",
    confirm: "Patvirtinti",
  },
  recurrence: {
    none: "Nesikartoja",
    day: (interval) =>
      interval === 1 ? "Kasdien" : plural(interval, { one: "Kas # dieną", few: "Kas # dienas", other: "Kas # dienų" }),
    weekday: (interval) =>
      interval === 1
        ? "Kiekvieną darbo dieną"
        : plural(interval, { one: "Kas # darbo dieną", few: "Kas # darbo dienas", other: "Kas # darbo dienų" }),
    week: everyWeek,
    month: (interval) =>
      interval === 1
        ? "Kas mėnesį"
        : plural(interval, { one: "Kas # mėnesį", few: "Kas # mėnesius", other: "Kas # mėnesių" }),
    year: (interval) =>
      interval === 1 ? "Kasmet" : plural(interval, { one: "Kas # metus", few: "Kas # metus", other: "Kas # metų" }),
    onWeekdays: (interval, days) =>
      interval === 1 ? `Kiekvieną ${onDays(days)}` : `${everyWeek(interval)}, ${onDays(days)}`,
    nth: (index, day) => (day === "" ? (RANKS[index] ?? LAST).name : onNthDay(index, day)),
    anyDay: "diena",
    workday: "darbo diena",
    weekendDay: "savaitgalio diena",
    onDay: (rule, day) => `${rule}, ${day}`,
    onDayOfMonth: (rule, day, month) => `${rule}, ${MONTHS[month] ?? month} ${day}`,
    until: (rule, date) => `${rule}, iki ${date}`,
    remaining: (rule, count) =>
      count === 1
        ? `${rule}, paskutinis kartas`
        : `${rule}, ${plural(count, { one: "dar # kartą", few: "dar # kartus", other: "dar # kartų" })}`,
    custom: "Tinkinti…",
    customTitle: "Tinkintas kartojimas",
    customDescription: "Pasirinkite, kada užduotis vėl pasirodys.",
    every: "Dažnumas",
    interval: "Intervalas",
    unit: "Vienetas",
    units: {
      day: (count) => plural(count, { one: "diena", few: "dienos", other: "dienų" }),
      weekday: (count) => plural(count, { one: "darbo diena", few: "darbo dienos", other: "darbo dienų" }),
      week: (count) => plural(count, { one: "savaitė", few: "savaitės", other: "savaičių" }),
      month: (count) => plural(count, { one: "mėnuo", few: "mėnesiai", other: "mėnesių" }),
      year: (count) => plural(count, { one: "metai", few: "metai", other: "metų" }),
    },
    weekdays: "Savaitės dienos",
    monthDay: "Mėnesio diena",
    sameDay: (day) => `Mėnesio ${number(day)} dieną`,
    sameDate: "Tą pačią datą",
    nthDay: "Tam tikrą savaitės dieną",
    nthIndex: "Kelinta iš eilės",
    nthName: "Diena",
    ends: "Pabaiga",
    endNever: "Niekada",
    endOn: "Tam tikrą dieną",
    endAfter: "Po kelių kartų",
    endDate: "Pabaigos data",
    endCount: "Kiek kartų, įskaitant šį",
    nextDates: (dates) => `Kitos datos: ${dates}`,
    onlyOnce: "Po šio karto užduotis nebepasirodys.",
    cancel: "Atšaukti",
    save: "Atlikta",
  },
  reminders: {
    body: "Tickleaf priminimas",
    permissionDenied: "Pranešimai išjungti",
    permissionHint: "Įrenginio nustatymuose leiskite Tickleaf siųsti pranešimus.",
    exact: {
      title: "Priminimai tiksliu laiku",
      needed:
        "Kad primintų tiksliu laiku, Tickleaf reikia Android leidimo. Be jo priminimas gali vėluoti iki valandos. Įjunkite jį puslapyje „Signalai ir priminimai“.",
      open: "Atidaryti Android nustatymus",
      openFailed: "Nepavyksta atidaryti Android nustatymų",
      later: "Vėliau",
      on: "Priminimai ateina tiksliu laiku.",
    },
  },
  places: {
    nearby: "Netoli manęs",
    onSite: "Esate vietoje",
    useMyPosition: "Naudoti mano vietovę",
    chooseOnMap: "Pasirinkti žemėlapyje",
    mapHint: "Ieškokite adreso arba palieskite žemėlapį, kad nurodytumėte vietą.",
    searchPlaceholder: "Įveskite adresą",
    search: "Ieškoti",
    searching: "Ieškoma…",
    noResults: "Nieko nerasta",
    searchFailed: "Paieška nepavyko. Patikrinkite ryšį.",
    confirm: "Atlikta",
    cancel: "Atšaukti",
    remove: "Pašalinti vietą",
    latitude: "Platuma",
    longitude: "Ilguma",
    label: "Vietos pavadinimas",
    labelPlaceholder: "Vietos pavadinimas (neprivaloma)",
    radius: "Spindulys",
    meters: (value) => `${value} m`,
    kilometers: (value) => `${value} km`,
    coordinates: (latitude, longitude) => `${latitude},${longitude}`,
    body: "Atvykote į vietą",
    bodyAt: (label) => `Atvykote į vietą: ${label}`,
    permissionDenied: "Nėra prieigos prie vietovės",
    permissionHint: "Įrenginio nustatymuose leiskite Tickleaf naudoti vietovę.",
    unavailable: "Nepavyksta nustatyti vietovės",
    unavailableHint: "Įrenginyje įjunkite vietovės nustatymą ir grįžkite į Tickleaf.",
    iosHint: "iPhone ir iPad įrenginiuose pranešimas atvykus rodomas tik tada, kai Tickleaf atidaryta.",
    webHint: "Vietovė veikia iPhone ir Android programose bei naršyklėje.",
    backgroundDenied: "Kai programa uždaryta, atvykus nebus pranešta",
    backgroundHint:
      "Kad atvykus būtų pranešta ir tada, kai programa uždaryta, įrenginio nustatymuose leiskite visada naudoti vietovę.",
    settingsTitle: "Vietos",
    settingsDescription: "Android praneš, kai atsidursite netoli užduoties vietos, net jei Tickleaf uždaryta.",
    backgroundGranted: "Atvykus bus pranešta, net jei programa uždaryta",
    backgroundPrompt: "Leisti pranešti atvykus",
    activeCount: (count) =>
      count === 0
        ? "Nestebima nė viena vieta"
        : plural(count, { one: "Stebima # vieta", few: "Stebimos # vietos", other: "Stebima # vietų" }),
    permissionFailed: "Nepavyko patikrinti leidimo",
    favorites: "Mėgstamos vietos",
    favoritesDescription: "Vietos, kurias galite iškart naudoti užduotyse.",
    addFavorite: "Pridėti vietą",
    saveAsFavorite: "Pridėti prie mėgstamų",
    alreadyFavorite: "Jau tarp mėgstamų",
    favoriteSaved: "Vieta pridėta prie mėgstamų",
    pickFavorite: "Pasirinkti mėgstamą vietą",
    noFavorites: "Mėgstamų vietų dar nėra.",
    removeFavorite: "Ištrinti šią vietą",
    defaultFavoriteLabel: "Nauja vieta",
  },
  labels: {
    title: "Žymos",
    add: "Pridėti žymą",
    name: "Žymos pavadinimas",
    placeholder: "Pridėkite žymą, tada Enter",
    remove: (name) => `Pašalinti žymą „${name}“`,
    show: (name) => `Rodyti užduotis su žyma „${name}“`,
    onTask: (names) => `Žymos: ${names}`,
    section: "Užduotys",
    count: openTasks,
    empty: "Neužbaigtų užduočių su šia žyma nėra.",
    addTask: (name) => `Pridėti užduotį su žyma „${name}“…`,
  },
  links: {
    title: "Nuorodos",
    add: "Pridėti nuorodą",
    placeholder: "https://…",
    invalid: "Šios nuorodos atidaryti negalima. Įklijuokite adresą, kuris prasideda https://.",
    open: (title) => `Atidaryti „${title}“`,
    openFailed: "Nepavyko atidaryti nuorodos",
    blocked: (title) => `Tokios nuorodos nepalaikomos: ${title}`,
    remove: (title) => `Pašalinti nuorodą „${title}“`,
  },
  files: {
    title: "Failai",
    add: "Pridėti failą",
    adding: "Pridedama…",
    open: (name) => `Atidaryti „${name}“`,
    save: (name) => `Išsaugoti „${name}“`,
    remove: (name) => `Ištrinti „${name}“`,
    detail: (type, size) => `${type} · ${size}`,
    fallbackType: "Failas",
    count: files,
    saved: "Failas išsaugotas",
    removed: "Failas ištrintas",
    removeFailed: (name) => `Nepavyko ištrinti „${name}“`,
    failed: (name) => `Nepavyko pridėti „${name}“`,
    openFailed: "Nepavyko atidaryti failo",
    saveFailed: "Nepavyko išsaugoti failo",
    waiting: "Laukia siuntimo",
    missing: "Dar nepasiekiamas",
    previewDescription: "Failo peržiūra.",
    unnamed: "Failas",
    errors: {
      unsupported:
        "Serveris dar nepalaiko failų. Kol jis nebus atnaujintas, failai liks tame įrenginyje, kuriame buvo pridėti.",
      quota: "Serveryje failams nebepakanka vietos. Jie liks tame įrenginyje, kuriame buvo pridėti.",
      waiting: "Failai bus išsiųsti po pirmojo užduočių sinchronizavimo.",
      missing: "Šis failas dar nepasiekiamas. Pirmiausia jį turi išsiųsti įrenginys, kuriame jis yra.",
      corrupt: "Failas gautas sugadintas arba pakeistas. Jis nebuvo atidarytas.",
      storageFull: "Šiame įrenginyje nepakanka vietos failui išsaugoti.",
      tooLarge: (maxMegabytes) => `Failas per didelis: ne daugiau kaip ${number(maxMegabytes)} MB.`,
      interrupted: "Siuntimas nutrūko. Jis bus tęsiamas vėliau.",
    },
  },
  assignee: {
    title: "Kam priskirta",
    none: "Niekam",
    onTask: (name) => `Priskirta: ${name}`,
  },
  priority: {
    1: "P1 · Skubus",
    2: "P2 · Aukštas",
    3: "P3 · Įprastas",
    4: "P4 · Žemas",
  },
  toast: {
    undo: "Anuliuoti",
    completed: "Užduotis užbaigta",
    repeated: (due) => `Kitas kartas: ${due}`,
    reopened: "Užduotis grąžinta",
    added: "Užduotis pridėta",
    addedWith: (where) => `Pridėta: ${where}`,
    deleted: "Užduotis ištrinta",
    completedMany: completedTasks,
    reopenedMany: (count) =>
      plural(count, { one: "# užduotis grąžinta", few: "# užduotys grąžintos", other: "# užduočių grąžinta" }),
    updatedMany: (count) =>
      plural(count, { one: "# užduotis pakeista", few: "# užduotys pakeistos", other: "# užduočių pakeista" }),
    deletedMany: (count) =>
      plural(count, { one: "# užduotis ištrinta", few: "# užduotys ištrintos", other: "# užduočių ištrinta" }),
    focused: (count) => `Fokuse yra ${tasks(count)}`,
    unfocused: (count) =>
      plural(count, {
        one: "# užduotis pašalinta iš fokuso",
        few: "# užduotys pašalintos iš fokuso",
        other: "# užduočių pašalinta iš fokuso",
      }),
    rescheduled: (count) =>
      plural(count, { one: "# užduotis perkelta", few: "# užduotys perkeltos", other: "# užduočių perkelta" }),
    projectCreated: (name) => `Projektas „${name}“ sukurtas`,
    projectArchived: (name) => `Projektas „${name}“ perkeltas į archyvą`,
    projectArchivedWithSubprojects: (name, count) =>
      `Į archyvą perkeltas projektas „${name}“ ir ${plural(count, {
        one: "# vidinis projektas",
        few: "# vidiniai projektai",
        other: "# vidinių projektų",
      })}`,
    projectMoved: (name, parent) =>
      parent === null
        ? `Projektas „${name}“ perkeltas į aukščiausią lygį`
        : `Projektas „${name}“ perkeltas į projektą „${parent}“`,
    sectionDeleted: (name) => `Skiltis „${name}“ ištrinta`,
    failed: "Nepavyko",
  },
  focusSession: {
    title: "Fokuso sesija",
    description: "Po vieną užduotį. Tarpo klavišas: pristabdyti arba tęsti. X: užbaigti. N: praleisti. Esc: išeiti.",
    position: (current, total) => `${number(current)} / ${number(total)}`,
    timer: "Laikmatis",
    durations: "Trukmė",
    minutes: (count) => `${number(count)} min.`,
    start: "Pradėti",
    pause: "Pristabdyti",
    resume: "Tęsti",
    reset: "Nustatyti iš naujo",
    timeUp: "Laikas baigėsi",
    complete: "Užbaigti",
    skip: "Praleisti",
    unfocus: "Pašalinti iš fokuso",
    quit: "Išeiti",
    allDone: "Viskas atlikta",
    allDoneDescription: "Šiandien fokuse užduočių nebėra.",
  },
  pwa: {
    updateReady: "Yra naujinys",
    reload: "Įkelti iš naujo",
    offlineReady: "Dabar Tickleaf veikia ir neprisijungus",
  },
  notFound: {
    title: "Puslapis nerastas",
    description: "Šiuo adresu nieko nėra.",
    back: "Grįžti į šiandieną",
  },
  error: {
    title: "Klaida",
    loadFailed: "Nepavyko parodyti šio puslapio",
  },
  onboarding: {
    intro: "Jūsų užduotys lieka šiame įrenginyje ir yra užšifruotos raktu, kurį turite tik jūs.",
    start: "Pradėti naudoti Tickleaf",
    alreadyHaveKey: "Jau turiu raktą",
    warningTitle: "Užsirašykite šį raktą dabar",
    warningDescription: "Tik su juo atidarysite savo užduotis kitame įrenginyje. Niekas negalės jo atkurti už jus.",
    copy: "Kopijuoti",
    copied: "Raktas nukopijuotas",
    copyFailed: "Nepavyko nukopijuoti: pažymėkite raktą patys",
    savedConfirm: "Raktą užsirašiau",
    continue: "Tęsti",
    back: "Atgal",
    yourKey: "Atkūrimo raktas",
    keyPlaceholder: "XXXX-XXXX-XXXX-…",
    restore: "Naudoti šį raktą",
    serverLabel: "Serverio adresas",
    serverPlaceholder: "https://tickleaf.example.com",
    serverHint: "Neprivaloma. Palikite tuščią, jei užduotis norite laikyti tik šiame įrenginyje.",
    invalidServer: "Netinkamas serverio adresas: jis turi prasidėti http:// arba https://",
    saveFailed: "Nepavyko išsaugoti rakto",
    keyGenerationFailed: "Šioje naršyklėje rakto sukurti negalima",
    scan: {
      action: "Nuskaityti QR kodą",
      scanning: "Nuskaitoma…",
      aim: "Nutaikykite rėmelį į QR kodą",
      hint: "Jau nustatytame įrenginyje: Nustatymai → Atkūrimo raktas → Rodyti QR kodą.",
      cameraDenied: "Nėra prieigos prie kameros: leiskite ją, kad galėtumėte nuskaityti QR kodą",
      failed: "Nuskaitymas nutrauktas",
      settingsTitle: "Atidaryti nustatymus ir leisti naudoti kamerą?",
      settingsDescription:
        "Prieiga prie kameros buvo uždrausta. Leiskite ją įrenginio nustatymuose, kad galėtumėte nuskaityti QR kodą.",
      openSettings: "Atidaryti nustatymus",
    },
    openedLink: {
      title: "Atidaryti šią paskyrą šiame įrenginyje?",
      description:
        "Atidarėte įrenginio susiejimo nuorodą. Tęskite tik tada, jei ji gauta iš jūsų pačių įrenginio: ją sukūręs žmogus gali skaityti visas šios paskyros užduotis.",
      confirm: "Atidaryti šią paskyrą",
      failed: "Šios susiejimo nuorodos naudoti negalima",
    },
  },
  sync: {
    indicator: "Sinchronizavimas",
    syncNow: "Sinchronizuoti dabar",
    report: (pulled, pushed) => `Gauta: ${number(pulled)}, išsiųsta: ${number(pushed)}`,
    state: {
      local: "Tik šiame įrenginyje",
      syncing: "Sinchronizuojama…",
      offline: "Nėra ryšio",
      error: "Sinchronizavimo klaida",
      upToDate: "Viskas sinchronizuota",
      never: "Dar nesinchronizuota",
      syncedAgo: (when) => `Sinchronizuota ${when}`,
      pending: (count) =>
        count === 0
          ? "Nėra ko siųsti"
          : plural(count, {
              one: "# pakeitimas laukia siuntimo",
              few: "# pakeitimai laukia siuntimo",
              other: "# pakeitimų laukia siuntimo",
            }),
    },
    errors: {
      network: "Serveris nepasiekiamas. Pakeitimai lieka šiame įrenginyje.",
      unauthorized: "Prieiga uždrausta: raktas netinka šiai paskyrai serveryje.",
      registrationClosed: "Šis serveris nepriima naujų paskyrų.",
      quota: "Šiai paskyrai skirta vieta serveryje baigėsi.",
      tooManyRequests: "Serveriui išsiųsta per daug užklausų. Sinchronizavimas bus tęsiamas po kelių minučių.",
      accountDeleted:
        "Ši paskyra ištrinta iš serverio. Jūsų užduotys lieka šiame įrenginyje, bet nebesinchronizuojamos.",
      serverStatus: (status) => `Serveris atsakė klaida ${status}.`,
      invalidResponse: "Netikėtas serverio atsakymas.",
      unreadable: (seq) =>
        `Nepavyko perskaityti įrašo ${seq}: raktas netinka arba duomenys sugadinti. Sinchronizavimas sustabdytas.`,
      newerVersion: (seq) => `Įrašą ${seq} sukūrė naujesnė Tickleaf versija. Atnaujinkite programą.`,
      invalidEntry: (seq) => `Įrašas ${seq} netinkamai sudarytas. Sinchronizavimas sustabdytas.`,
      tooLarge: (count) =>
        `${plural(count, {
          one: "# elementas per didelis, kad būtų sinchronizuotas, ir lieka",
          few: "# elementai per dideli, kad būtų sinchronizuoti, ir lieka",
          other: "# elementų yra per dideli, kad būtų sinchronizuoti, ir lieka",
        })} šiame įrenginyje: sutrumpinkite aprašą (ne daugiau kaip ${number(6)} MB). Visa kita sinchronizuota.`,
      unexpected: "Netikėta sinchronizavimo klaida",
    },
  },
  settings: {
    title: "Nustatymai",
    cancel: "Atšaukti",
    language: {
      title: "Kalba",
      description: "Programos kalba šiame įrenginyje. Pakeitus kalbą, programa paleidžiama iš naujo.",
      label: "Programos kalba",
    },
    sync: {
      title: "Sinchronizavimas",
      configuredDescription: "Jūsų užduotys užšifruojamos šiame įrenginyje, prieš siunčiant jas į serverį.",
      unconfiguredDescription: "Serveris nenustatytas: jūsų užduotys lieka tik šiame įrenginyje.",
      status: "Būsena",
      lastSync: "Paskutinis sinchronizavimas",
      pending: "Laukia siuntimo",
      server: "Serveris",
      sameOrigin: "Šis serveris",
      none: "Nenurodytas",
      error: "Paskutinė klaida",
      serverSave: "Išsaugoti",
      serverSaved: "Serverio adresas išsaugotas",
    },
    recoveryKey: {
      title: "Atkūrimo raktas",
      description: "Tik šis raktas atidaro jūsų užduotis kitame įrenginyje. Laikykite jį saugioje vietoje.",
      showKey: "Rodyti atkūrimo raktą",
      keyWarningTitle: "Rodyti raktą?",
      keyWarning:
        "Kiekvienas, kas pamatys šį raktą, galės skaityti visas jūsų užduotis. Įsitikinkite, kad niekas nežiūri į jūsų ekraną.",
      reveal: "Rodyti",
      hideKey: "Slėpti raktą",
    },
    deviceLink: {
      noServerTitle: "Nėra sinchronizavimo serverio",
      noServerDescription:
        "Pirmiausia prijunkite šį įrenginį prie serverio: be jo abu įrenginiai turės tą patį raktą, bet ne tas pačias užduotis.",
      secretTitle: "Šiame QR kode yra jūsų šifravimo raktas",
      secretDescription:
        "Kiekvienas, kas jį nufotografuos, galės skaityti visas jūsų užduotis. Rodykite jį tik savo įrenginiui, tada paslėpkite.",
      steps: "Pirmą kartą atidarę iPhone arba Android programą, pasirinkite „Nuskaityti QR kodą“.",
      show: "Rodyti QR kodą",
      hide: "Slėpti QR kodą",
      buildFailed: "Nepavyko sukurti QR kodo",
    },
    updates: {
      title: "Naujiniai",
      description: {
        web: "Tickleaf atsinaujina pati. Galite patikrinti ir dabar.",
        desktop: "Tickleaf ieško naujų versijų ir jas įdiegia vienu spustelėjimu.",
        android: "Naujos versijos atsisiunčiamos kaip APK ir įdiegiamos ant esamos programos.",
        ios: "Naujas versijas įdiegia App Store.",
      },
      installedVersion: "Įdiegta versija",
      check: "Ieškoti naujinių",
      checking: "Tikrinama…",
      upToDate: "Naujinių nerasta",
      unavailable: "Čia patikrinti negalima",
      checkFailed: "Nepavyko patikrinti, ar yra naujinių",
      releaseUnavailable: "Nepavyko sužinoti naujausios versijos",
      available: (version) => `Galima įdiegti versiją ${version}`,
      install: "Įdiegti ir paleisti iš naujo",
      installing: (percent) => (percent === null ? "Įdiegiama…" : `Įdiegiama… ${number(percent)} %`),
      installFailed: "Nepavyko įdiegti naujinio",
      downloadApk: "Atsisiųsti APK",
      openRelease: "Peržiūrėti versiją GitHub",
      openFailed: "Nepavyko atidaryti nuorodos",
    },
    accounts: {
      title: "Paskyros",
      description: "Kiekviena paskyra turi savo raktą ir savo užduotis. Vienu metu atidaryta tik viena paskyra.",
      active: "Atidaryta",
      open: "Atidaryti",
      rename: "Pervardyti",
      renameTitle: "Pervardyti paskyrą",
      renameLabel: "Paskyros pavadinimas",
      save: "Išsaugoti",
      renamed: "Paskyra pervardyta",
      add: "Pridėti paskyrą",
      addDescription: "Sukurkite naują raktą arba įveskite turimos paskyros raktą. Tada programa atidarys tą paskyrą.",
      failed: "Nepavyko atlikti veiksmo su paskyra",
    },
    export: {
      title: "Eksportavimas",
      description: "Atsisiųskite visas šios paskyros užduotis CSV faile, kurį atidarys bet kuri skaičiuoklė.",
      action: "Eksportuoti į CSV",
      done: "Eksportuota",
      saved: "Failas išsaugotas",
      failed: "Nepavyko eksportuoti",
    },
    shortcuts: {
      title: "Spartieji klavišai",
      description: "Tvarkykite užduotis be pelės. Paspauskite ?, kad pamatytumėte sąrašą.",
      action: "Rodyti sparčiuosius klavišus",
    },
    mcp: {
      title: "MCP serveris",
      description:
        "Leidžia DI asistentui, pavyzdžiui, Claude Code, skaityti ir keisti atidarytos paskyros užduotis šiame kompiuteryje.",
      enable: "Įjungti MCP serverį",
      status: "Būsena",
      states: {
        stopped: "Sustabdytas",
        starting: "Paleidžiamas…",
        running: "Veikia",
        error: "Klaida",
      },
      startFailed: "Serverio paleisti nepavyko",
      url: "Adresas",
      port: "Prievadas",
      portApply: "Taikyti",
      invalidPort: (min, max) => `Netinkamas prievadas: pasirinkite skaičių nuo ${min} iki ${max}`,
      token: "Prieigos raktas",
      copyToken: "Kopijuoti prieigos raktą",
      regenerateToken: "Sukurti naują prieigos raktą",
      tokenRegenerated: "Sukurtas naujas prieigos raktas: atnaujinkite jį savo MCP programose",
      command: "Claude Code komanda",
      copyCommand: "Kopijuoti komandą",
      copied: "Nukopijuota",
      copyFailed: "Nepavyko nukopijuoti",
      failed: "Nepavyko atlikti veiksmo su MCP serveriu",
      warningTitle: "Visa prieiga prie jūsų užduočių",
      warning:
        "Bet kuri programa, turinti prieigos raktą, skaito ir keičia jūsų užduotis. Serveris atsako tik tol, kol programa atidaryta.",
    },
    device: {
      title: "Ši paskyra",
      description: "Vietinė šios paskyros duomenų bazė ir raktas laikomi šiame įrenginyje.",
      forget: "Pašalinti iš šio įrenginio",
      forgetTitle: "Pašalinti šią paskyrą iš šio įrenginio?",
      forgetWarning: (pending) =>
        pending > 0
          ? `${plural(pending, {
              one: "# pakeitimas dar nesinchronizuotas ir bus prarastas",
              few: "# pakeitimai dar nesinchronizuoti ir bus prarasti",
              other: "# pakeitimų dar nesinchronizuota ir bus prarasta",
            })}. Vietinė šios paskyros duomenų bazė ir raktas bus ištrinti iš šio įrenginio. Be atkūrimo rakto jos užduotys bus prarastos.`
          : "Vietinė šios paskyros duomenų bazė ir raktas bus ištrinti iš šio įrenginio. Be atkūrimo rakto jos užduotys bus prarastos.",
      forgetConfirm: "Pašalinti",
      deleteServer: "Ištrinti iš serverio",
      deleteServerTitle: "Ištrinti šią paskyrą iš serverio?",
      deleteServerDescription:
        "Visos šios paskyros užduotys bus ištrintos iš serverio ir iš šio įrenginio. Kiti jūsų įrenginiai jų nebesinchronizuos. Šio veiksmo anuliuoti negalima.",
      deleteServerConfirm: "Ištrinti visur",
    },
  },
  import: {
    untitledList: "Sąrašas be pavadinimo",
    errors: {
      network: "Nepavyksta susisiekti su Microsoft. Pradėkite importą dar kartą: bus nukopijuota tai, ko trūksta.",
      unauthorized: "Microsoft nesuteikė prieigos. Prisijunkite iš naujo ir pradėkite importą dar kartą.",
      forbidden: "Ši Microsoft paskyra nesuteikia prieigos prie savo užduočių.",
      server: "Microsoft To Do atsakė klaida. Bandykite dar kartą po kelių minučių.",
      cancelled: "Importas sustabdytas. Kas jau nukopijuota, lieka Tickleaf programoje.",
    },
    signInErrors: {
      notConfigured: "Šioje Tickleaf versijoje prisijungimas prie Microsoft nenustatytas.",
      popupBlocked: "Naršyklė užblokavo Microsoft langą. Leiskite iššokančiuosius langus ir bandykite dar kartą.",
      declined: "Microsoft puslapyje prisijungimas atmestas arba atšauktas.",
      expired: "Prisijungimas užtruko per ilgai. Pradėkite iš naujo.",
      network: "Nepavyksta susisiekti su Microsoft. Patikrinkite interneto ryšį.",
      cancelled: "Prisijungimas atšauktas.",
      failed: "Nepavyko prisijungti prie Microsoft.",
    },
    reasons: {
      noteFormatting: "Pastabos formatavimas dings, liks paprastas tekstas.",
      noteImages: "Pastaboje esantys paveikslėliai nekopijuojami.",
      dueDateGuessed:
        "Microsoft pateiktas laikas neatitinka vidurnakčio jokioje laiko juostoje: paimta labiausiai tikėtina data.",
      dueDateUnreadable: "Nepavyko perskaityti termino.",
      unknownTimeZone: "Nežinoma laiko juosta, laikas perskaitytas kaip pasaulinis.",
      reminderOff: "Priminimas To Do programoje išjungtas: jis nesuveiks.",
      reminderUnreadable: "Nepavyko perskaityti priminimo.",
      repeatOtherMonth: "Kasmetinis kartojimas nurodė kitą mėnesį nei terminas: dabar jis atitinka terminą.",
      repeatUnreadable: "Nepavyko perskaityti kartojimo.",
      lowImportance: "Maža svarba: užduočiai suteikiamas įprastas prioritetas.",
      otherStatus: "Šiai būsenai nėra atitikmens: užduotis lieka neužbaigta.",
      startDate: "Pradžios datai nėra atitikmens.",
      completionDateMissing: "Nėra užbaigimo datos: vietoj jos paimta paskutinio pakeitimo data.",
      completionDateUnused: "Dar neužbaigtos užduoties užbaigimo data.",
      stepCompletionDateMissing: "Nėra žingsnio užbaigimo datos: vietoj jos paimta paskutinio pakeitimo data.",
      linkWithoutAddress: "Nuoroda be adreso: išsaugotas tik jos pavadinimas.",
      linkUnsafe: "Pavojingas nuorodos adresas, pašalintas.",
      linkExternalId: "Techninė pradinės programos žymė.",
      technicalDate: "Techninė Microsoft data, čia nereikalinga.",
      unknownField: "Informacija, kurios Tickleaf nežino.",
      fileUnreadable: "Microsoft nepateikė šio failo.",
      fileNotSaved: "Šio failo nepavyko išsaugoti įrenginyje.",
      detailsUnreadable: "Microsoft nepateikė šios užduoties žingsnių, nuorodų arba failų.",
      listUnreadable: "Microsoft pateikė ne visas šio sąrašo užduotis.",
    },
    kept: {
      changedInTickleaf: "Pakeista Tickleaf programoje: lieka jūsų versija.",
      deletedInTickleaf: "Ištrinta Tickleaf programoje: iš naujo nekuriama.",
      listRemovedInTickleaf: "Šios užduoties sąrašas ištrintas Tickleaf programoje: ji iš naujo nekuriama.",
      accountLooksEmpty: "Microsoft paskyra atrodo tuščia: Tickleaf programoje niekas netrinama.",
    },
    notShared: {
      myDay: "Kas yra „Mano dienoje“",
      manualOrder: "Ranka nustatyta tvarka",
      listGroups: "Sąrašų grupės",
      listAppearance: "Sąrašų spalva ir paveikslėlis",
      listMembers: "Bendrinamų sąrašų nariai",
      assignments: "Kam priskirta užduotis",
      categoryColors: "Kategorijų spalva",
    },
  },
  errors: {
    invalidKey: "Netinkamas raktas: patikrinkite, ar jis visas ir be klaidų",
    unreadableData: "Nepavyko perskaityti duomenų: raktas netinka arba duomenys sugadinti",
    invalidDeviceLink: "Netinkamas QR kodas: jis ne iš Tickleaf",
    unknownDatabaseFormat: "Nepavyko perskaityti vietinės duomenų bazės: nežinomas formatas",
    storageWriteFailed: "Nepavyko įrašyti į IndexedDB",
    storageAborted: "IndexedDB operacija nutraukta",
    invalidLatitude: (value) => `Netinkama platuma: ${value}`,
    invalidLongitude: (value) => `Netinkama ilguma: ${value}`,
    invalidRadius: (value) => `Netinkamas spindulys: ${value}`,
    invalidDueTime: (value) => `Netinkamas termino laikas: ${value}`,
    dueTimeWithoutDate: "Norint nurodyti laiką, reikia termino datos",
    taskNotFound: (id) => `Užduotis ${id} nerasta`,
    projectNotFound: (id) => `Projektas ${id} nerastas`,
  },
  sharing: {
    errors: {
      sharedListMove:
        "Bendrinamas sąrašas lieka savo grupėje. Kad perkeltumėte jį prie savo projektų, pirmiausia nustokite jį bendrinti.",
      alreadyShared: "Šis sąrašas jau bendrinamas su kita grupe.",
      spaceNotFound: "Grupė nerasta",
      memberNotFound: "Šio žmogaus grupėje nėra",
      ownRemoval: "Jei norite išeiti patys, pasirinkite „Išeiti iš grupės“",
      noServer: "Norint bendrinti, reikia serverio. Įveskite jo adresą.",
      invalidInvite: "Netinkama kvietimo nuoroda: patikrinkite, ar ji visa",
      newerInvite: "Šiam kvietimui reikia naujesnės Tickleaf versijos. Atnaujinkite programą.",
      expiredInvite: "Šio kvietimo galiojimas baigėsi. Paprašykite naujos nuorodos.",
      revokedInvite: "Šis kvietimas nebegalioja. Paprašykite naujos nuorodos.",
      oldServer:
        "Šis „Tickleaf“ serveris per senas kvietimams kurti. Paprašykite juo besirūpinančio žmogaus jį atnaujinti.",
      busy: "Grupė dabar keičiama kitame įrenginyje. Netrukus bandykite dar kartą.",
    },
  },
  importScreen: {
    title: "Importas iš Microsoft To Do",
    intro: "Jūsų sąrašai, užduotys ir jų priminimai atsiras Tickleaf programoje. Microsoft To Do niekas nepasikeis.",
    steps: [
      "Prisijungiate prie Microsoft",
      "Jūsų sąrašai nukopijuojami čia",
      "Šeimos sąrašus vėl bendrinate su artimaisiais",
    ],
    privacy: "Tickleaf prašo tik leisti skaityti jūsų užduotis. Jūsų slaptažodžio ji niekada nemato.",
    start: "Prisijungti prie Microsoft",
    again: "Importuoti dar kartą",
    againHint: "Tai galite kartoti kada panorėję: niekas nesidubliuos.",
    later: "Vėliau",
    signingIn: "Tęskite Microsoft lange",
    signingInHint: "Pasirinkite savo paskyrą ir leiskite Tickleaf skaityti jūsų užduotis.",
    code: "Jūsų kodas",
    codeHint: "Atidarykite Microsoft puslapį, įveskite šį kodą ir prisijunkite.",
    openPage: "Atidaryti Microsoft puslapį",
    codeCopied: "Kodas nukopijuotas",
    running: "Importuojama",
    phases: {
      lists: "Skaitomi jūsų sąrašai…",
      tasks: "Skaitomos jūsų užduotys…",
      details: "Skaitomi žingsniai ir failai…",
      saving: "Išsaugoma šiame įrenginyje…",
      files: "Kopijuojami failai…",
      waiting: (seconds) => `Microsoft prašo palaukti ${number(seconds)} sek. Paskui importas bus tęsiamas.`,
    },
    keepOpen: "Tuo metu galite peržiūrėti savo sąrašus. Neuždarykite programos.",
    stop: "Sustabdyti",
    interrupted: "Importas nutrūko",
    offline: "Nėra ryšio. Kai jis atsiras, importas bus tęsiamas automatiškai.",
    resume: "Tęsti",
    signInAgain: "Prisijungti iš naujo",
    doneTitle: "Jūsų sąrašai jau čia",
    doneAgainTitle: "Viskas atnaujinta",
    moved: (taskCount, listCount) => `${tasks(taskCount)}, ${lists(listCount)}`,
    changes: (created, updated, deleted) =>
      created + updated + deleted === 0
        ? "Nuo praėjusio karto niekas nepasikeitė."
        : `Naujų: ${number(created)}, pakeista: ${number(updated)}, ištrinta: ${number(deleted)}`,
    stepsAndFiles: (stepCount, fileCount) =>
      `Taip pat ${plural(stepCount, { one: "# žingsnis", few: "# žingsniai", other: "# žingsnių" })} ir ${files(fileCount)}`,
    incomplete: "Kai ko trūksta. Importuokite dar kartą, kad papildytumėte: niekas nesidubliuos.",
    emptyTitle: "Šioje paskyroje užduočių nėra",
    empty: "Galbūt turite kitą Microsoft paskyrą. Darbo ir mokyklos paskyros netinka.",
    otherAccount: "Bandyti kitą paskyrą",
    converted: "Šiek tiek pasikeitė",
    lost: "Nenukopijuota",
    kept: "Palikta kaip Tickleaf programoje",
    notShared: "Šios informacijos Microsoft niekada nepateikia",
    technical: "Techninė informacija",
    nothingLost: "Niekas neprarasta ir nepakeista.",
    details: "Išsamiau",
    concerned: (count) => plural(count, { one: "# elementas", few: "# elementai", other: "# elementų" }),
    more: (count) => plural(count, { one: "ir dar #", few: "ir dar #", other: "ir dar #" }),
    openLists: "Peržiūrėti mano užduotis",
    unavailableTitle: "Čia importuoti negalima",
    unavailable: "Šioje Tickleaf programoje prisijungimas prie Microsoft neįjungtas. Kreipkitės į ją įdiegusį žmogų.",
    back: "Atgal",
    settingsTitle: "Microsoft To Do",
    settingsDescription: "Kopijuokite savo sąrašus ir užduotis iš Microsoft To Do tiek kartų, kiek norite.",
    settingsAction: "Importuoti mano sąrašus",
    onboarding: "Pereinu iš Microsoft To Do",
    shareTitle: "Vėl bendrinkite juos su šeima",
    shareDescription:
      "To Do programoje šie sąrašai buvo bendrinami. Pakanka vienos nuorodos: kiekvienas ją atidaro ir gauna visus šiuos sąrašus.",
  },
  share: {
    share: "Bendrinti",
    shared: "Bendrinamas",
    sharedWith: (group, members) =>
      `${group}, ${plural(members, { one: "# žmogus", few: "# žmonės", other: "# žmonių" })}`,
    dialogTitle: (list) => `Bendrinti sąrašą „${list}“`,
    groupDescription: (list) => `Sąrašas „${list}“ bendrinamas su šia grupe.`,
    consequence:
      "Šie žmonės galės viską matyti, pridėti, pažymėti kaip užbaigta ir keisti. Jūsų priminimai ir kiti sąrašai liks tik jūsų.",
    withSubprojects: (count) =>
      `Kartu ${plural(count, {
        one: "bendrinamas # vidinis projektas",
        few: "bendrinami # vidiniai projektai",
        other: "bendrinama # vidinių projektų",
      })}.`,
    chooseLists: "Kuriuos sąrašus bendrinti",
    chooseGroup: "Su kuo?",
    newGroup: "Nauja grupė",
    groupName: "Grupės pavadinimas",
    groupNameDefault: "Šeima",
    yourName: "Jūsų vardas",
    yourNameHint: "Šį vardą matys kiti.",
    submit: "Bendrinti ir sukurti nuorodą",
    submitExisting: "Bendrinti",
    serverHint: "Jūsų Tickleaf serverio adresas. Bendrinami sąrašai per jį keliauja užšifruoti.",
    linkTitle: "Nusiųskite šią nuorodą",
    linkDescription:
      "Kiekvienas, kas ją turi, gali prisijungti prie grupės. Siųskite ją tik tiems, kuriais pasitikite.",
    message: (from, group) => `${from} kviečia jus į grupę „${group}“ programoje Tickleaf:`,
    send: "Siųsti",
    copy: "Kopijuoti nuorodą",
    copied: "Nuoroda nukopijuota",
    copyFailed: "Nepavyko nukopijuoti: pažymėkite nuorodą patys",
    qr: "Rodyti QR kodą",
    hideQr: "Slėpti QR kodą",
    qrHint: "Į jį reikia nukreipti telefono kamerą.",
    email: "El. paštas",
    whatsapp: "WhatsApp",
    expires: (when) => `Galioja iki ${when}`,
    links: "Kvietimo nuorodos",
    newLink: "Sukurti nuorodą",
    validFor: "Nuorodos galiojimo trukmė",
    days: (count) => plural(count, { one: "# diena", few: "# dienos", other: "# dienų" }),
    revoke: "Išjungti",
    revokeTitle: "Išjungti šią nuorodą?",
    revokeEffect:
      "Su šia nuoroda niekas nebegalės prisijungti. Žmonės, kurie jau yra grupėje, liks. Jei kas nors ja pasinaudojo, bet grupėje jo nematyti, kitos nuorodos taip pat nustos veikti.",
    revoked: "Nuoroda išjungta",
    linkFailed: "Nepavyko paruošti nuorodos",
    retry: "Bandyti dar kartą",
    members: "Žmonės",
    you: "jūs",
    rename: "Pakeisti mano vardą",
    alone: "Dar niekas neprisijungė.",
    removeMember: (name) => `Pašalinti iš grupės: ${name}`,
    removeTitle: (name) => `Pašalinti iš grupės: ${name}?`,
    removeDescription: (name) =>
      `${name} nebematys naujų pakeitimų. Tai, ką šio žmogaus įrenginys jau gavo, gali jame likti. Anksčiau išsiųstos nuorodos nustos veikti, o kiti nieko nepraras.`,
    remove: "Pašalinti",
    removed: (name) => `${name} nebepriklauso grupei`,
    otherLists: "Kiti šios grupės sąrašai",
    groupLists: "Šios grupės sąrašai",
    stop: "Nebebendrinti šio sąrašo",
    stopTitle: (list) => `Nebebendrinti sąrašo „${list}“?`,
    stopDescription: "Jis vėl bus tik jūsų, su visu turiniu. Kitiems jis dings.",
    stopped: "Sąrašas nebebendrinamas",
    leave: "Išeiti iš grupės",
    leaveTitle: (group) => `Išeiti iš grupės „${group}“?`,
    leaveDescription: "Visi šios grupės sąrašai dings iš jūsų įrenginių. Kitiems jie liks.",
    leaveAlone:
      "Šioje grupėje esate tik jūs: jos sąrašai bus prarasti. Kad juos išsaugotumėte, pirmiausia nustokite juos bendrinti.",
    leaveUnsent: "Paskutinių jūsų pakeitimų nepavyko išsiųsti. Jei dabar išeisite iš grupės, jie bus prarasti.",
    leaveAnyway: "Vis tiek išeiti",
    left: "Išėjote iš grupės",
    cancel: "Atšaukti",
    failed: "Nepavyko",
    offline: "Nėra ryšio: jūsų pakeitimai bus išsiųsti, kai jis atsiras.",
    syncing: "Atnaujinama…",
    upToDate: "Viskas atnaujinta",
    gone: "Šis sąrašas nebegauna kitų žmonių pakeitimų. Paprašykite naujos nuorodos.",
    inboxTitle: "Sukurkite sąrašą bendrinimui",
    inboxDescription: "Gautieji visada lieka tik jūsų. Perkelkite jų užduotis į sąrašą ir bendrinkite tą sąrašą.",
    inboxName: "Sąrašo pavadinimas",
    inboxNameDefault: "Bendri darbai",
    inboxTasks: (count) =>
      `Perkelti į jį ${plural(count, { one: "# užduotį", few: "# užduotis", other: "# užduočių" })} iš gautųjų`,
    inboxSubmit: "Sukurti sąrašą",
    settingsTitle: "Bendrinami sąrašai",
    settingsDescription: "Grupės, su kuriomis bendrinate sąrašus.",
    settingsEmpty: "Norėdami bendrinti sąrašą, atidarykite jį ir palieskite „Bendrinti“.",
    haveLink: "Gavau nuorodą",
    manage: "Tvarkyti",
    lists,
    addedBy: (name, when) => `Pridėjo ${name}, ${when}`,
    completedBy: (name, when) => `Užbaigė ${name}, ${when}`,
    joined: (name, group) => `${name} prisijungė prie grupės „${group}“`,
    taskGone: "Šią užduotį pašalino kažkas kitas",
  },
  leftGroup: {
    title: (group) => `Jūs nebesate grupėje „${group}“`,
    description: "Jos sąrašai dar yra šiame įrenginyje. Pasilikite kopiją sau arba juos ištrinkite.",
    unsentDescription:
      "Jos sąrašus ištrynėte kitame įrenginyje, bet čia atlikti pakeitimai taip ir nebuvo išsiųsti. Pasilikite kopiją sau arba ištrinkite juos ir čia.",
    keep: "Pasilikti kopiją",
    kept: "Dabar šie sąrašai yra tik jūsų",
    erase: "Ištrinti",
    eraseTitle: "Ištrinti šiuos sąrašus?",
    eraseDescription: "Jų susigrąžinti nebegalėsite. Kitiems grupės žmonėms jų sąrašai liks.",
  },
  join: {
    title: "Kvietimas",
    invites: (from) => `${from} kviečia jus`,
    into: (group) => `kartu naudotis grupės „${group}“ sąrašais`,
    reading: "Atidaromas kvietimas…",
    joining: "Prisijungiama prie grupės…",
    name: "Jūsų vardas",
    nameHint: "Šį vardą matys kiti.",
    submit: "Prisijungti",
    promise: "Nereikia nei el. pašto, nei slaptažodžio. Jūsų pačių sąrašai lieka tik jūsų.",
    account: (label) => `Šie sąrašai bus pridėti prie paskyros „${label}“.`,
    already: (group) => `Jau esate grupėje „${group}“`,
    open: "Atidaryti sąrašus",
    haveAccount: "Jau naudoju Tickleaf kitur",
    openApp: "Atidaryti programoje",
    notNow: "Ne dabar",
    retry: "Bandyti dar kartą",
    unusable: "Šis kvietimas neveikia",
    welcome: (group) => `Esate grupėje „${group}“`,
    listsReady: "Palieskite sąrašą, kad jį atidarytumėte.",
    listsLater: "Sąrašai atsiras, kai tik vėl bus ryšys.",
    continue: "Tęsti",
    pasteTitle: "Prisijungti su nuoroda",
    pasteDescription: "Įklijuokite gautą kvietimo nuorodą.",
    pasteLabel: "Kvietimo nuoroda",
    pasteSubmit: "Atidaryti kvietimą",
    otherServer: "Šis kvietimas gautas iš kito Tickleaf serverio: jis atidaromas to serverio adresu.",
    openThere: "Atidaryti nuorodą",
    localTitle: "Susisiekti su šiuo įrenginiu?",
    localQuestion: (address) =>
      `Šis kvietimas veda į jūsų tinklo įrenginį: ${address}. Tęskite tik tuo atveju, jei žinote, kad tai „Tickleaf“ serveris.`,
    localRefused: (address) =>
      `Jis veda į jūsų tinklo įrenginį: ${address}. Ši svetainė prie jo nesijungia. Paklauskite, kokiu adresu atidaryti „Tickleaf“.`,
  },
  merge: {
    title: (list) => `Sąrašą „${list}“ turite du kartus`,
    description:
      "Turite savo šio sąrašo kopiją. Sujunkite ją su bendrinamu sąrašu: niekas nedings ir nesidubliuos. Kiti matys jūsų pastabas ir pakeitimus, o jūsų priminimai liks tik jūsų.",
    maybeTitle: (mine, shared) => (mine === shared ? `Du sąrašai „${mine}“` : `„${mine}“ ir „${shared}“`),
    maybeDescription:
      "Ar tai tas pats sąrašas? Jei taip, sujunkite juos, kad liktų tik vienas. Kiti matys jūsų pastabas ir pakeitimus.",
    submit: "Sujungti",
    keep: "Palikti abu",
    allTitle: (count: number) =>
      plural(count, {
        one: "# sąrašą turite du kartus",
        few: "# sąrašus turite du kartus",
        other: "# sąrašų turite du kartus",
      }),
    allDescription:
      "Sujunkite juos iš karto su bendrinamais sąrašais: niekas nedings ir nesidubliuos. Kiti matys jūsų pastabas ir pakeitimus, o jūsų priminimai liks tik jūsų.",
    all: "Sujungti visus",
    done: "Sąrašai sujungti",
    doneAdded: (count) =>
      plural(count, {
        one: "# užduotis pridėta prie bendrinamo sąrašo",
        few: "# užduotys pridėtos prie bendrinamo sąrašo",
        other: "# užduočių pridėta prie bendrinamo sąrašo",
      }),
    undo: "Anuliuoti",
    undone: "Jūsų sąrašas vėl atskiras",
    undoneAll: "Jūsų sąrašai vėl atskiri",
    questionTitle: "Ar tai ta pati užduotis?",
    questionDescription: "Šios užduotys panašios. Pažymėkite tas, kurios iš tikrųjų yra viena užduotis.",
    mine: "Jūsų",
    shared: "Bendrinamame sąraše",
    confirm: "Sujungti sąrašus",
    failed: "Nepavyko sujungti sąrašų",
  },
  keyReminder: {
    title: "Nepraraskite savo užduočių",
    description:
      "Užsirašykite savo raktą: be jo užduočių atgauti nepavyks, jei pamesite šį įrenginį arba išvalysite šios naršyklės duomenis.",
    show: "Rodyti mano raktą",
    later: "Vėliau",
    dialogDescription: "Užsirašykite jį ant popieriaus arba laikykite slaptažodžių tvarkytuvėje. Niekam jo nesiųskite.",
    noted: "Raktą užsirašiau",
  },
  accounts: {
    defaultLabel: (n) => `Paskyra ${number(n)}`,
    switcher: "Keisti paskyrą",
  },
  export: {
    columns: [
      "Pavadinimas",
      "Aprašas",
      "Projektas",
      "Pagrindinė užduotis",
      "Terminas",
      "Laikas",
      "Kartojimas",
      "Vieta",
      "Prioritetas",
      "Fokusas",
      "Būsena",
      "Užbaigimo data",
      "Sukūrimo data",
      "Žymos",
      "Nuorodos",
      "Priskirta",
    ],
    open: "Neužbaigta",
    done: "Užbaigta",
  },
  seed: {
    projects: ["Darbas", "Namai", "Asmeniniai"],
    tasks: [
      {
        title: "Peržiūrėti projekto ataskaitą",
        description: "3 ir 4 skyriai, tada nusiųsti pastabas.",
        dueOffset: -1,
        priority: 1,
        projectIndex: 0,
      },
      { title: "Apmokėti sąskaitą už elektrą", dueOffset: 0, priority: 2, projectIndex: 1 },
      { title: "Nupirkti lempučių", dueOffset: 0, priority: 4, projectIndex: 1 },
      { title: "Paskambinti odontologui", dueOffset: 1, priority: 3, projectIndex: 2 },
      { title: "Sutvarkyti vasaros nuotraukas", dueOffset: null, priority: 4, projectIndex: null },
    ],
  },
}
