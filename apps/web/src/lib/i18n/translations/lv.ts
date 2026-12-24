import type { Translation } from "../dictionary"
import { textTools } from "../text-tools"

/*
 * Form of address: jūs (lower case). Quotation marks: „…”. Buttons: infinitive.
 * A name typed by a person is never declined: it stands in „…” after its noun, or after a colon. The past tense shows
 * no gender ("pievienoja Anna", "pievienoja Jānis"), a participle does.
 * After 0, 10 to 20, 30… a noun alone is in the genitive ("10 uzdevumu"), and in the nominative with a verb
 * ("Pabeigti 10 uzdevumi").
 *
 * - task: uzdevums (an open one is nepabeigts)
 * - subtask: apakšuzdevums
 * - project: projekts
 * - section: sadaļa
 * - inbox: Iesūtne
 * - upcoming: Gaidāmie
 * - focus: fokuss
 * - matrix: matrica
 * - completed: pabeigts
 * - overdue: nokavēts
 * - due date: termiņš
 * - reminder: atgādinājums
 * - repeat: atkārtošana
 * - priority: prioritāte
 * - label: birka
 * - place: vieta
 * - assigned to: piešķirts
 * - list: saraksts
 * - group: grupa
 * - step: solis
 * - account: konts
 * - recovery key: atkopšanas atslēga
 * - server: serveris
 * - sync: sinhronizācija
 * - settings: iestatījumi
 */

const { number, plural } = textTools("lv")

const tasks = (count: number) => plural(count, { zero: "# uzdevumu", one: "# uzdevums", other: "# uzdevumi" })

const openTasks = (count: number) =>
  plural(count, { zero: "# nepabeigtu uzdevumu", one: "# nepabeigts uzdevums", other: "# nepabeigti uzdevumi" })

const completedTasks = (count: number) =>
  plural(count, { zero: "Pabeigti # uzdevumi", one: "Pabeigts # uzdevums", other: "Pabeigti # uzdevumi" })

const files = (count: number) => plural(count, { zero: "# failu", one: "# fails", other: "# faili" })

const everyWeek = (interval: number) =>
  interval === 1
    ? "Katru nedēļu"
    : plural(interval, { zero: "Ik pēc # nedēļām", one: "Ik pēc # nedēļas", other: "Ik pēc # nedēļām" })

type Rank = { name: string; on: string }

const RANKS: Readonly<Record<number, Rank>> = {
  1: { name: "pirmā", on: "pirmajā" },
  2: { name: "otrā", on: "otrajā" },
  3: { name: "trešā", on: "trešajā" },
  4: { name: "ceturtā", on: "ceturtajā" },
}

const LAST: Rank = { name: "pēdējā", on: "pēdējā" }

/** The names of days come as "Pirmdiena": lower case inside a sentence, and all end in "diena". */
function dayNames(days: string, ending: "diena" | "dienu" | "dienā" | "dienās"): string {
  return days.toLocaleLowerCase("lv").replaceAll("diena", ending)
}

function onNthDay(index: number, day: string): string {
  const rank = RANKS[index] ?? LAST
  if (day.includes(" un ")) return `${rank.on} no dienām (${dayNames(day, "diena")})`
  return `${rank.on} ${dayNames(day, "dienā")}`
}

/** "janvāris" gives "janvāra", "marts" gives "marta", "aprīlis" gives "aprīļa". */
function ofMonth(month: string): string {
  return month.replace(/lis$/, "ļa").replace(/i?s$/, "a")
}

export const translation: Translation = {
  app: {
    name: "Tickleaf",
  },
  common: {
    close: "Aizvērt",
  },
  boot: {
    opening: "Atver jūsu uzdevumus…",
    openFailed: "Neizdevās atvērt lokālo datubāzi",
    noIndexedDb:
      "Pārlūka krātuve (IndexedDB) nav pieejama. Izejiet no privātā režīma vai atļaujiet šai vietnei glabāt datus.",
    retry: "Mēģināt vēlreiz",
    unexpected: "Neparedzēta kļūda",
    saveFailed: "Neizdevās saglabāt ierīcē, notiek atkārtots mēģinājums. Neaizveriet lietotni.",
    blockedTitle: "Tickleaf jau ir atvērta citā cilnē",
    blockedDescription: "Turpiniet tajā cilnē vai aizveriet to: tad Tickleaf pati atvērsies šeit.",
    newerDatabase:
      "Jūsu uzdevumi tika atvērti ar jaunāku Tickleaf versiju. Atjauniniet lietotni vai pārlādējiet lapu. Nekas nav zudis.",
    storageFull: "Šajā ierīcē nepietiek vietas. Atbrīvojiet to un mēģiniet vēlreiz. Jūsu uzdevumi joprojām ir šeit.",
    olderChanges:
      "Dažas izmaiņas, kas veiktas vecākā Tickleaf versijā, attiecas uz uzdevumiem vai sarakstiem, kuri kopš tā laika ir dzēsti vai kopīgoti. Rediģētie uzdevumi ir atgriezušies, iesūtnē, ja to saraksta vairs nav. Pārējās no šīm izmaiņām nav saglabātas.",
  },
  nav: {
    views: "Pārskats",
    inbox: "Iesūtne",
    today: "Šodien",
    focus: "Fokuss",
    upcoming: "Gaidāmie",
    matrix: "Matrica",
    completed: "Pabeigtie",
    projects: "Projekti",
    newProject: "Jauns projekts",
    projectName: "Projekta nosaukums",
    projectNamePlaceholder: "Projekta nosaukums, tad Enter",
    subprojectNamePlaceholder: "Apakšprojekta nosaukums, tad Enter",
    expandProject: (name) => `Izvērst „${name}”`,
    collapseProject: (name) => `Sakļaut „${name}”`,
    settings: "Iestatījumi",
    more: "Vairāk",
    openMenu: "Atvērt izvēlni",
    breadcrumb: "Ceļš uz lapu",
    drawerTitle: "Navigācija",
    drawerDescription: "Pārskats un projekti.",
  },
  colors: {
    gray: "Pelēka",
    red: "Sarkana",
    orange: "Oranža",
    yellow: "Dzeltena",
    green: "Zaļa",
    teal: "Zilganzaļa",
    blue: "Zila",
    indigo: "Indigo",
    purple: "Violeta",
    pink: "Rozā",
  },
  search: {
    label: "Meklēt",
    placeholder: "Meklēt šajā lapā…",
  },
  shortcuts: {
    title: "Īsinājumtaustiņi",
    description: "Tie nedarbojas, kamēr rakstāt laukā.",
    groups: {
      navigation: "Navigācija",
      tasks: "Uzdevumi",
      general: "Vispārīgi",
    },
    sequence: "tad",
    or: "vai",
    keys: {
      enter: "Enter",
      escape: "Esc",
      down: "↓",
      up: "↑",
      click: "Klikšķis",
      shift: "Shift",
    },
    goInbox: "Atvērt iesūtni",
    goToday: "Atvērt šodienas uzdevumus",
    goFocus: "Atvērt fokusu",
    goUpcoming: "Atvērt gaidāmos uzdevumus",
    goMatrix: "Atvērt Eizenhauera matricu",
    goCompleted: "Atvērt pabeigtos uzdevumus",
    goSettings: "Atvērt iestatījumus",
    focusQuickAdd: "Pievienot uzdevumu",
    nextTask: "Nākamais uzdevums",
    previousTask: "Iepriekšējais uzdevums",
    openTask: "Atvērt uzdevumu",
    toggleTask: "Pabeigt vai atjaunot uzdevumu",
    selectTask: "Atlasīt uzdevumu vai noņemt atlasi",
    clearSelection: "Noņemt visu uzdevumu atlasi",
    focusSearch: "Atvērt meklēšanu",
    leaveField: "Notīrīt meklēšanu vai iziet no lauka",
    toggleSidebar: "Rādīt vai paslēpt sānjoslu",
    showShortcuts: "Rādīt īsinājumtaustiņus",
  },
  theme: {
    title: "Motīvs",
    light: "Gaišs",
    dark: "Tumšs",
    system: "Kā sistēmā",
  },
  quickAdd: {
    label: "Pievienot uzdevumu",
    placeholder: "Pievienot uzdevumu…",
    placeholderToday: "Uzdevums šodienai…",
    placeholderProject: (project) => `Pievienot uzdevumu projektā „${project}”…`,
    submit: "Pievienot",
    hintLabel: "Ko var norādīt",
    hintTokens: ["24.12.", "14:30", "tomorrow", "every monday and thursday", "!focus", "p1…p4", "#Projekts", "@birka"],
  },
  views: {
    today: {
      title: "Šodien",
      overdue: "Nokavētie",
      reschedule: "Pārcelt uz šodienu",
      section: "Šodien",
      emptyAfterOverdue: "Šodien vairs nekas nav ieplānots.",
      empty: "Brīva diena. Pievienojiet uzdevumu vai atpūtieties.",
    },
    focus: {
      title: "Fokuss",
      description: (count, limit) => `${number(count)} no ${number(limit)}`,
      overLimit: (count, limit) =>
        `Fokusā: ${tasks(count)}. Ja to ir vairāk par ${number(limit)}, atstājiet tikai svarīgāko.`,
      section: "Mana diena",
      empty: "Izvēlieties 3 līdz 5 uzdevumus šai dienai un sāciet fokusa sesiju.",
      suggestions: "Ieteikumi",
      addAll: "Pievienot visus fokusam",
      start: "Sākt",
    },
    upcoming: {
      title: "Gaidāmie",
      description: "Nākamās 7 dienas, pēc tam viss pārējais.",
      emptyDay: "Nekas nav ieplānots.",
      later: "Vēlāk",
      empty: "Gaidāmu termiņu nav.",
    },
    matrix: {
      title: "Eizenhauera matrica",
      description: "Svarīgi: prioritāte P1 vai P2. Steidzami: termiņš beidzas 2 dienu laikā vai jau ir pagājis.",
      quadrants: {
        doFirst: { title: "Steidzami un svarīgi", action: "Izdarīt", empty: "Nav nekā steidzama un svarīga." },
        schedule: { title: "Svarīgi, bet nav steidzami", action: "Ieplānot", empty: "Nav ko plānot." },
        delegate: { title: "Steidzami, bet nav svarīgi", action: "Deleģēt", empty: "Nav ko deleģēt." },
        eliminate: { title: "Nav ne steidzami, ne svarīgi", action: "Atmest", empty: "Nav ko atmest." },
      },
    },
    completed: {
      title: "Pabeigtie",
      description: completedTasks,
      section: "Vēsture",
      empty: "Pabeigtu uzdevumu vēl nav.",
      restore: "Atjaunot",
    },
    inbox: {
      title: "Iesūtne",
      description: "Uzdevumi bez projekta, kas jāsakārto.",
      section: "Jāsakārto",
      empty: "Iesūtne ir tukša. Lieliski paveikts.",
    },
    project: {
      fallbackTitle: "Projekts",
      description: openTasks,
      section: "Uzdevumi",
      distribution: (parts) => `Sadalījums: ${parts.join(", ")}`,
      empty: "Šajā projektā nav nepabeigtu uzdevumu.",
      notFound: "Šāda projekta nav, vai tas ir arhivēts.",
      backToInbox: "Atvērt iesūtni",
      actions: "Darbības ar projektu",
      rename: "Pārdēvēt",
      renameLabel: "Projekta nosaukums",
      renameTitle: "Pārdēvēt projektu",
      save: "Saglabāt",
      archive: "Arhivēt",
      archiveTitle: "Vai arhivēt šo projektu?",
      archiveDescription:
        "Projekts un tā apakšprojekti pazudīs no sānjoslas. To nepabeigtie uzdevumi atgriezīsies iesūtnē.",
      cancel: "Atcelt",
      addSubproject: "Pievienot apakšprojektu",
      newSubproject: "Jauns apakšprojekts",
      newSubprojectDescription: (parent) => `Apakšprojekts atradīsies projektā „${parent}”.`,
      color: "Krāsa",
      move: "Pārvietot uz…",
      moveTitle: "Pārvietot projektu",
      moveDescription: (name) => `Izvēlieties, kurā projektā atradīsies „${name}”.`,
      moveToRoot: "Nevienā (augšējais līmenis)",
      subprojects: "Apakšprojekti",
      subprojectCount: openTasks,
    },
    section: {
      add: "Pievienot sadaļu",
      nameLabel: "Sadaļas nosaukums",
      namePlaceholder: "Sadaļas nosaukums, tad Enter",
      actions: (name) => `Darbības ar sadaļu „${name}”`,
      rename: "Pārdēvēt",
      delete: "Dzēst",
      addTask: "Pievienot uzdevumu",
      addTaskPlaceholder: (name) => `Pievienot uzdevumu sadaļā „${name}”…`,
    },
    emptySection: "Šeit nekā nav.",
  },
  task: {
    complete: (title) => `Pabeigt: ${title}`,
    reopen: (title) => `Atjaunot: ${title}`,
    untitled: "Bez nosaukuma",
    subtaskProgress: (done, total) =>
      `Pabeigti ${number(done)} no ${plural(total, {
        zero: "# apakšuzdevumiem",
        one: "# apakšuzdevuma",
        other: "# apakšuzdevumiem",
      })}`,
    dragHandle: (title) => `Pārvietot uzdevumu: ${title}`,
    menu: {
      open: "Atvērt",
      complete: "Pabeigt",
      reopen: "Atjaunot",
      due: "Termiņš",
      noDue: "Bez termiņa",
      priority: "Prioritāte",
      project: "Projekts",
      repeat: "Atkārtošana",
      labels: "Birkas",
      newLabel: "Jauna birka…",
      delete: "Dzēst",
      select: "Atlasīt",
      deselect: "Noņemt atlasi",
      focus: "Pievienot fokusam",
      unfocus: "Noņemt no fokusa",
    },
  },
  selection: {
    toolbar: "Darbības ar atlasītajiem uzdevumiem",
    count: (count) =>
      plural(count, { zero: "Atlasīti # uzdevumi", one: "Atlasīts # uzdevums", other: "Atlasīti # uzdevumi" }),
    select: (title) => `Atlasīt: ${title}`,
    clear: "Noņemt atlasi",
  },
  reorder: {
    instructions:
      "Lai pārvietotu uzdevumu, nospiediet atstarpi vai Enter. Pārvietojiet to ar bultiņām uz augšu un uz leju. Vēlreiz nospiediet atstarpi vai Enter, lai atstātu to jaunajā vietā, vai Escape, lai atceltu.",
    picked: (title, position, total) => `Uzdevums paņemts: ${title}. Vieta ${number(position)} no ${number(total)}.`,
    moved: (title, position, total) => `Uzdevums pārvietots: ${title}. Vieta ${number(position)} no ${number(total)}.`,
    dropped: (title, position, total) => `Uzdevums nolikts: ${title}. Vieta ${number(position)} no ${number(total)}.`,
    cancelled: (title) => `Pārvietošana atcelta. Uzdevums atkal ir savā vietā: ${title}.`,
  },
  due: {
    today: "Šodien",
    tomorrow: "Rīt",
    yesterday: "Vakar",
    savedTime: (time, zone) => `${time} (${zone})`,
  },
  detail: {
    title: "Uzdevums",
    description: "Mainiet uzdevumu. Izmaiņas tiek saglabātas automātiski.",
    fieldTitle: "Nosaukums",
    fieldDescription: "Apraksts",
    descriptionPlaceholder: "Piezīmes, saites, sīkāka informācija…",
    fieldSubtasks: "Apakšuzdevumi",
    subtaskPlaceholder: "Pievienojiet apakšuzdevumu, tad Enter",
    subtaskTitle: "Apakšuzdevuma nosaukums",
    deleteSubtask: (title) => `Dzēst apakšuzdevumu: ${title}`,
    fieldDue: "Termiņš",
    fieldDueTime: "Laiks",
    clearDueTime: "Noņemt laiku",
    dueTimeSavedIn: (time, zone) => `Saglabāts kā ${time} (${zone}).`,
    fieldPriority: "Prioritāte",
    fieldFocus: "Fokuss",
    focusToday: "Šodien fokusā",
    fieldRecurrence: "Atkārtošana",
    fieldReminder: "Atgādinājums",
    reminderNone: "Bez atgādinājuma",
    reminderBefore: (minutes) => {
      if (minutes === 0) return "Termiņa brīdī"
      if (minutes % 1440 === 0) {
        return plural(minutes / 1440, {
          zero: "# dienas iepriekš",
          one: "# dienu iepriekš",
          other: "# dienas iepriekš",
        })
      }
      if (minutes % 60 === 0) return `${number(minutes / 60)} h iepriekš`
      return `${number(minutes)} min iepriekš`
    },
    reminderCustom: (date) => `Atgādināt: ${date}`,
    reminderPast: "Šī atgādinājuma laiks jau ir pagājis.",
    reminderWebHint: "Atgādinājumi ar skaņu darbojas datora, iPhone un Android lietotnēs.",
    fieldPlace: "Vieta",
    fieldProject: "Projekts",
    fieldSection: "Sadaļa",
    noSection: "Bez sadaļas",
    inbox: "Iesūtne",
    created: (date) => `Izveidots: ${date}`,
    completed: (date) => `Pabeigts: ${date}`,
    delete: "Dzēst uzdevumu",
    confirm: "Apstiprināt",
  },
  recurrence: {
    none: "Neatkārtojas",
    day: (interval) =>
      interval === 1
        ? "Katru dienu"
        : plural(interval, { zero: "Ik pēc # dienām", one: "Ik pēc # dienas", other: "Ik pēc # dienām" }),
    weekday: (interval) =>
      interval === 1
        ? "Katru darbdienu"
        : plural(interval, {
            zero: "Ik pēc # darbdienām",
            one: "Ik pēc # darbdienas",
            other: "Ik pēc # darbdienām",
          }),
    week: everyWeek,
    month: (interval) =>
      interval === 1
        ? "Katru mēnesi"
        : plural(interval, { zero: "Ik pēc # mēnešiem", one: "Ik pēc # mēneša", other: "Ik pēc # mēnešiem" }),
    year: (interval) =>
      interval === 1
        ? "Katru gadu"
        : plural(interval, { zero: "Ik pēc # gadiem", one: "Ik pēc # gada", other: "Ik pēc # gadiem" }),
    onWeekdays: (interval, days) =>
      interval === 1 ? `Katru ${dayNames(days, "dienu")}` : `${everyWeek(interval)}, ${dayNames(days, "dienās")}`,
    nth: (index, day) => (day === "" ? (RANKS[index] ?? LAST).name : onNthDay(index, day)),
    anyDay: "diena",
    workday: "darbdiena",
    weekendDay: "brīvdiena",
    onDay: (rule, day) => `${rule}, ${day}`,
    onDayOfMonth: (rule, day, month) => `${rule}, ${ofMonth(month)} ${day}`,
    until: (rule, date) => `${rule}, līdz ${date}`,
    remaining: (rule, count) =>
      count === 1
        ? `${rule}, pēdējā reize`
        : `${rule}, ${plural(count, { zero: "vēl # reizes", one: "vēl # reizi", other: "vēl # reizes" })}`,
    custom: "Pielāgot…",
    customTitle: "Pielāgota atkārtošana",
    customDescription: "Izvēlieties, kad uzdevums parādīsies no jauna.",
    every: "Biežums",
    interval: "Intervāls",
    unit: "Vienība",
    units: {
      day: (count) => plural(count, { zero: "dienu", one: "diena", other: "dienas" }),
      weekday: (count) => plural(count, { zero: "darbdienu", one: "darbdiena", other: "darbdienas" }),
      week: (count) => plural(count, { zero: "nedēļu", one: "nedēļa", other: "nedēļas" }),
      month: (count) => plural(count, { zero: "mēnešu", one: "mēnesis", other: "mēneši" }),
      year: (count) => plural(count, { zero: "gadu", one: "gads", other: "gadi" }),
    },
    weekdays: "Nedēļas dienas",
    monthDay: "Mēneša diena",
    sameDay: (day) => `Mēneša ${number(day)}. datumā`,
    sameDate: "Tajā pašā datumā",
    nthDay: "Noteiktā nedēļas dienā",
    nthIndex: "Kura pēc kārtas",
    nthName: "Diena",
    ends: "Beigas",
    endNever: "Nekad",
    endOn: "Noteiktā datumā",
    endAfter: "Pēc vairākām reizēm",
    endDate: "Beigu datums",
    endCount: "Cik reižu, ieskaitot šo",
    nextDates: (dates) => `Nākamie datumi: ${dates}`,
    onlyOnce: "Pēc šīs reizes uzdevums vairs neparādīsies.",
    cancel: "Atcelt",
    save: "Gatavs",
  },
  reminders: {
    body: "Tickleaf atgādinājums",
    permissionDenied: "Paziņojumi ir izslēgti",
    permissionHint: "Ierīces iestatījumos atļaujiet Tickleaf sūtīt paziņojumus.",
    exact: {
      title: "Atgādinājumi precīzā laikā",
      needed:
        "Lai atgādinātu precīzā laikā, Tickleaf ir vajadzīga Android atļauja. Bez tās atgādinājums var kavēties līdz pat stundai. Ieslēdziet to sadaļā „Signāli un atgādinājumi”.",
      open: "Atvērt Android iestatījumus",
      openFailed: "Nevar atvērt Android iestatījumus",
      later: "Vēlāk",
      on: "Atgādinājumi pienāk precīzā laikā.",
    },
  },
  places: {
    nearby: "Netālu no manis",
    onSite: "Esat uz vietas",
    useMyPosition: "Izmantot manu atrašanās vietu",
    chooseOnMap: "Izvēlēties kartē",
    mapHint: "Meklējiet adresi vai pieskarieties kartei, lai norādītu vietu.",
    searchPlaceholder: "Ievadiet adresi",
    search: "Meklēt",
    searching: "Meklē…",
    noResults: "Nekas nav atrasts",
    searchFailed: "Meklēšana neizdevās. Pārbaudiet savienojumu.",
    confirm: "Gatavs",
    cancel: "Atcelt",
    remove: "Noņemt vietu",
    latitude: "Ģeogrāfiskais platums",
    longitude: "Ģeogrāfiskais garums",
    label: "Vietas nosaukums",
    labelPlaceholder: "Vietas nosaukums (nav obligāts)",
    radius: "Rādiuss",
    meters: (value) => `${value} m`,
    kilometers: (value) => `${value} km`,
    coordinates: (latitude, longitude) => `${latitude},${longitude}`,
    body: "Esat klāt",
    bodyAt: (label) => `Esat klāt: ${label}`,
    permissionDenied: "Nav piekļuves atrašanās vietai",
    permissionHint: "Ierīces iestatījumos atļaujiet Tickleaf izmantot atrašanās vietu.",
    unavailable: "Atrašanās vietu nevar noteikt",
    unavailableHint: "Ieslēdziet ierīcē atrašanās vietas noteikšanu un atgriezieties Tickleaf lietotnē.",
    iosHint: "iPhone un iPad ierīcēs paziņojums par ierašanos parādās tikai tad, kad Tickleaf ir atvērta.",
    webHint: "Atrašanās vieta darbojas iPhone un Android lietotnēs un pārlūkā.",
    backgroundDenied: "Kad lietotne ir aizvērta, paziņojumu par ierašanos nav",
    backgroundHint:
      "Lai saņemtu paziņojumu par ierašanos arī tad, kad lietotne ir aizvērta, ierīces iestatījumos atļaujiet vienmēr izmantot atrašanās vietu.",
    settingsTitle: "Vietas",
    settingsDescription: "Android paziņos, kad nonāksiet uzdevuma vietas tuvumā, pat ja Tickleaf ir aizvērta.",
    backgroundGranted: "Paziņojumi par ierašanos ir ieslēgti, arī kad lietotne ir aizvērta",
    backgroundPrompt: "Atļaut paziņojumus par ierašanos",
    activeCount: (count) =>
      count === 0
        ? "Neviena vieta netiek uzraudzīta"
        : plural(count, {
            zero: "Tiek uzraudzītas # vietas",
            one: "Tiek uzraudzīta # vieta",
            other: "Tiek uzraudzītas # vietas",
          }),
    permissionFailed: "Neizdevās pārbaudīt atļauju",
    favorites: "Iecienītās vietas",
    favoritesDescription: "Vietas, ko uzreiz varat izmantot uzdevumos.",
    addFavorite: "Pievienot vietu",
    saveAsFavorite: "Pievienot iecienītajām",
    alreadyFavorite: "Jau ir starp iecienītajām",
    favoriteSaved: "Vieta pievienota iecienītajām",
    pickFavorite: "Izvēlēties iecienītu vietu",
    noFavorites: "Iecienītu vietu vēl nav.",
    removeFavorite: "Dzēst šo vietu",
    defaultFavoriteLabel: "Jauna vieta",
  },
  labels: {
    title: "Birkas",
    add: "Pievienot birku",
    name: "Birkas nosaukums",
    placeholder: "Pievienojiet birku, tad Enter",
    remove: (name) => `Noņemt birku „${name}”`,
    show: (name) => `Rādīt uzdevumus ar birku „${name}”`,
    onTask: (names) => `Birkas: ${names}`,
    section: "Uzdevumi",
    count: openTasks,
    empty: "Nav nepabeigtu uzdevumu ar šo birku.",
    addTask: (name) => `Pievienot uzdevumu ar birku „${name}”…`,
  },
  links: {
    title: "Saites",
    add: "Pievienot saiti",
    placeholder: "https://…",
    invalid: "Šo saiti nevar atvērt. Ielīmējiet adresi, kas sākas ar https://.",
    open: (title) => `Atvērt „${title}”`,
    openFailed: "Neizdevās atvērt saiti",
    blocked: (title) => `Šādas saites netiek atbalstītas: ${title}`,
    remove: (title) => `Noņemt saiti „${title}”`,
  },
  files: {
    title: "Faili",
    add: "Pievienot failu",
    adding: "Pievieno…",
    open: (name) => `Atvērt „${name}”`,
    save: (name) => `Saglabāt „${name}”`,
    remove: (name) => `Dzēst „${name}”`,
    detail: (type, size) => `${type} · ${size}`,
    fallbackType: "Fails",
    count: files,
    saved: "Fails saglabāts",
    removed: "Fails izdzēsts",
    removeFailed: (name) => `Neizdevās izdzēst „${name}”`,
    failed: (name) => `Neizdevās pievienot „${name}”`,
    openFailed: "Neizdevās atvērt failu",
    saveFailed: "Neizdevās saglabāt failu",
    waiting: "Gaida nosūtīšanu",
    missing: "Vēl nav pieejams",
    previewDescription: "Faila priekšskatījums.",
    unnamed: "Fails",
    errors: {
      unsupported:
        "Serveris vēl neatbalsta failus. Kamēr serveris nav atjaunināts, tie paliek ierīcē, kurā tika pievienoti.",
      quota: "Serverī failiem vairs nepietiek vietas. Tie paliek ierīcē, kurā tika pievienoti.",
      waiting: "Faili tiks nosūtīti pēc pirmās uzdevumu sinhronizācijas.",
      missing: "Šis fails vēl nav pieejams. Tas parādīsies, kad to nosūtīs ierīce, kurā tas atrodas.",
      corrupt: "Fails tika saņemts bojāts vai mainīts. Tas netika atvērts.",
      storageFull: "Šajā ierīcē nepietiek vietas, lai saglabātu failu.",
      tooLarge: (maxMegabytes) => `Fails ir pārāk liels: ne vairāk kā ${number(maxMegabytes)} MB.`,
      interrupted: "Pārsūtīšana pārtrūka. Tā turpināsies vēlāk.",
    },
  },
  assignee: {
    title: "Kam piešķirts",
    none: "Nevienam",
    onTask: (name) => `Piešķirts: ${name}`,
  },
  priority: {
    1: "P1 · Steidzama",
    2: "P2 · Augsta",
    3: "P3 · Parasta",
    4: "P4 · Zema",
  },
  toast: {
    undo: "Atsaukt",
    completed: "Uzdevums pabeigts",
    repeated: (due) => `Nākamā reize: ${due}`,
    reopened: "Uzdevums atjaunots",
    added: "Uzdevums pievienots",
    addedWith: (where) => `Pievienots: ${where}`,
    deleted: "Uzdevums izdzēsts",
    completedMany: completedTasks,
    reopenedMany: (count) =>
      plural(count, { zero: "Atjaunoti # uzdevumi", one: "Atjaunots # uzdevums", other: "Atjaunoti # uzdevumi" }),
    updatedMany: (count) =>
      plural(count, { zero: "Mainīti # uzdevumi", one: "Mainīts # uzdevums", other: "Mainīti # uzdevumi" }),
    deletedMany: (count) =>
      plural(count, { zero: "Izdzēsti # uzdevumi", one: "Izdzēsts # uzdevums", other: "Izdzēsti # uzdevumi" }),
    focused: (count) => `Fokusā: ${tasks(count)}`,
    unfocused: (count) =>
      plural(count, {
        zero: "No fokusa noņemti # uzdevumi",
        one: "No fokusa noņemts # uzdevums",
        other: "No fokusa noņemti # uzdevumi",
      }),
    rescheduled: (count) =>
      plural(count, { zero: "Pārcelti # uzdevumi", one: "Pārcelts # uzdevums", other: "Pārcelti # uzdevumi" }),
    projectCreated: (name) => `Projekts „${name}” izveidots`,
    projectArchived: (name) => `Projekts „${name}” arhivēts`,
    projectArchivedWithSubprojects: (name, count) =>
      `Arhivēts projekts „${name}” un ${plural(count, {
        zero: "# apakšprojekti",
        one: "# apakšprojekts",
        other: "# apakšprojekti",
      })}`,
    projectMoved: (name, parent) =>
      parent === null
        ? `Projekts „${name}” pārvietots uz augšējo līmeni`
        : `Projekts „${name}” pārvietots uz projektu „${parent}”`,
    sectionDeleted: (name) => `Sadaļa „${name}” izdzēsta`,
    failed: "Neizdevās",
  },
  focusSession: {
    title: "Fokusa sesija",
    description: "Pa vienam uzdevumam. Atstarpe: pauzēt vai turpināt. X: pabeigt. N: izlaist. Esc: iziet.",
    position: (current, total) => `${number(current)} / ${number(total)}`,
    timer: "Taimeris",
    durations: "Ilgums",
    minutes: (count) => `${number(count)} min`,
    start: "Sākt",
    pause: "Pauzēt",
    resume: "Turpināt",
    reset: "Atiestatīt",
    timeUp: "Laiks ir beidzies",
    complete: "Pabeigt",
    skip: "Izlaist",
    unfocus: "Noņemt no fokusa",
    quit: "Iziet",
    allDone: "Viss padarīts",
    allDoneDescription: "Šodien fokusā vairs nav uzdevumu.",
  },
  pwa: {
    updateReady: "Pieejams atjauninājums",
    reload: "Pārlādēt",
    offlineReady: "Tickleaf tagad darbojas arī bezsaistē",
  },
  notFound: {
    title: "Lapa nav atrasta",
    description: "Šajā adresē nekā nav.",
    back: "Atgriezties pie šodienas",
  },
  error: {
    title: "Kļūda",
    loadFailed: "Neizdevās parādīt šo lapu",
  },
  onboarding: {
    intro: "Jūsu uzdevumi paliek šajā ierīcē un ir šifrēti ar atslēgu, kas ir tikai jums.",
    start: "Sākt lietot Tickleaf",
    alreadyHaveKey: "Man jau ir atslēga",
    warningTitle: "Pierakstiet šo atslēgu tagad",
    warningDescription: "Tikai ar to var atvērt jūsu uzdevumus citā ierīcē. Neviens nevarēs to atgūt jūsu vietā.",
    copy: "Kopēt",
    copied: "Atslēga nokopēta",
    copyFailed: "Neizdevās nokopēt: atlasiet atslēgu ar roku",
    savedConfirm: "Atslēga ir pierakstīta",
    continue: "Turpināt",
    back: "Atpakaļ",
    yourKey: "Atkopšanas atslēga",
    keyPlaceholder: "XXXX-XXXX-XXXX-…",
    restore: "Izmantot šo atslēgu",
    serverLabel: "Servera adrese",
    serverPlaceholder: "https://tickleaf.example.com",
    serverHint: "Nav obligāti. Atstājiet tukšu, lai glabātu uzdevumus tikai šajā ierīcē.",
    invalidServer: "Nederīga servera adrese: tai jāsākas ar http:// vai https://",
    saveFailed: "Neizdevās saglabāt atslēgu",
    keyGenerationFailed: "Šajā pārlūkā atslēgu izveidot nevar",
    scan: {
      action: "Skenēt QR kodu",
      scanning: "Skenē…",
      aim: "Novietojiet QR kodu rāmī",
      hint: "Jau iestatītā ierīcē: Iestatījumi → Atkopšanas atslēga → Rādīt QR kodu.",
      cameraDenied: "Nav piekļuves kamerai: atļaujiet to, lai skenētu QR kodu",
      failed: "Skenēšana pārtraukta",
      settingsTitle: "Vai atļaut kameru iestatījumos?",
      settingsDescription: "Piekļuve kamerai tika aizliegta. Atļaujiet to ierīces iestatījumos, lai skenētu QR kodu.",
      openSettings: "Atvērt iestatījumus",
    },
    openedLink: {
      title: "Vai atvērt šo kontu šajā ierīcē?",
      description:
        "Jūs atvērāt ierīču savienošanas saiti. Turpiniet tikai tad, ja tā nāk no jūsu pašu ierīces: tas, kas to izveidoja, var lasīt visus šī konta uzdevumus.",
      confirm: "Atvērt šo kontu",
      failed: "Šo savienošanas saiti nevar izmantot",
    },
  },
  sync: {
    indicator: "Sinhronizācija",
    syncNow: "Sinhronizēt tagad",
    report: (pulled, pushed) => `Saņemts: ${number(pulled)}, nosūtīts: ${number(pushed)}`,
    state: {
      local: "Tikai šajā ierīcē",
      syncing: "Sinhronizē…",
      offline: "Nav savienojuma",
      error: "Sinhronizācijas kļūda",
      upToDate: "Viss sinhronizēts",
      never: "Vēl nav sinhronizēts",
      syncedAgo: (when) => `Sinhronizēts ${when}`,
      pending: (count) =>
        count === 0
          ? "Nav ko sūtīt"
          : plural(count, {
              zero: "Nosūtīšanu gaida # izmaiņas",
              one: "Nosūtīšanu gaida # izmaiņa",
              other: "Nosūtīšanu gaida # izmaiņas",
            }),
    },
    errors: {
      network: "Serveris nav sasniedzams. Izmaiņas paliek šajā ierīcē.",
      unauthorized: "Piekļuve liegta: atslēga neatbilst šim kontam serverī.",
      registrationClosed: "Šis serveris nepieņem jaunus kontus.",
      quota: "Šim kontam atvēlētā vieta serverī ir beigusies.",
      tooManyRequests: "Serverim nosūtīts pārāk daudz pieprasījumu. Sinhronizācija turpināsies pēc dažām minūtēm.",
      accountDeleted:
        "Šis konts ir izdzēsts no servera. Jūsu uzdevumi paliek šajā ierīcē, bet vairs netiek sinhronizēti.",
      serverStatus: (status) => `Serveris atbildēja ar kļūdu ${status}.`,
      invalidResponse: "Neparedzēta servera atbilde.",
      unreadable: (seq) =>
        `Ierakstu ${seq} nevar nolasīt: atslēga neatbilst vai dati ir bojāti. Sinhronizācija apturēta.`,
      newerVersion: (seq) => `Ierakstu ${seq} izveidoja jaunāka Tickleaf versija. Atjauniniet lietotni.`,
      invalidEntry: (seq) => `Ieraksts ${seq} ir nepareizi izveidots. Sinhronizācija apturēta.`,
      tooLarge: (count) =>
        `${plural(count, {
          zero: "# vienumi ir pārāk lieli, lai tos sinhronizētu, un paliek",
          one: "# vienums ir pārāk liels, lai to sinhronizētu, un paliek",
          other: "# vienumi ir pārāk lieli, lai tos sinhronizētu, un paliek",
        })} šajā ierīcē: saīsiniet aprakstu (ne vairāk kā ${number(6)} MB). Viss pārējais ir sinhronizēts.`,
      unexpected: "Neparedzēta sinhronizācijas kļūda",
    },
  },
  settings: {
    title: "Iestatījumi",
    cancel: "Atcelt",
    language: {
      title: "Valoda",
      description: "Lietotnes valoda šajā ierīcē. Lai to piemērotu, lietotne tiek startēta no jauna.",
      label: "Lietotnes valoda",
    },
    sync: {
      title: "Sinhronizācija",
      configuredDescription: "Jūsu uzdevumi tiek šifrēti šajā ierīcē, pirms tos nosūta uz serveri.",
      unconfiguredDescription: "Serveris nav iestatīts: jūsu uzdevumi paliek tikai šajā ierīcē.",
      status: "Statuss",
      lastSync: "Pēdējā sinhronizācija",
      pending: "Gaida nosūtīšanu",
      server: "Serveris",
      sameOrigin: "Šis serveris",
      none: "Nav norādīts",
      error: "Pēdējā kļūda",
      serverSave: "Saglabāt",
      serverSaved: "Servera adrese saglabāta",
    },
    recoveryKey: {
      title: "Atkopšanas atslēga",
      description: "Tikai šī atslēga atver jūsu uzdevumus citā ierīcē. Glabājiet to drošā vietā.",
      showKey: "Rādīt atkopšanas atslēgu",
      keyWarningTitle: "Vai rādīt atslēgu?",
      keyWarning:
        "Ikviens, kas redz šo atslēgu, var lasīt visus jūsu uzdevumus. Pārliecinieties, ka neviens neskatās jūsu ekrānā.",
      reveal: "Rādīt",
      hideKey: "Paslēpt atslēgu",
    },
    deviceLink: {
      noServerTitle: "Nav sinhronizācijas servera",
      noServerDescription:
        "Vispirms savienojiet šo ierīci ar serveri: bez tā abām ierīcēm būs kopīga atslēga, bet ne uzdevumi.",
      secretTitle: "Šajā QR kodā ir jūsu šifrēšanas atslēga",
      secretDescription:
        "Ikviens, kas to nofotografē, var lasīt visus jūsu uzdevumus. Rādiet to tikai savai ierīcei un pēc tam paslēpiet.",
      steps: "Pirmoreiz atverot iPhone vai Android lietotni, izvēlieties „Skenēt QR kodu”.",
      show: "Rādīt QR kodu",
      hide: "Paslēpt QR kodu",
      buildFailed: "Neizdevās izveidot QR kodu",
    },
    updates: {
      title: "Atjauninājumi",
      description: {
        web: "Tickleaf atjauninās pati. Varat pārbaudīt arī tagad.",
        desktop: "Tickleaf meklē jaunas versijas un instalē tās ar vienu klikšķi.",
        android: "Jaunās versijas lejupielādē kā APK un instalē virs esošās lietotnes.",
        ios: "Jaunās versijas instalē App Store.",
      },
      installedVersion: "Instalētā versija",
      check: "Meklēt atjauninājumus",
      checking: "Pārbauda…",
      upToDate: "Atjauninājumu nav",
      unavailable: "Šeit pārbaudīt nevar",
      checkFailed: "Neizdevās pārbaudīt, vai ir atjauninājumi",
      releaseUnavailable: "Neizdevās noskaidrot jaunāko versiju",
      available: (version) => `Pieejama versija ${version}`,
      install: "Instalēt un restartēt",
      installing: (percent) => (percent === null ? "Instalē…" : `Instalē… ${number(percent)} %`),
      installFailed: "Neizdevās instalēt atjauninājumu",
      downloadApk: "Lejupielādēt APK",
      openRelease: "Skatīt versiju vietnē GitHub",
      openFailed: "Neizdevās atvērt saiti",
    },
    accounts: {
      title: "Konti",
      description: "Katram kontam ir sava atslēga un savi uzdevumi. Vienlaikus ir atvērts tikai viens konts.",
      active: "Atvērts",
      open: "Atvērt",
      rename: "Pārdēvēt",
      renameTitle: "Pārdēvēt kontu",
      renameLabel: "Konta nosaukums",
      save: "Saglabāt",
      renamed: "Konts pārdēvēts",
      add: "Pievienot kontu",
      addDescription: "Izveidojiet jaunu atslēgu vai ievadiet esoša konta atslēgu. Pēc tam lietotne atvērs šo kontu.",
      failed: "Neizdevās veikt darbību ar kontu",
    },
    export: {
      title: "Eksportēšana",
      description: "Lejupielādējiet visus šī konta uzdevumus CSV failā, ko atver jebkura izklājlapu programma.",
      action: "Eksportēt uz CSV",
      done: "Eksportēšana pabeigta",
      saved: "Fails saglabāts",
      failed: "Neizdevās eksportēt",
    },
    shortcuts: {
      title: "Īsinājumtaustiņi",
      description: "Pārvaldiet uzdevumus bez peles. Nospiediet ?, lai redzētu sarakstu.",
      action: "Rādīt īsinājumtaustiņus",
    },
    mcp: {
      title: "MCP serveris",
      description: "Ļauj MI palīgam, piemēram, Claude Code, lasīt un mainīt atvērtā konta uzdevumus šajā datorā.",
      enable: "Ieslēgt MCP serveri",
      status: "Statuss",
      states: {
        stopped: "Apturēts",
        starting: "Startē…",
        running: "Darbojas",
        error: "Kļūda",
      },
      startFailed: "Serveris netika startēts",
      url: "Adrese",
      port: "Ports",
      portApply: "Lietot",
      invalidPort: (min, max) => `Nederīgs ports: izvēlieties skaitli no ${min} līdz ${max}`,
      token: "Pilnvara",
      copyToken: "Kopēt pilnvaru",
      regenerateToken: "Izveidot jaunu pilnvaru",
      tokenRegenerated: "Izveidota jauna pilnvara: atjauniniet to savos MCP klientos",
      command: "Claude Code komanda",
      copyCommand: "Kopēt komandu",
      copied: "Nokopēts",
      copyFailed: "Neizdevās nokopēt",
      failed: "Neizdevās veikt darbību ar MCP serveri",
      warningTitle: "Pilna piekļuve jūsu uzdevumiem",
      warning:
        "Jebkura programma, kurai ir pilnvara, lasa un maina jūsu uzdevumus. Serveris atbild tikai tad, kad lietotne ir atvērta.",
    },
    device: {
      title: "Šis konts",
      description: "Šī konta lokālā datubāze un atslēga glabājas šajā ierīcē.",
      forget: "Noņemt no šīs ierīces",
      forgetTitle: "Vai noņemt šo kontu no šīs ierīces?",
      forgetWarning: (pending) =>
        pending > 0
          ? `${plural(pending, {
              zero: "# izmaiņas vēl nav sinhronizētas un tiks zaudētas",
              one: "# izmaiņa vēl nav sinhronizēta un tiks zaudēta",
              other: "# izmaiņas vēl nav sinhronizētas un tiks zaudētas",
            })}. Šī konta lokālā datubāze un atslēga tiks izdzēstas no šīs ierīces. Bez atkopšanas atslēgas tā uzdevumi tiks zaudēti.`
          : "Šī konta lokālā datubāze un atslēga tiks izdzēstas no šīs ierīces. Bez atkopšanas atslēgas tā uzdevumi tiks zaudēti.",
      forgetConfirm: "Noņemt",
      deleteServer: "Dzēst no servera",
      deleteServerTitle: "Vai dzēst šo kontu no servera?",
      deleteServerDescription:
        "Visi šī konta uzdevumi tiks izdzēsti no servera un no šīs ierīces. Citas jūsu ierīces tos vairs nesinhronizēs. Šo darbību nevar atsaukt.",
      deleteServerConfirm: "Dzēst visur",
    },
  },
  import: {
    untitledList: "Saraksts bez nosaukuma",
    errors: {
      network: "Neizdodas sazināties ar Microsoft. Sāciet importēšanu vēlreiz: tā nokopēs to, kā trūkst.",
      unauthorized: "Microsoft liedza piekļuvi. Pierakstieties vēlreiz un sāciet importēšanu no jauna.",
      forbidden: "Šis Microsoft konts nedod piekļuvi saviem uzdevumiem.",
      server: "Microsoft To Do atbildēja ar kļūdu. Mēģiniet vēlreiz pēc dažām minūtēm.",
      cancelled: "Importēšana apturēta. Tas, kas jau ir nokopēts, paliek Tickleaf lietotnē.",
    },
    signInErrors: {
      notConfigured: "Šajā Tickleaf versijā pierakstīšanās Microsoft kontā nav iestatīta.",
      popupBlocked: "Pārlūks bloķēja Microsoft logu. Atļaujiet uznirstošos logus un mēģiniet vēlreiz.",
      declined: "Pierakstīšanās Microsoft lapā tika noraidīta vai atcelta.",
      expired: "Pierakstīšanās aizņēma pārāk ilgu laiku. Sāciet no jauna.",
      network: "Neizdodas sazināties ar Microsoft. Pārbaudiet interneta savienojumu.",
      cancelled: "Pierakstīšanās atcelta.",
      failed: "Neizdevās pierakstīties Microsoft kontā.",
    },
    reasons: {
      noteFormatting: "Piezīmes noformējums pazudīs, paliks vienkāršs teksts.",
      noteImages: "Attēli piezīmē netiek kopēti.",
      dueDateGuessed:
        "Microsoft norādītais laiks neatbilst pusnaktij nevienā laika joslā: izmantots visticamākais datums.",
      dueDateUnreadable: "Termiņu nevar nolasīt.",
      unknownTimeZone: "Nezināma laika josla, laiks nolasīts kā pasaules laiks.",
      reminderOff: "Atgādinājums To Do lietotnē ir izslēgts: tas neatskanēs.",
      reminderUnreadable: "Atgādinājumu nevar nolasīt.",
      repeatOtherMonth: "Ikgadējā atkārtošana norādīja citu mēnesi nekā termiņš: tagad tā atbilst termiņam.",
      repeatUnreadable: "Atkārtošanu nevar nolasīt.",
      lowImportance: "Zema svarīguma pakāpe: uzdevums iegūst parasto prioritāti.",
      otherStatus: "Šim statusam nav atbilstības: uzdevums paliek nepabeigts.",
      startDate: "Sākuma datumam nav atbilstības.",
      completionDateMissing: "Nav pabeigšanas datuma: tā vietā izmantots pēdējo izmaiņu datums.",
      completionDateUnused: "Pabeigšanas datums uzdevumam, kas vēl nav pabeigts.",
      stepCompletionDateMissing: "Nav soļa pabeigšanas datuma: tā vietā izmantots pēdējo izmaiņu datums.",
      linkWithoutAddress: "Saite bez adreses: saglabāts tikai tās nosaukums.",
      linkUnsafe: "Bīstama saites adrese, noņemta.",
      linkExternalId: "Sākotnējās lietotnes tehniskā atsauce.",
      technicalDate: "Microsoft tehniskais datums, šeit nav vajadzīgs.",
      unknownField: "Informācija, ko Tickleaf nepazīst.",
      fileUnreadable: "Microsoft nenosūtīja šo failu.",
      fileNotSaved: "Šo failu neizdevās saglabāt šajā ierīcē.",
      detailsUnreadable: "Microsoft nenosūtīja šī uzdevuma soļus, saites vai failus.",
      listUnreadable: "Microsoft nenosūtīja visus šī saraksta uzdevumus.",
    },
    kept: {
      changedInTickleaf: "Mainīts Tickleaf lietotnē: paliek jūsu versija.",
      deletedInTickleaf: "Izdzēsts Tickleaf lietotnē: no jauna netiek izveidots.",
      listRemovedInTickleaf: "Šī uzdevuma saraksts ir izdzēsts Tickleaf lietotnē: tas netiek izveidots no jauna.",
      accountLooksEmpty: "Microsoft konts izskatās tukšs: Tickleaf lietotnē nekas netiek dzēsts.",
    },
    notShared: {
      myDay: "Tas, kas ir sarakstā „Mana diena”",
      manualOrder: "Ar roku sakārtotā secība",
      listGroups: "Sarakstu grupas",
      listAppearance: "Sarakstu krāsa un attēls",
      listMembers: "Kopīgoto sarakstu dalībnieki",
      assignments: "Cilvēki, kam uzdevums piešķirts",
      categoryColors: "Kategoriju krāsa",
    },
  },
  errors: {
    invalidKey: "Nederīga atslēga: pārbaudiet, vai tā ir pilna un bez kļūdām",
    unreadableData: "Datus nevar nolasīt: atslēga neatbilst vai dati ir bojāti",
    invalidDeviceLink: "Nederīgs QR kods: tas nav no Tickleaf",
    unknownDatabaseFormat: "Lokālo datubāzi nevar nolasīt: nezināms formāts",
    storageWriteFailed: "Neizdevās ierakstīt datus IndexedDB krātuvē",
    storageAborted: "IndexedDB darbība pārtraukta",
    invalidLatitude: (value) => `Nederīgs ģeogrāfiskais platums: ${value}`,
    invalidLongitude: (value) => `Nederīgs ģeogrāfiskais garums: ${value}`,
    invalidRadius: (value) => `Nederīgs rādiuss: ${value}`,
    invalidDueTime: (value) => `Nederīgs termiņa laiks: ${value}`,
    dueTimeWithoutDate: "Lai norādītu laiku, vajadzīgs termiņa datums",
    taskNotFound: (id) => `Uzdevums ${id} nav atrasts`,
    projectNotFound: (id) => `Projekts ${id} nav atrasts`,
  },
  sharing: {
    errors: {
      sharedListMove:
        "Kopīgots saraksts paliek savā grupā. Lai pārvietotu to pie saviem projektiem, vispirms pārtrauciet to kopīgot.",
      alreadyShared: "Šis saraksts jau tiek kopīgots ar citu grupu.",
      spaceNotFound: "Grupa nav atrasta",
      memberNotFound: "Šī cilvēka grupā nav",
      ownRemoval: "Lai izietu no grupas, izvēlieties „Pamest grupu”",
      noServer: "Kopīgošanai vajadzīgs serveris. Ievadiet tā adresi.",
      invalidInvite: "Nederīga uzaicinājuma saite: pārbaudiet, vai tā ir pilna",
      newerInvite: "Šim uzaicinājumam vajadzīga jaunāka Tickleaf versija. Atjauniniet lietotni.",
      expiredInvite: "Šī uzaicinājuma termiņš ir beidzies. Palūdziet jaunu saiti.",
      revokedInvite: "Šis uzaicinājums vairs nav derīgs. Palūdziet jaunu saiti.",
      oldServer:
        "Šis Tickleaf serveris ir pārāk vecs, lai izveidotu uzaicinājumus. Palūdziet tam, kas par to rūpējas, to atjaunināt.",
      busy: "Grupa pašlaik mainās citā ierīcē. Pēc brīža mēģiniet vēlreiz.",
    },
  },
  importScreen: {
    title: "Importēšana no Microsoft To Do",
    intro:
      "Jūsu saraksti, uzdevumi un to atgādinājumi parādīsies Tickleaf lietotnē. Microsoft To Do nekas nemainīsies.",
    steps: [
      "Jūs pierakstāties Microsoft kontā",
      "Jūsu saraksti tiek nokopēti šeit",
      "Ģimenes sarakstus atkal kopīgojat ar tuviniekiem",
    ],
    privacy: "Tickleaf lūdz tikai atļauju lasīt jūsu uzdevumus. Jūsu paroli tā nekad neredz.",
    start: "Pierakstīties Microsoft kontā",
    again: "Importēt vēlreiz",
    againHint: "To varat atkārtot, kad vien vēlaties: nekas nedublēsies.",
    later: "Vēlāk",
    signingIn: "Turpiniet Microsoft logā",
    signingInHint: "Izvēlieties savu kontu un atļaujiet Tickleaf lasīt jūsu uzdevumus.",
    code: "Jūsu kods",
    codeHint: "Atveriet Microsoft lapu, ievadiet šo kodu un pierakstieties.",
    openPage: "Atvērt Microsoft lapu",
    codeCopied: "Kods nokopēts",
    running: "Notiek importēšana",
    phases: {
      lists: "Lasa jūsu sarakstus…",
      tasks: "Lasa jūsu uzdevumus…",
      details: "Lasa soļus un failus…",
      saving: "Saglabā šajā ierīcē…",
      files: "Kopē failus…",
      waiting: (seconds) => `Microsoft lūdz pagaidīt ${number(seconds)} s. Pēc tam importēšana turpināsies.`,
    },
    keepOpen: "Pa to laiku varat apskatīt savus sarakstus. Neaizveriet lietotni.",
    stop: "Apturēt",
    interrupted: "Importēšana pārtraukta",
    offline: "Nav savienojuma. Kad tas atjaunosies, importēšana turpināsies pati.",
    resume: "Turpināt",
    signInAgain: "Pierakstīties vēlreiz",
    doneTitle: "Jūsu saraksti ir šeit",
    doneAgainTitle: "Viss ir atjaunināts",
    moved: (taskCount, listCount) =>
      `${tasks(taskCount)} ${plural(listCount, { zero: "# sarakstos", one: "# sarakstā", other: "# sarakstos" })}`,
    changes: (created, updated, deleted) =>
      created + updated + deleted === 0
        ? "Kopš pagājušās reizes nekas nav mainījies."
        : `Jauni: ${number(created)}, mainīti: ${number(updated)}, izdzēsti: ${number(deleted)}`,
    stepsAndFiles: (stepCount, fileCount) =>
      `Kā arī ${plural(stepCount, { zero: "# soļu", one: "# solis", other: "# soļi" })} un ${files(fileCount)}`,
    incomplete: "Kaut kā trūkst. Importējiet vēlreiz, lai papildinātu: nekas nedublēsies.",
    emptyTitle: "Šajā kontā nav uzdevumu",
    empty: "Varbūt jums ir cits Microsoft konts. Darba un skolas konti neder.",
    otherAccount: "Izmēģināt citu kontu",
    converted: "Nedaudz mainīts",
    lost: "Nav nokopēts",
    kept: "Atstāts kā Tickleaf lietotnē",
    notShared: "Šo informāciju Microsoft nekad nenosūta",
    technical: "Tehniskā informācija",
    nothingLost: "Nekas nav zaudēts vai mainīts.",
    details: "Sīkāk",
    concerned: (count) => plural(count, { zero: "# vienumu", one: "# vienums", other: "# vienumi" }),
    more: (count) => plural(count, { zero: "un vēl #", one: "un vēl #", other: "un vēl #" }),
    openLists: "Skatīt manus uzdevumus",
    unavailableTitle: "Šeit importēt nevar",
    unavailable: "Šajā Tickleaf lietotnē pierakstīšanās Microsoft kontā nav ieslēgta. Jautājiet tam, kas to instalēja.",
    back: "Atpakaļ",
    settingsTitle: "Microsoft To Do",
    settingsDescription: "Kopējiet savus sarakstus un uzdevumus no Microsoft To Do, cik reižu vien vēlaties.",
    settingsAction: "Importēt manus sarakstus",
    onboarding: "Pāreju no Microsoft To Do",
    shareTitle: "Atkal kopīgojiet tos ar ģimeni",
    shareDescription:
      "To Do lietotnē šie saraksti bija kopīgoti. Pietiek ar vienu saiti: katrs to atver un saņem visus šos sarakstus.",
  },
  share: {
    share: "Kopīgot",
    shared: "Kopīgots",
    sharedWith: (group, members) =>
      `${group}, ${plural(members, { zero: "# cilvēku", one: "# cilvēks", other: "# cilvēki" })}`,
    dialogTitle: (list) => `Kopīgot sarakstu „${list}”`,
    groupDescription: (list) => `Saraksts „${list}” tiek kopīgots ar šo grupu.`,
    consequence:
      "Šie cilvēki varēs visu redzēt, pievienot, atzīmēt kā pabeigtu un mainīt. Jūsu atgādinājumi un citi saraksti paliks tikai jūsu.",
    withSubprojects: (count) =>
      plural(count, {
        zero: "Kopā ar to tiek kopīgoti # apakšprojekti.",
        one: "Kopā ar to tiek kopīgots # apakšprojekts.",
        other: "Kopā ar to tiek kopīgoti # apakšprojekti.",
      }),
    chooseLists: "Kurus sarakstus kopīgot",
    chooseGroup: "Ar ko?",
    newGroup: "Jauna grupa",
    groupName: "Grupas nosaukums",
    groupNameDefault: "Ģimene",
    yourName: "Jūsu vārds",
    yourNameHint: "Šo vārdu redzēs pārējie.",
    submit: "Kopīgot un izveidot saiti",
    submitExisting: "Kopīgot",
    serverHint: "Jūsu Tickleaf servera adrese. Kopīgotie saraksti caur to tiek sūtīti šifrēti.",
    linkTitle: "Nosūtiet šo saiti",
    linkDescription: "Ikviens, kam tā ir, var pievienoties grupai. Sūtiet to tikai cilvēkiem, kuriem uzticaties.",
    message: (from, group) => `${from} aicina jūs grupā „${group}” lietotnē Tickleaf:`,
    send: "Sūtīt",
    copy: "Kopēt saiti",
    copied: "Saite nokopēta",
    copyFailed: "Neizdevās nokopēt: atlasiet saiti ar roku",
    qr: "Rādīt QR kodu",
    hideQr: "Paslēpt QR kodu",
    qrHint: "Pret to jāpavērš tālruņa kamera.",
    email: "E-pasts",
    whatsapp: "WhatsApp",
    expires: (when) => `Derīga līdz: ${when}`,
    links: "Uzaicinājuma saites",
    newLink: "Izveidot saiti",
    validFor: "Saites derīguma laiks",
    days: (count) => plural(count, { zero: "# dienu", one: "# diena", other: "# dienas" }),
    revoke: "Izslēgt",
    revokeTitle: "Vai izslēgt šo saiti?",
    revokeEffect:
      "Ar šo saiti vairs neviens nevarēs pievienoties. Tie, kas jau ir grupā, paliks. Ja kāds to ir izmantojis, bet grupā nav redzams, arī pārējās saites pārstās darboties.",
    revoked: "Saite izslēgta",
    linkFailed: "Neizdevās sagatavot saiti",
    retry: "Mēģināt vēlreiz",
    members: "Cilvēki",
    you: "jūs",
    rename: "Mainīt manu vārdu",
    alone: "Vēl neviens nav pievienojies.",
    removeMember: (name) => `Izņemt no grupas: ${name}`,
    removeTitle: (name) => `Vai izņemt no grupas: ${name}?`,
    removeDescription: (name) =>
      `${name} vairs neredzēs jaunas izmaiņas. Tas, ko šī cilvēka ierīce jau ir saņēmusi, var tajā palikt. Iepriekš nosūtītās saites pārstās darboties, bet pārējie neko nezaudēs.`,
    remove: "Izņemt",
    removed: (name) => `${name} vairs nav grupā`,
    otherLists: "Citi šīs grupas saraksti",
    groupLists: "Šīs grupas saraksti",
    stop: "Pārtraukt kopīgot šo sarakstu",
    stopTitle: (list) => `Vai pārtraukt kopīgot sarakstu „${list}”?`,
    stopDescription: "Tas atkal būs tikai jūsu, ar visu saturu. Pārējiem tas pazudīs.",
    stopped: "Saraksts vairs netiek kopīgots",
    leave: "Pamest grupu",
    leaveTitle: (group) => `Vai pamest grupu „${group}”?`,
    leaveDescription: "Visi šīs grupas saraksti pazudīs no jūsu ierīcēm. Pārējiem tie paliks.",
    leaveAlone:
      "Šajā grupā esat tikai jūs: tās saraksti tiks zaudēti. Lai tos saglabātu, vispirms pārtrauciet tos kopīgot.",
    leaveUnsent: "Jūsu pēdējās izmaiņas neizdevās nosūtīt. Ja tagad pametīsiet grupu, tās tiks zaudētas.",
    leaveAnyway: "Tomēr pamest",
    left: "Jūs vairs neesat grupā",
    cancel: "Atcelt",
    failed: "Neizdevās",
    offline: "Nav savienojuma: jūsu izmaiņas tiks nosūtītas, kad tas atjaunosies.",
    syncing: "Atjaunina…",
    upToDate: "Viss ir atjaunināts",
    gone: "Šis saraksts vairs nesaņem citu cilvēku izmaiņas. Palūdziet jaunu saiti.",
    inboxTitle: "Izveidojiet sarakstu kopīgošanai",
    inboxDescription:
      "Iesūtne vienmēr paliek tikai jūsu. Pārvietojiet tās uzdevumus uz sarakstu un kopīgojiet šo sarakstu.",
    inboxName: "Saraksta nosaukums",
    inboxNameDefault: "Kopīgie darbi",
    inboxTasks: (count) =>
      `Pārvietot uz to ${plural(count, { zero: "# uzdevumus", one: "# uzdevumu", other: "# uzdevumus" })} no iesūtnes`,
    inboxSubmit: "Izveidot sarakstu",
    settingsTitle: "Kopīgotie saraksti",
    settingsDescription: "Grupas, ar kurām kopīgojat sarakstus.",
    settingsEmpty: "Lai kopīgotu sarakstu, atveriet to un pieskarieties „Kopīgot”.",
    haveLink: "Man atsūtīja saiti",
    manage: "Pārvaldīt",
    lists: (count) => plural(count, { zero: "# sarakstu", one: "# saraksts", other: "# saraksti" }),
    addedBy: (name, when) => `Pievienoja ${name}, ${when}`,
    completedBy: (name, when) => `Pabeidza ${name}, ${when}`,
    joined: (name, group) => `${name} pievienojās grupai „${group}”`,
    taskGone: "Kāds cits šo uzdevumu noņēma",
  },
  leftGroup: {
    title: (group) => `Jūs vairs neesat grupā „${group}”`,
    description: "Tās saraksti joprojām ir šajā ierīcē. Paturiet kopiju sev vai izdzēsiet tos.",
    unsentDescription:
      "Tās sarakstus izdzēsāt citā ierīcē, bet šeit veiktās izmaiņas tā arī netika nosūtītas. Paturiet kopiju sev vai izdzēsiet tos arī šeit.",
    keep: "Paturēt kopiju",
    kept: "Šie saraksti tagad ir tikai jūsu",
    erase: "Dzēst",
    eraseTitle: "Vai dzēst šos sarakstus?",
    eraseDescription: "Tos vairs nevarēs atgūt. Pārējiem grupas cilvēkiem viņu saraksti paliks.",
  },
  join: {
    title: "Uzaicinājums",
    invites: (from) => `${from} aicina jūs`,
    into: (group) => `kopā lietot grupas „${group}” sarakstus`,
    reading: "Atver uzaicinājumu…",
    joining: "Pievienojas grupai…",
    name: "Jūsu vārds",
    nameHint: "Šo vārdu redzēs pārējie.",
    submit: "Pievienoties",
    promise: "Nevajag ne e-pasta, ne paroles. Jūsu pašu saraksti paliek tikai jūsu.",
    account: (label) => `Šie saraksti tiks pievienoti kontam „${label}”.`,
    already: (group) => `Jūs jau esat grupā „${group}”`,
    open: "Atvērt sarakstus",
    haveAccount: "Es jau lietoju Tickleaf citur",
    openApp: "Atvērt lietotnē",
    notNow: "Ne tagad",
    retry: "Mēģināt vēlreiz",
    unusable: "Šis uzaicinājums nedarbojas",
    welcome: (group) => `Jūs esat grupā „${group}”`,
    listsReady: "Pieskarieties sarakstam, lai to atvērtu.",
    listsLater: "Saraksti parādīsies, tiklīdz atjaunosies savienojums.",
    continue: "Turpināt",
    pasteTitle: "Pievienoties ar saiti",
    pasteDescription: "Ielīmējiet saņemto uzaicinājuma saiti.",
    pasteLabel: "Uzaicinājuma saite",
    pasteSubmit: "Atvērt uzaicinājumu",
    otherServer: "Šis uzaicinājums ir no cita Tickleaf servera: tas atveras tā adresē.",
    openThere: "Atvērt saiti",
    localTitle: "Vai sazināties ar šo ierīci?",
    localQuestion: (address) =>
      `Šis uzaicinājums ved uz ierīci jūsu tīklā: ${address}. Turpiniet tikai tad, ja zināt, ka tas ir Tickleaf serveris.`,
    localRefused: (address) =>
      `Tas ved uz ierīci jūsu tīklā: ${address}. Šī vietne ar to nesazinās. Pajautājiet, kādā adresē atvērt Tickleaf.`,
  },
  merge: {
    title: (list) => `Saraksts „${list}” jums ir divreiz`,
    description:
      "Jums ir sava šī saraksta kopija. Apvienojiet to ar kopīgoto sarakstu: nekas nepazudīs un nedublēsies. Pārējie redzēs jūsu piezīmes un izmaiņas, bet jūsu atgādinājumi paliks tikai jūsu.",
    maybeTitle: (mine, shared) => (mine === shared ? `Divi saraksti „${mine}”` : `„${mine}” un „${shared}”`),
    maybeDescription:
      "Vai tas ir viens un tas pats saraksts? Ja jā, apvienojiet tos, lai paliktu tikai viens. Pārējie redzēs jūsu piezīmes un izmaiņas.",
    submit: "Apvienot",
    keep: "Paturēt abus",
    allTitle: (count: number) =>
      plural(count, {
        zero: "# sarakstu jums ir divreiz",
        one: "# saraksts jums ir divreiz",
        other: "# saraksti jums ir divreiz",
      }),
    allDescription:
      "Apvienojiet tos uzreiz ar kopīgotajiem sarakstiem: nekas nepazudīs un nedublēsies. Pārējie redzēs jūsu piezīmes un izmaiņas, bet jūsu atgādinājumi paliks tikai jūsu.",
    all: "Apvienot visus",
    done: "Saraksti apvienoti",
    doneAdded: (count) =>
      plural(count, {
        zero: "Kopīgotajam sarakstam pievienoti # uzdevumi",
        one: "Kopīgotajam sarakstam pievienots # uzdevums",
        other: "Kopīgotajam sarakstam pievienoti # uzdevumi",
      }),
    undo: "Atsaukt",
    undone: "Jūsu saraksts ir atpakaļ",
    undoneAll: "Jūsu saraksti ir atpakaļ",
    questionTitle: "Vai tas ir viens un tas pats uzdevums?",
    questionDescription: "Šie uzdevumi ir līdzīgi. Atzīmējiet tos, kas patiesībā ir viens uzdevums.",
    mine: "Jūsu",
    shared: "Kopīgotajā sarakstā",
    confirm: "Apvienot sarakstus",
    failed: "Neizdevās apvienot sarakstus",
  },
  keyReminder: {
    title: "Nezaudējiet savus uzdevumus",
    description:
      "Pierakstiet savu atslēgu: bez tās uzdevumus nevarēs atgūt, ja pazaudēsiet šo ierīci vai notīrīsiet šī pārlūka datus.",
    show: "Rādīt manu atslēgu",
    later: "Vēlāk",
    dialogDescription: "Uzrakstiet to uz papīra vai glabājiet paroļu pārvaldniekā. Nesūtiet to nevienam.",
    noted: "Atslēga ir pierakstīta",
  },
  accounts: {
    defaultLabel: (n) => `Konts ${number(n)}`,
    switcher: "Mainīt kontu",
  },
  export: {
    columns: [
      "Nosaukums",
      "Apraksts",
      "Projekts",
      "Galvenais uzdevums",
      "Termiņš",
      "Laiks",
      "Atkārtošana",
      "Vieta",
      "Prioritāte",
      "Fokuss",
      "Statuss",
      "Pabeigšanas datums",
      "Izveides datums",
      "Birkas",
      "Saites",
      "Piešķirts",
    ],
    open: "Nepabeigts",
    done: "Pabeigts",
  },
  seed: {
    projects: ["Darbs", "Mājas", "Personīgi"],
    tasks: [
      {
        title: "Pārskatīt projekta atskaiti",
        description: "3. un 4. nodaļa, pēc tam nosūtīt piezīmes.",
        dueOffset: -1,
        priority: 1,
        projectIndex: 0,
      },
      { title: "Samaksāt elektrības rēķinu", dueOffset: 0, priority: 2, projectIndex: 1 },
      { title: "Nopirkt spuldzes", dueOffset: 0, priority: 4, projectIndex: 1 },
      { title: "Piezvanīt zobārstam", dueOffset: 1, priority: 3, projectIndex: 2 },
      { title: "Sakārtot vasaras fotogrāfijas", dueOffset: null, priority: 4, projectIndex: null },
    ],
  },
}
