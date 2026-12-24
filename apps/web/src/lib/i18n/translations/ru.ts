import type { Translation } from "../dictionary"
import { textTools } from "../text-tools"

/*
 * Form of address: вы (lower case). Quotation marks: «…». Buttons: infinitive. The letter ё is always written.
 * A name typed by a person is never declined: it stands in «…» after its noun, or after a colon. Verbs in the past
 * tense would show the gender of the person: use the present, the future or a noun.
 *
 * - task: задача (an open one is активная)
 * - subtask: подзадача
 * - project: проект
 * - section: раздел
 * - inbox: Входящие
 * - upcoming: Предстоящие
 * - focus: фокус
 * - matrix: матрица
 * - completed: завершённая
 * - overdue: просроченная
 * - due date: срок
 * - reminder: напоминание
 * - repeat: повтор
 * - priority: приоритет
 * - label: метка
 * - place: место
 * - assigned to: исполнитель
 * - list: список
 * - group: группа
 * - step: шаг
 * - account: аккаунт
 * - recovery key: ключ восстановления
 * - server: сервер
 * - sync: синхронизация
 * - settings: настройки
 */

const { number, plural } = textTools("ru")

const tasks = (count: number) => plural(count, { one: "# задача", few: "# задачи", many: "# задач" })

const openTasks = (count: number) =>
  plural(count, { one: "# активная задача", few: "# активные задачи", many: "# активных задач" })

const subprojects = (count: number) => plural(count, { one: "# подпроект", few: "# подпроекта", many: "# подпроектов" })

const files = (count: number) => plural(count, { one: "# файл", few: "# файла", many: "# файлов" })

const days = (count: number) => plural(count, { one: "# день", few: "# дня", many: "# дней" })

const everyWeek = (interval: number) =>
  interval === 1
    ? "Каждую неделю"
    : plural(interval, { one: "Каждую #-ю неделю", few: "Каждые # недели", many: "Каждые # недель" })

type Rank = { masculine: string; feminine: string; neuter: string }

const RANKS: Readonly<Record<number, Rank>> = {
  1: { masculine: "первый", feminine: "первую", neuter: "первое" },
  2: { masculine: "второй", feminine: "вторую", neuter: "второе" },
  3: { masculine: "третий", feminine: "третью", neuter: "третье" },
  4: { masculine: "четвёртый", feminine: "четвёртую", neuter: "четвёртое" },
}

const LAST: Rank = { masculine: "последний", feminine: "последнюю", neuter: "последнее" }

/** "в первый понедельник", "во вторую среду": the names of days come in the nominative. */
function onNthDay(index: number, day: string): string {
  const rank = RANKS[index] ?? LAST
  const preposition = index === 2 ? "во" : "в"
  if (day.includes(" и ")) return `${preposition} ${rank.masculine} из дней (${day})`
  if (day.endsWith("а")) return `${preposition} ${rank.feminine} ${day.replace(/а$/, "у")}`
  if (day.endsWith("е")) return `${preposition} ${rank.neuter} ${day}`
  return `${preposition} ${rank.masculine} ${day}`
}

/** "январь" gives "января", "март" gives "марта". */
function ofMonth(month: string): string {
  return month.replace(/[ьй]$/, "я").replace(/т$/, "та")
}

export const translation: Translation = {
  app: {
    name: "Tickleaf",
  },
  common: {
    close: "Закрыть",
  },
  boot: {
    opening: "Открываем ваши задачи…",
    openFailed: "Не удалось открыть локальную базу данных",
    noIndexedDb:
      "Хранилище браузера (IndexedDB) недоступно. Выйдите из режима инкогнито или разрешите этому сайту хранить данные.",
    retry: "Повторить",
    unexpected: "Непредвиденная ошибка",
    saveFailed: "Не удалось сохранить на устройстве, пробуем ещё раз. Не закрывайте приложение.",
    blockedTitle: "Tickleaf уже открыт в другой вкладке",
    blockedDescription: "Продолжайте в той вкладке или закройте её: тогда Tickleaf сам откроется здесь.",
    newerDatabase:
      "Ваши задачи открывали в более новой версии Tickleaf. Обновите приложение или перезагрузите страницу. Ничего не потеряно.",
    storageFull:
      "На этом устройстве не хватает места. Освободите его и повторите попытку. Ваши задачи по-прежнему здесь.",
    olderChanges:
      "Некоторые изменения, сделанные в старой версии Tickleaf, касаются задач или списков, которые с тех пор удалены или стали общими. Изменённые задачи вернулись, во «Входящие», если их списка больше нет. Остальные из этих изменений не сохранены.",
  },
  nav: {
    views: "Обзор",
    inbox: "Входящие",
    today: "Сегодня",
    focus: "Фокус",
    upcoming: "Предстоящие",
    matrix: "Матрица",
    completed: "Завершённые",
    projects: "Проекты",
    newProject: "Новый проект",
    projectName: "Название проекта",
    projectNamePlaceholder: "Название проекта, затем Enter",
    subprojectNamePlaceholder: "Название подпроекта, затем Enter",
    expandProject: (name) => `Развернуть «${name}»`,
    collapseProject: (name) => `Свернуть «${name}»`,
    settings: "Настройки",
    more: "Ещё",
    openMenu: "Открыть меню",
    breadcrumb: "Путь к странице",
    drawerTitle: "Навигация",
    drawerDescription: "Обзор и проекты.",
  },
  colors: {
    gray: "Серый",
    red: "Красный",
    orange: "Оранжевый",
    yellow: "Жёлтый",
    green: "Зелёный",
    teal: "Бирюзовый",
    blue: "Синий",
    indigo: "Индиго",
    purple: "Фиолетовый",
    pink: "Розовый",
  },
  search: {
    label: "Поиск",
    placeholder: "Поиск на этой странице…",
  },
  shortcuts: {
    title: "Сочетания клавиш",
    description: "Они не работают, пока вы вводите текст в поле.",
    groups: {
      navigation: "Навигация",
      tasks: "Задачи",
      general: "Общие",
    },
    sequence: "затем",
    or: "или",
    keys: {
      enter: "Enter",
      escape: "Esc",
      down: "↓",
      up: "↑",
      click: "Щелчок",
      shift: "Shift",
    },
    goInbox: "Открыть «Входящие»",
    goToday: "Открыть «Сегодня»",
    goFocus: "Открыть «Фокус»",
    goUpcoming: "Открыть «Предстоящие»",
    goMatrix: "Открыть матрицу Эйзенхауэра",
    goCompleted: "Открыть завершённые задачи",
    goSettings: "Открыть настройки",
    focusQuickAdd: "Добавить задачу",
    nextTask: "Следующая задача",
    previousTask: "Предыдущая задача",
    openTask: "Открыть задачу",
    toggleTask: "Завершить или возобновить задачу",
    selectTask: "Выбрать задачу или снять выбор",
    clearSelection: "Снять выбор со всех задач",
    focusSearch: "Открыть поиск",
    leaveField: "Очистить поиск или выйти из поля",
    toggleSidebar: "Показать или скрыть боковую панель",
    showShortcuts: "Показать сочетания клавиш",
  },
  theme: {
    title: "Тема",
    light: "Светлая",
    dark: "Тёмная",
    system: "Как в системе",
  },
  quickAdd: {
    label: "Добавить задачу",
    placeholder: "Добавить задачу…",
    placeholderToday: "Задача на сегодня…",
    placeholderProject: (project) => `Добавить задачу в «${project}»…`,
    submit: "Добавить",
    hintLabel: "Что можно указать",
    hintTokens: ["24.12.", "14:30", "tomorrow", "every monday and thursday", "!focus", "p1…p4", "#Проект", "@метка"],
  },
  views: {
    today: {
      title: "Сегодня",
      overdue: "Просроченные",
      reschedule: "На сегодня",
      section: "Сегодня",
      emptyAfterOverdue: "Больше на сегодня ничего не запланировано.",
      empty: "Свободный день. Добавьте задачу или отдохните.",
    },
    focus: {
      title: "Фокус",
      description: (count, limit) => `${number(count)} из ${number(limit)}`,
      overLimit: (count, limit) =>
        `${tasks(count)} в фокусе. Если их больше ${number(limit)}, оставьте только самое важное.`,
      section: "Мой день",
      empty: "Выберите от 3 до 5 задач на день и начните фокус-сессию.",
      suggestions: "Предложения",
      addAll: "Всё в фокус",
      start: "Начать",
    },
    upcoming: {
      title: "Предстоящие",
      description: "Ближайшие 7 дней, затем всё остальное.",
      emptyDay: "Ничего не запланировано.",
      later: "Позже",
      empty: "Нет задач с предстоящим сроком.",
    },
    matrix: {
      title: "Матрица Эйзенхауэра",
      description: "Важно: приоритет P1 или P2. Срочно: срок в ближайшие 2 дня или уже прошёл.",
      quadrants: {
        doFirst: { title: "Срочно и важно", action: "Сделать", empty: "Ничего срочного и важного." },
        schedule: { title: "Важно, не срочно", action: "Запланировать", empty: "Планировать нечего." },
        delegate: { title: "Срочно, не важно", action: "Поручить", empty: "Поручать нечего." },
        eliminate: { title: "Не срочно и не важно", action: "Отбросить", empty: "Отбрасывать нечего." },
      },
    },
    completed: {
      title: "Завершённые",
      description: (count) =>
        plural(count, { one: "# задача завершена", few: "# задачи завершены", many: "# задач завершено" }),
      section: "История",
      empty: "Завершённых задач пока нет.",
      restore: "Возобновить",
    },
    inbox: {
      title: "Входящие",
      description: "Задачи без проекта, которые нужно разобрать.",
      section: "Разобрать",
      empty: "Во входящих пусто. Отличная работа.",
    },
    project: {
      fallbackTitle: "Проект",
      description: openTasks,
      section: "Задачи",
      distribution: (parts) => `Распределение: ${parts.join(", ")}`,
      empty: "В этом проекте нет активных задач.",
      notFound: "Такого проекта нет, или он в архиве.",
      backToInbox: "Открыть «Входящие»",
      actions: "Действия с проектом",
      rename: "Переименовать",
      renameLabel: "Название проекта",
      renameTitle: "Переименовать проект",
      save: "Сохранить",
      archive: "Архивировать",
      archiveTitle: "Архивировать этот проект?",
      archiveDescription:
        "Проект и его подпроекты исчезнут с боковой панели. Их активные задачи вернутся во «Входящие».",
      cancel: "Отмена",
      addSubproject: "Добавить подпроект",
      newSubproject: "Новый подпроект",
      newSubprojectDescription: (parent) => `Подпроект появится внутри проекта «${parent}».`,
      color: "Цвет",
      move: "Переместить в…",
      moveTitle: "Переместить проект",
      moveDescription: (name) => `Выберите, внутри какого проекта будет «${name}».`,
      moveToRoot: "Ни в каком (верхний уровень)",
      subprojects: "Подпроекты",
      subprojectCount: openTasks,
    },
    section: {
      add: "Добавить раздел",
      nameLabel: "Название раздела",
      namePlaceholder: "Название раздела, затем Enter",
      actions: (name) => `Действия с разделом «${name}»`,
      rename: "Переименовать",
      delete: "Удалить",
      addTask: "Добавить задачу",
      addTaskPlaceholder: (name) => `Добавить задачу в «${name}»…`,
    },
    emptySection: "Здесь пусто.",
  },
  task: {
    complete: (title) => `Завершить: ${title}`,
    reopen: (title) => `Возобновить: ${title}`,
    untitled: "Без названия",
    subtaskProgress: (done, total) =>
      `Завершено ${number(done)} из ${plural(total, { one: "# подзадачи", few: "# подзадач", many: "# подзадач" })}`,
    dragHandle: (title) => `Переместить задачу: ${title}`,
    menu: {
      open: "Открыть",
      complete: "Завершить",
      reopen: "Возобновить",
      due: "Срок",
      noDue: "Без срока",
      priority: "Приоритет",
      project: "Проект",
      repeat: "Повтор",
      labels: "Метки",
      newLabel: "Новая метка…",
      delete: "Удалить",
      select: "Выбрать",
      deselect: "Снять выбор",
      focus: "Добавить в фокус",
      unfocus: "Убрать из фокуса",
    },
  },
  selection: {
    toolbar: "Действия с выбранными задачами",
    count: (count) => plural(count, { one: "Выбрана # задача", few: "Выбраны # задачи", many: "Выбрано # задач" }),
    select: (title) => `Выбрать: ${title}`,
    clear: "Снять выбор",
  },
  reorder: {
    instructions:
      "Чтобы переместить задачу, нажмите пробел или Enter. Двигайте её стрелками вверх и вниз. Нажмите пробел или Enter ещё раз, чтобы оставить её на новом месте, или Escape, чтобы отменить.",
    picked: (title, position, total) => `Задача взята: ${title}. Место ${number(position)} из ${number(total)}.`,
    moved: (title, position, total) => `Задача перемещена: ${title}. Место ${number(position)} из ${number(total)}.`,
    dropped: (title, position, total) => `Задача поставлена: ${title}. Место ${number(position)} из ${number(total)}.`,
    cancelled: (title) => `Перемещение отменено. Задача снова на прежнем месте: ${title}.`,
  },
  due: {
    today: "Сегодня",
    tomorrow: "Завтра",
    yesterday: "Вчера",
    savedTime: (time, zone) => `${time} (${zone})`,
  },
  detail: {
    title: "Задача",
    description: "Измените задачу. Изменения сохраняются автоматически.",
    fieldTitle: "Название",
    fieldDescription: "Описание",
    descriptionPlaceholder: "Заметки, ссылки, подробности…",
    fieldSubtasks: "Подзадачи",
    subtaskPlaceholder: "Добавьте подзадачу, затем Enter",
    subtaskTitle: "Название подзадачи",
    deleteSubtask: (title) => `Удалить подзадачу: ${title}`,
    fieldDue: "Срок",
    fieldDueTime: "Время",
    clearDueTime: "Убрать время",
    dueTimeSavedIn: (time, zone) => `Сохранено как ${time} (${zone}).`,
    fieldPriority: "Приоритет",
    fieldFocus: "Фокус",
    focusToday: "В фокусе сегодня",
    fieldRecurrence: "Повтор",
    fieldReminder: "Напоминание",
    reminderNone: "Без напоминания",
    reminderBefore: (minutes) => {
      if (minutes === 0) return "В момент срока"
      if (minutes % 1440 === 0) return `За ${days(minutes / 1440)}`
      if (minutes % 60 === 0) return `За ${number(minutes / 60)} ч`
      return `За ${number(minutes)} мин`
    },
    reminderCustom: (date) => `Напомнить: ${date}`,
    reminderPast: "Время этого напоминания уже прошло.",
    reminderWebHint: "Напоминания со звуком приходят в приложениях для компьютера, iPhone и Android.",
    fieldPlace: "Место",
    fieldProject: "Проект",
    fieldSection: "Раздел",
    noSection: "Без раздела",
    inbox: "Входящие",
    created: (date) => `Создана: ${date}`,
    completed: (date) => `Завершена: ${date}`,
    delete: "Удалить задачу",
    confirm: "Подтвердить",
  },
  recurrence: {
    none: "Не повторяется",
    day: (interval) =>
      interval === 1
        ? "Каждый день"
        : plural(interval, { one: "Каждый #-й день", few: "Каждые # дня", many: "Каждые # дней" }),
    weekday: (interval) =>
      interval === 1
        ? "Каждый будний день"
        : plural(interval, {
            one: "Каждый #-й будний день",
            few: "Каждые # будних дня",
            many: "Каждые # будних дней",
          }),
    week: everyWeek,
    month: (interval) =>
      interval === 1
        ? "Каждый месяц"
        : plural(interval, { one: "Каждый #-й месяц", few: "Каждые # месяца", many: "Каждые # месяцев" }),
    year: (interval) =>
      interval === 1
        ? "Каждый год"
        : plural(interval, { one: "Каждый #-й год", few: "Каждые # года", many: "Каждые # лет" }),
    onWeekdays: (interval, weekdays) => `${everyWeek(interval)}: ${weekdays}`,
    nth: (index, day) => (day === "" ? (RANKS[index] ?? LAST).masculine : onNthDay(index, day)),
    anyDay: "день",
    workday: "будний день",
    weekendDay: "выходной день",
    onDay: (rule, day) => `${rule} ${day}`,
    onDayOfMonth: (rule, day, month) => `${rule} ${day} ${ofMonth(month)}`,
    until: (rule, date) => `${rule}, до ${date}`,
    remaining: (rule, count) =>
      count === 1
        ? `${rule}, последний раз`
        : `${rule}, ${plural(count, { one: "ещё # раз", few: "ещё # раза", many: "ещё # раз" })}`,
    custom: "Настроить…",
    customTitle: "Свой повтор",
    customDescription: "Выберите, когда задача появится снова.",
    every: "Периодичность",
    interval: "Интервал",
    unit: "Единица",
    units: {
      day: (count) => plural(count, { one: "день", few: "дня", many: "дней" }),
      weekday: (count) => plural(count, { one: "будний день", few: "будних дня", many: "будних дней" }),
      week: (count) => plural(count, { one: "неделя", few: "недели", many: "недель" }),
      month: (count) => plural(count, { one: "месяц", few: "месяца", many: "месяцев" }),
      year: (count) => plural(count, { one: "год", few: "года", many: "лет" }),
    },
    weekdays: "Дни недели",
    monthDay: "День месяца",
    sameDay: (day) => `${number(day)}-го числа`,
    sameDate: "В ту же дату",
    nthDay: "В определённый день недели",
    nthIndex: "Который по счёту",
    nthName: "День",
    ends: "Окончание",
    endNever: "Никогда",
    endOn: "В определённую дату",
    endAfter: "После нескольких повторов",
    endDate: "Дата окончания",
    endCount: "Сколько раз, включая этот",
    nextDates: (dates) => `Следующие даты: ${dates}`,
    onlyOnce: "После этого раза задача больше не появится.",
    cancel: "Отмена",
    save: "Готово",
  },
  reminders: {
    body: "Напоминание Tickleaf",
    permissionDenied: "Уведомления выключены",
    permissionHint: "Разрешите уведомления для Tickleaf в настройках устройства.",
    exact: {
      title: "Напоминания точно в срок",
      needed:
        "Чтобы напоминать точно в срок, Tickleaf нужно разрешение Android. Без него напоминание может прийти с опозданием до часа. Включите его на странице «Будильники и напоминания».",
      open: "Открыть настройки Android",
      openFailed: "Не удалось открыть настройки Android",
      later: "Позже",
      on: "Напоминания приходят точно в срок.",
    },
  },
  places: {
    nearby: "Рядом со мной",
    onSite: "На месте",
    useMyPosition: "Моё местоположение",
    chooseOnMap: "Выбрать на карте",
    mapHint: "Найдите адрес или коснитесь карты, чтобы указать место.",
    searchPlaceholder: "Введите адрес",
    search: "Найти",
    searching: "Ищем…",
    noResults: "Ничего не найдено",
    searchFailed: "Поиск не удался. Проверьте подключение.",
    confirm: "Готово",
    cancel: "Отмена",
    remove: "Убрать место",
    latitude: "Широта",
    longitude: "Долгота",
    label: "Название места",
    labelPlaceholder: "Название места (необязательно)",
    radius: "Радиус",
    meters: (value) => `${value} м`,
    kilometers: (value) => `${value} км`,
    coordinates: (latitude, longitude) => `${latitude},${longitude}`,
    body: "Вы на месте",
    bodyAt: (label) => `Вы на месте: ${label}`,
    permissionDenied: "Нет доступа к геолокации",
    permissionHint: "Разрешите Tickleaf доступ к геолокации в настройках устройства.",
    unavailable: "Местоположение не определяется",
    unavailableHint: "Включите геолокацию на устройстве и вернитесь в Tickleaf.",
    iosHint: "На iPhone и iPad уведомление о прибытии приходит, только пока Tickleaf открыт.",
    webHint: "Геолокация работает в приложениях для iPhone и Android и в браузере.",
    backgroundDenied: "Нет уведомлений о прибытии, когда приложение закрыто",
    backgroundHint:
      "Чтобы получать уведомления о прибытии и при закрытом приложении, разрешите постоянный доступ к геолокации в настройках устройства.",
    settingsTitle: "Места",
    settingsDescription: "Android сообщит, когда вы окажетесь рядом с местом задачи, даже если Tickleaf закрыт.",
    backgroundGranted: "Уведомления о прибытии включены, даже когда приложение закрыто",
    backgroundPrompt: "Разрешить уведомления о прибытии",
    activeCount: (count) =>
      count === 0
        ? "Ни одно место не отслеживается"
        : plural(count, { one: "Отслеживается # место", few: "Отслеживаются # места", many: "Отслеживается # мест" }),
    permissionFailed: "Не удалось проверить разрешение",
    favorites: "Избранные места",
    favoritesDescription: "Готовые места для ваших задач.",
    addFavorite: "Добавить место",
    saveAsFavorite: "Добавить в избранное",
    alreadyFavorite: "Уже в избранном",
    favoriteSaved: "Место добавлено в избранное",
    pickFavorite: "Выбрать избранное место",
    noFavorites: "Избранных мест пока нет.",
    removeFavorite: "Удалить это место",
    defaultFavoriteLabel: "Новое место",
  },
  labels: {
    title: "Метки",
    add: "Добавить метку",
    name: "Название метки",
    placeholder: "Добавьте метку, затем Enter",
    remove: (name) => `Убрать метку «${name}»`,
    show: (name) => `Показать задачи с меткой «${name}»`,
    onTask: (names) => `Метки: ${names}`,
    section: "Задачи",
    count: openTasks,
    empty: "Нет активных задач с этой меткой.",
    addTask: (name) => `Добавить задачу с меткой «${name}»…`,
  },
  links: {
    title: "Ссылки",
    add: "Добавить ссылку",
    placeholder: "https://…",
    invalid: "Эту ссылку нельзя открыть. Вставьте адрес, который начинается с https://.",
    open: (title) => `Открыть «${title}»`,
    openFailed: "Не удалось открыть ссылку",
    blocked: (title) => `Такие ссылки не поддерживаются: ${title}`,
    remove: (title) => `Убрать ссылку «${title}»`,
  },
  files: {
    title: "Файлы",
    add: "Добавить файл",
    adding: "Добавляем…",
    open: (name) => `Открыть «${name}»`,
    save: (name) => `Сохранить «${name}»`,
    remove: (name) => `Удалить «${name}»`,
    detail: (type, size) => `${type} · ${size}`,
    fallbackType: "Файл",
    count: files,
    saved: "Файл сохранён",
    removed: "Файл удалён",
    removeFailed: (name) => `Не удалось удалить «${name}»`,
    failed: (name) => `Не удалось добавить «${name}»`,
    openFailed: "Не удалось открыть файл",
    saveFailed: "Не удалось сохранить файл",
    waiting: "Ожидает отправки",
    missing: "Пока недоступен",
    previewDescription: "Предпросмотр файла.",
    unnamed: "Файл",
    errors: {
      unsupported:
        "Сервер пока не поддерживает файлы. До его обновления они останутся на том устройстве, где их добавили.",
      quota: "На сервере не хватает места для файлов. Они останутся на том устройстве, где их добавили.",
      waiting: "Файлы отправятся после первой синхронизации задач.",
      missing: "Этот файл пока недоступен. Сначала его должно отправить устройство, на котором он есть.",
      corrupt: "Файл пришёл повреждённым или изменённым. Он не был открыт.",
      storageFull: "На этом устройстве не хватает места, чтобы сохранить файл.",
      tooLarge: (maxMegabytes) => `Файл слишком большой: не более ${number(maxMegabytes)} МБ.`,
      interrupted: "Передача прервалась. Она продолжится позже.",
    },
  },
  assignee: {
    title: "Исполнитель",
    none: "Не назначен",
    onTask: (name) => `Исполнитель: ${name}`,
  },
  priority: {
    1: "P1 · Срочный",
    2: "P2 · Высокий",
    3: "P3 · Обычный",
    4: "P4 · Низкий",
  },
  toast: {
    undo: "Отменить",
    completed: "Задача завершена",
    repeated: (due) => `Следующий раз: ${due}`,
    reopened: "Задача возобновлена",
    added: "Задача добавлена",
    addedWith: (where) => `Добавлено: ${where}`,
    deleted: "Задача удалена",
    completedMany: (count) =>
      plural(count, { one: "# задача завершена", few: "# задачи завершены", many: "# задач завершено" }),
    reopenedMany: (count) =>
      plural(count, { one: "# задача возобновлена", few: "# задачи возобновлены", many: "# задач возобновлено" }),
    updatedMany: (count) =>
      plural(count, { one: "# задача изменена", few: "# задачи изменены", many: "# задач изменено" }),
    deletedMany: (count) =>
      plural(count, { one: "# задача удалена", few: "# задачи удалены", many: "# задач удалено" }),
    focused: (count) => `${tasks(count)} в фокусе`,
    unfocused: (count) =>
      `${plural(count, { one: "# задача убрана", few: "# задачи убраны", many: "# задач убрано" })} из фокуса`,
    rescheduled: (count) =>
      plural(count, { one: "# задача перенесена", few: "# задачи перенесены", many: "# задач перенесено" }),
    projectCreated: (name) => `Проект «${name}» создан`,
    projectArchived: (name) => `Проект «${name}» в архиве`,
    projectArchivedWithSubprojects: (name, count) => `Проект «${name}» и ${subprojects(count)} в архиве`,
    projectMoved: (name, parent) =>
      parent === null
        ? `Проект «${name}» перемещён на верхний уровень`
        : `Проект «${name}» перемещён в проект «${parent}»`,
    sectionDeleted: (name) => `Раздел «${name}» удалён`,
    failed: "Не получилось",
  },
  focusSession: {
    title: "Фокус-сессия",
    description: "По одной задаче за раз. Пробел: пауза или продолжение. X: завершить. N: пропустить. Esc: выйти.",
    position: (current, total) => `${number(current)} / ${number(total)}`,
    timer: "Таймер",
    durations: "Длительность",
    minutes: (count) => `${number(count)} мин`,
    start: "Начать",
    pause: "Пауза",
    resume: "Продолжить",
    reset: "Сбросить",
    timeUp: "Время вышло",
    complete: "Завершить",
    skip: "Пропустить",
    unfocus: "Убрать из фокуса",
    quit: "Выйти",
    allDone: "Всё сделано",
    allDoneDescription: "На сегодня в фокусе больше нет задач.",
  },
  pwa: {
    updateReady: "Доступно обновление",
    reload: "Перезагрузить",
    offlineReady: "Tickleaf теперь работает и без интернета",
  },
  notFound: {
    title: "Страница не найдена",
    description: "По этому адресу ничего нет.",
    back: "Вернуться в «Сегодня»",
  },
  error: {
    title: "Ошибка",
    loadFailed: "Не удалось показать эту страницу",
  },
  onboarding: {
    intro: "Ваши задачи хранятся на этом устройстве и зашифрованы ключом, который есть только у вас.",
    start: "Начать пользоваться Tickleaf",
    alreadyHaveKey: "У меня уже есть ключ",
    warningTitle: "Запишите этот ключ сейчас",
    warningDescription:
      "Только с ним можно открыть ваши задачи на другом устройстве. Никто не сможет его восстановить.",
    copy: "Скопировать",
    copied: "Ключ скопирован",
    copyFailed: "Не удалось скопировать: выделите ключ вручную",
    savedConfirm: "Ключ записан",
    continue: "Продолжить",
    back: "Назад",
    yourKey: "Ключ восстановления",
    keyPlaceholder: "XXXX-XXXX-XXXX-…",
    restore: "Использовать этот ключ",
    serverLabel: "Адрес сервера",
    serverPlaceholder: "https://tickleaf.example.com",
    serverHint: "Необязательно. Оставьте поле пустым, чтобы хранить задачи только на этом устройстве.",
    invalidServer: "Неверный адрес сервера: он должен начинаться с http:// или https://",
    saveFailed: "Не удалось сохранить ключ",
    keyGenerationFailed: "В этом браузере нельзя создать ключ",
    scan: {
      action: "Сканировать QR-код",
      scanning: "Сканируем…",
      aim: "Наведите рамку на QR-код",
      hint: "На уже настроенном устройстве: Настройки → Ключ восстановления → Показать QR-код.",
      cameraDenied: "Нет доступа к камере: разрешите его, чтобы сканировать QR-код",
      failed: "Сканирование прервано",
      settingsTitle: "Разрешить доступ к камере в настройках?",
      settingsDescription:
        "Доступ к камере был запрещён. Разрешите его в настройках устройства, чтобы сканировать QR-код.",
      openSettings: "Открыть настройки",
    },
    openedLink: {
      title: "Открыть этот аккаунт на этом устройстве?",
      description:
        "Вы открыли ссылку для подключения устройства. Продолжайте, только если она с одного из ваших устройств: тот, кто её создал, может читать все задачи этого аккаунта.",
      confirm: "Открыть этот аккаунт",
      failed: "Эту ссылку для подключения нельзя использовать",
    },
  },
  sync: {
    indicator: "Синхронизация",
    syncNow: "Синхронизировать сейчас",
    report: (pulled, pushed) => `Получено: ${number(pulled)}, отправлено: ${number(pushed)}`,
    state: {
      local: "Только на этом устройстве",
      syncing: "Синхронизируем…",
      offline: "Нет подключения",
      error: "Ошибка синхронизации",
      upToDate: "Всё синхронизировано",
      never: "Синхронизации ещё не было",
      syncedAgo: (when) => `Синхронизировано ${when}`,
      pending: (count) =>
        count === 0
          ? "Нечего отправлять"
          : plural(count, {
              one: "# изменение ждёт отправки",
              few: "# изменения ждут отправки",
              many: "# изменений ждут отправки",
            }),
    },
    errors: {
      network: "Сервер недоступен. Изменения остаются на этом устройстве.",
      unauthorized: "Доступ запрещён: ключ не подходит к этому аккаунту на сервере.",
      registrationClosed: "Этот сервер не принимает новые аккаунты.",
      quota: "Место для этого аккаунта на сервере закончилось.",
      tooManyRequests: "Слишком много запросов к серверу. Синхронизация продолжится через несколько минут.",
      accountDeleted:
        "Этот аккаунт удалён с сервера. Ваши задачи остаются на этом устройстве, но больше не синхронизируются.",
      serverStatus: (status) => `Сервер ответил ошибкой ${status}.`,
      invalidResponse: "Неожиданный ответ сервера.",
      unreadable: (seq) =>
        `Не удалось прочитать запись ${seq}: ключ не подходит или данные повреждены. Синхронизация остановлена.`,
      newerVersion: (seq) => `Запись ${seq} создана более новой версией Tickleaf. Обновите приложение.`,
      invalidEntry: (seq) => `Запись ${seq} составлена неправильно. Синхронизация остановлена.`,
      tooLarge: (count) =>
        `${plural(count, {
          one: "# элемент слишком велик для синхронизации и остаётся",
          few: "# элемента слишком велики для синхронизации и остаются",
          many: "# элементов слишком велики для синхронизации и остаются",
        })} на этом устройстве: сократите описание (не более ${number(6)} МБ). Всё остальное синхронизировано.`,
      unexpected: "Непредвиденная ошибка синхронизации",
    },
  },
  settings: {
    title: "Настройки",
    cancel: "Отмена",
    language: {
      title: "Язык",
      description: "Язык приложения на этом устройстве. Чтобы применить его, приложение перезапустится.",
      label: "Язык приложения",
    },
    sync: {
      title: "Синхронизация",
      configuredDescription: "Ваши задачи шифруются на этом устройстве, прежде чем отправиться на сервер.",
      unconfiguredDescription: "Сервер не настроен: ваши задачи хранятся только на этом устройстве.",
      status: "Состояние",
      lastSync: "Последняя синхронизация",
      pending: "Ждут отправки",
      server: "Сервер",
      sameOrigin: "Этот сервер",
      none: "Не указан",
      error: "Последняя ошибка",
      serverSave: "Сохранить",
      serverSaved: "Адрес сервера сохранён",
    },
    recoveryKey: {
      title: "Ключ восстановления",
      description: "Открыть ваши задачи на другом устройстве можно только этим ключом. Храните его в надёжном месте.",
      showKey: "Показать ключ восстановления",
      keyWarningTitle: "Показать ключ?",
      keyWarning:
        "Любой, кто увидит этот ключ, сможет читать все ваши задачи. Убедитесь, что никто не смотрит на ваш экран.",
      reveal: "Показать",
      hideKey: "Скрыть ключ",
    },
    deviceLink: {
      noServerTitle: "Нет сервера синхронизации",
      noServerDescription:
        "Сначала подключите это устройство к серверу: без него у обоих устройств будет общий ключ, но не задачи.",
      secretTitle: "В этом QR-коде ваш ключ шифрования",
      secretDescription:
        "Любой, кто его сфотографирует, сможет читать все ваши задачи. Покажите его только своему устройству, затем скройте.",
      steps: "При первом запуске приложения на iPhone или Android выберите «Сканировать QR-код».",
      show: "Показать QR-код",
      hide: "Скрыть QR-код",
      buildFailed: "Не удалось создать QR-код",
    },
    updates: {
      title: "Обновления",
      description: {
        web: "Tickleaf обновляется сам. Проверить обновления можно и сейчас.",
        desktop: "Tickleaf проверяет, нет ли новых версий, и устанавливает их одним нажатием.",
        android: "Новые версии скачиваются в виде APK и устанавливаются поверх приложения.",
        ios: "Новые версии устанавливает App Store.",
      },
      installedVersion: "Установленная версия",
      check: "Проверить обновления",
      checking: "Проверяем…",
      upToDate: "Обновлений нет",
      unavailable: "Здесь проверить обновления нельзя",
      checkFailed: "Не удалось проверить обновления",
      releaseUnavailable: "Не удалось узнать последнюю версию",
      available: (version) => `Доступна версия ${version}`,
      install: "Установить и перезапустить",
      installing: (percent) => (percent === null ? "Устанавливаем…" : `Устанавливаем… ${number(percent)} %`),
      installFailed: "Не удалось установить обновление",
      downloadApk: "Скачать APK",
      openRelease: "Посмотреть версию на GitHub",
      openFailed: "Не удалось открыть ссылку",
    },
    accounts: {
      title: "Аккаунты",
      description: "У каждого аккаунта свой ключ и свои задачи. Одновременно открыт только один.",
      active: "Открыт",
      open: "Открыть",
      rename: "Переименовать",
      renameTitle: "Переименовать аккаунт",
      renameLabel: "Название аккаунта",
      save: "Сохранить",
      renamed: "Аккаунт переименован",
      add: "Добавить аккаунт",
      addDescription:
        "Создайте новый ключ или введите ключ имеющегося аккаунта. После этого приложение откроется с этим аккаунтом.",
      failed: "Не удалось выполнить действие с аккаунтом",
    },
    export: {
      title: "Экспорт",
      description: "Скачайте все задачи этого аккаунта в файле CSV: его откроет любая программа для таблиц.",
      action: "Экспортировать в CSV",
      done: "Экспорт завершён",
      saved: "Файл сохранён",
      failed: "Экспорт не удался",
    },
    shortcuts: {
      title: "Сочетания клавиш",
      description: "Управляйте задачами без мыши. Нажмите ?, чтобы увидеть список.",
      action: "Показать сочетания клавиш",
    },
    mcp: {
      title: "Сервер MCP",
      description:
        "Позволяет ИИ-помощнику, например Claude Code, читать и изменять задачи открытого аккаунта на этом компьютере.",
      enable: "Включить сервер MCP",
      status: "Состояние",
      states: {
        stopped: "Остановлен",
        starting: "Запускается…",
        running: "Работает",
        error: "Ошибка",
      },
      startFailed: "Сервер не запустился",
      url: "Адрес",
      port: "Порт",
      portApply: "Применить",
      invalidPort: (min, max) => `Неверный порт: выберите число от ${min} до ${max}`,
      token: "Токен",
      copyToken: "Скопировать токен",
      regenerateToken: "Создать новый токен",
      tokenRegenerated: "Создан новый токен: обновите его в своих клиентах MCP",
      command: "Команда для Claude Code",
      copyCommand: "Скопировать команду",
      copied: "Скопировано",
      copyFailed: "Не удалось скопировать",
      failed: "Не удалось выполнить действие с сервером MCP",
      warningTitle: "Полный доступ к вашим задачам",
      warning:
        "Любое приложение, у которого есть токен, читает и изменяет ваши задачи. Сервер отвечает, только пока приложение открыто.",
    },
    device: {
      title: "Этот аккаунт",
      description: "Локальная база данных и ключ этого аккаунта хранятся на этом устройстве.",
      forget: "Убрать с этого устройства",
      forgetTitle: "Убрать этот аккаунт с этого устройства?",
      forgetWarning: (pending) =>
        pending > 0
          ? `${plural(pending, {
              one: "# изменение ещё не синхронизировано и будет потеряно",
              few: "# изменения ещё не синхронизированы и будут потеряны",
              many: "# изменений ещё не синхронизировано, и они будут потеряны",
            })}. Локальная база данных и ключ этого аккаунта будут стёрты с этого устройства. Без ключа восстановления его задачи будут потеряны.`
          : "Локальная база данных и ключ этого аккаунта будут стёрты с этого устройства. Без ключа восстановления его задачи будут потеряны.",
      forgetConfirm: "Убрать",
      deleteServer: "Удалить с сервера",
      deleteServerTitle: "Удалить этот аккаунт с сервера?",
      deleteServerDescription:
        "Все задачи этого аккаунта будут стёрты с сервера и с этого устройства. Другие ваши устройства больше не смогут их синхронизировать. Отменить это нельзя.",
      deleteServerConfirm: "Удалить везде",
    },
  },
  import: {
    untitledList: "Список без названия",
    errors: {
      network: "Не удаётся связаться с Microsoft. Запустите импорт ещё раз: он скопирует то, чего не хватает.",
      unauthorized: "Microsoft отказала в доступе. Войдите снова и запустите импорт ещё раз.",
      forbidden: "Этот аккаунт Microsoft не даёт доступа к своим задачам.",
      server: "Microsoft To Do ответил ошибкой. Попробуйте ещё раз через несколько минут.",
      cancelled: "Импорт остановлен. Всё, что уже скопировано, остаётся в Tickleaf.",
    },
    signInErrors: {
      notConfigured: "В этой версии Tickleaf вход в Microsoft не настроен.",
      popupBlocked: "Браузер заблокировал окно Microsoft. Разрешите всплывающие окна и попробуйте ещё раз.",
      declined: "Вход на стороне Microsoft отклонён или отменён.",
      expired: "Вход занял слишком много времени. Начните заново.",
      network: "Не удаётся связаться с Microsoft. Проверьте подключение к интернету.",
      cancelled: "Вход отменён.",
      failed: "Не удалось войти в Microsoft.",
    },
    reasons: {
      noteFormatting: "Оформление заметки пропадёт, останется простой текст.",
      noteImages: "Картинки внутри заметки не копируются.",
      dueDateGuessed:
        "Время, полученное от Microsoft, не совпадает с полуночью ни в одном часовом поясе: взята самая вероятная дата.",
      dueDateUnreadable: "Срок не удалось прочитать.",
      unknownTimeZone: "Неизвестный часовой пояс, время прочитано как всемирное.",
      reminderOff: "Напоминание выключено в To Do: оно не сработает.",
      reminderUnreadable: "Напоминание не удалось прочитать.",
      repeatOtherMonth: "В ежегодном повторе был другой месяц, чем в сроке: теперь повтор следует сроку.",
      repeatUnreadable: "Повтор не удалось прочитать.",
      lowImportance: "Низкая важность: у задачи будет обычный приоритет.",
      otherStatus: "Для этого состояния нет соответствия: задача остаётся активной.",
      startDate: "Для даты начала нет соответствия.",
      completionDateMissing: "Нет даты завершения: вместо неё взята дата последнего изменения.",
      completionDateUnused: "Дата завершения у задачи, которая ещё активна.",
      stepCompletionDateMissing: "Нет даты завершения шага: вместо неё взята дата последнего изменения.",
      linkWithoutAddress: "Ссылка без адреса: сохранено только её название.",
      linkUnsafe: "Опасный адрес ссылки, удалён.",
      linkExternalId: "Техническая отметка исходного приложения.",
      technicalDate: "Техническая дата Microsoft, здесь не нужна.",
      unknownField: "Сведения, которых Tickleaf не знает.",
      fileUnreadable: "Microsoft не передала этот файл.",
      fileNotSaved: "Этот файл не удалось сохранить на устройстве.",
      detailsUnreadable: "Microsoft не передала шаги, ссылки или файлы этой задачи.",
      listUnreadable: "Microsoft передала не все задачи этого списка.",
    },
    kept: {
      changedInTickleaf: "Изменено в Tickleaf: остаётся ваша версия.",
      deletedInTickleaf: "Удалено в Tickleaf: заново не создаётся.",
      listRemovedInTickleaf: "Список этой задачи удалён в Tickleaf: она не создаётся заново.",
      accountLooksEmpty: "Аккаунт Microsoft выглядит пустым: в Tickleaf ничего не удаляется.",
    },
    notShared: {
      myDay: "Что находится в «Моём дне»",
      manualOrder: "Порядок, заданный вручную",
      listGroups: "Группы списков",
      listAppearance: "Цвет и картинка списков",
      listMembers: "Участники общих списков",
      assignments: "Кому назначена задача",
      categoryColors: "Цвет категорий",
    },
  },
  errors: {
    invalidKey: "Неверный ключ: проверьте, что он введён полностью и без опечаток",
    unreadableData: "Данные не читаются: ключ не подходит или данные повреждены",
    invalidDeviceLink: "Неверный QR-код: он не из Tickleaf",
    unknownDatabaseFormat: "Локальная база данных не читается: неизвестный формат",
    storageWriteFailed: "Не удалось записать данные в IndexedDB",
    storageAborted: "Операция IndexedDB прервана",
    invalidLatitude: (value) => `Неверная широта: ${value}`,
    invalidLongitude: (value) => `Неверная долгота: ${value}`,
    invalidRadius: (value) => `Неверный радиус: ${value}`,
    invalidDueTime: (value) => `Неверное время срока: ${value}`,
    dueTimeWithoutDate: "Чтобы указать время, нужна дата срока",
    taskNotFound: (id) => `Задача ${id} не найдена`,
    projectNotFound: (id) => `Проект ${id} не найден`,
  },
  sharing: {
    errors: {
      sharedListMove:
        "Общий список остаётся в своей группе. Чтобы переместить его к своим проектам, сначала закройте общий доступ.",
      alreadyShared: "Этот список уже открыт для другой группы.",
      spaceNotFound: "Группа не найдена",
      memberNotFound: "Этого человека нет в группе",
      ownRemoval: "Чтобы выйти из группы, нажмите «Покинуть группу»",
      noServer: "Для общего доступа нужен сервер. Введите его адрес.",
      invalidInvite: "Неверная ссылка-приглашение: проверьте, что она скопирована полностью",
      newerInvite: "Для этого приглашения нужна более новая версия Tickleaf. Обновите приложение.",
      expiredInvite: "Срок приглашения истёк. Попросите новую ссылку.",
      revokedInvite: "Это приглашение больше не действует. Попросите новую ссылку.",
      oldServer:
        "Этот сервер Tickleaf слишком старый и не умеет создавать приглашения. Попросите того, кто за ним следит, обновить его.",
      busy: "Группа сейчас меняется на другом устройстве. Попробуйте ещё раз чуть позже.",
    },
  },
  importScreen: {
    title: "Импорт из Microsoft To Do",
    intro: "Ваши списки, задачи и напоминания появятся в Tickleaf. В Microsoft To Do ничего не изменится.",
    steps: ["Вы входите в Microsoft", "Ваши списки копируются сюда", "Вы снова делитесь списками с семьёй"],
    privacy: "Tickleaf просит только прочитать ваши задачи. Ваш пароль он не видит.",
    start: "Войти в Microsoft",
    again: "Импортировать ещё раз",
    againHint: "Это можно повторять когда угодно: ничего не задвоится.",
    later: "Позже",
    signingIn: "Продолжите в окне Microsoft",
    signingInHint: "Выберите свой аккаунт и разрешите Tickleaf читать ваши задачи.",
    code: "Ваш код",
    codeHint: "Откройте страницу Microsoft, введите этот код и войдите.",
    openPage: "Открыть страницу Microsoft",
    codeCopied: "Код скопирован",
    running: "Идёт импорт",
    phases: {
      lists: "Читаем ваши списки…",
      tasks: "Читаем ваши задачи…",
      details: "Читаем шаги и файлы…",
      saving: "Сохраняем на этом устройстве…",
      files: "Копируем файлы…",
      waiting: (seconds) => `Microsoft просит подождать ${number(seconds)} с. Потом импорт продолжится.`,
    },
    keepOpen: "Пока можно посмотреть свои списки. Не закрывайте приложение.",
    stop: "Остановить",
    interrupted: "Импорт прерван",
    offline: "Нет подключения. Когда оно появится, импорт продолжится сам.",
    resume: "Продолжить",
    signInAgain: "Войти снова",
    doneTitle: "Ваши списки здесь",
    doneAgainTitle: "Всё актуально",
    moved: (taskCount, listCount) =>
      `${tasks(taskCount)} в ${plural(listCount, { one: "# списке", few: "# списках", many: "# списках" })}`,
    changes: (created, updated, deleted) =>
      created + updated + deleted === 0
        ? "С прошлого раза ничего не изменилось."
        : `Новых: ${number(created)}, изменено: ${number(updated)}, удалено: ${number(deleted)}`,
    stepsAndFiles: (stepCount, fileCount) =>
      `А также ${plural(stepCount, { one: "# шаг", few: "# шага", many: "# шагов" })} и ${files(fileCount)}`,
    incomplete: "Чего-то не хватает. Импортируйте ещё раз, чтобы дополнить: ничего не задвоится.",
    emptyTitle: "В этом аккаунте нет задач",
    empty: "Возможно, у вас есть другой аккаунт Microsoft. Рабочие и учебные аккаунты не подходят.",
    otherAccount: "Попробовать другой аккаунт",
    converted: "Немного изменилось",
    lost: "Не скопировано",
    kept: "Оставлено как в Tickleaf",
    notShared: "Эти сведения Microsoft никогда не передаёт",
    technical: "Технические подробности",
    nothingLost: "Ничего не потеряно и не изменено.",
    details: "Подробнее",
    concerned: (count) => plural(count, { one: "# элемент", few: "# элемента", many: "# элементов" }),
    more: (count) => plural(count, { one: "и ещё #", few: "и ещё #", many: "и ещё #" }),
    openLists: "Посмотреть мои задачи",
    unavailableTitle: "Импорт здесь недоступен",
    unavailable: "Вход в Microsoft не включён в этом Tickleaf. Обратитесь к тому, кто его установил.",
    back: "Назад",
    settingsTitle: "Microsoft To Do",
    settingsDescription: "Скопируйте свои списки и задачи из Microsoft To Do, сколько угодно раз.",
    settingsAction: "Импортировать мои списки",
    onboarding: "Я перехожу с Microsoft To Do",
    shareTitle: "Снова поделитесь ими с семьёй",
    shareDescription:
      "В To Do эти списки были общими. Хватит одной ссылки: каждый откроет её и получит все эти списки.",
  },
  share: {
    share: "Поделиться",
    shared: "Общий",
    sharedWith: (group, members) =>
      `${group}, ${plural(members, { one: "# человек", few: "# человека", many: "# человек" })}`,
    dialogTitle: (list) => `Поделиться списком «${list}»`,
    groupDescription: (list) => `Список «${list}» открыт для этой группы.`,
    consequence:
      "Эти люди смогут всё видеть, добавлять, отмечать и изменять. Ваши напоминания и другие списки останутся только вашими.",
    withSubprojects: (count) => `Вместе со списком: ${subprojects(count)}.`,
    chooseLists: "Какими списками поделиться",
    chooseGroup: "С кем?",
    newGroup: "Новая группа",
    groupName: "Название группы",
    groupNameDefault: "Семья",
    yourName: "Ваше имя",
    yourNameHint: "Это имя увидят остальные.",
    submit: "Поделиться и создать ссылку",
    submitExisting: "Поделиться",
    serverHint: "Адрес вашего сервера Tickleaf. Общие списки проходят через него в зашифрованном виде.",
    linkTitle: "Отправьте эту ссылку",
    linkDescription: "Любой, у кого она есть, может войти в группу. Отправляйте её только тем, кому доверяете.",
    message: (from, group) => `${from} приглашает вас в группу «${group}» в Tickleaf:`,
    send: "Отправить",
    copy: "Скопировать ссылку",
    copied: "Ссылка скопирована",
    copyFailed: "Не удалось скопировать: выделите ссылку вручную",
    qr: "Показать QR-код",
    hideQr: "Скрыть QR-код",
    qrHint: "На него нужно навести камеру телефона.",
    email: "Эл. почта",
    whatsapp: "WhatsApp",
    expires: (when) => `Действует до: ${when}`,
    links: "Ссылки-приглашения",
    newLink: "Создать ссылку",
    validFor: "Срок действия ссылки",
    days,
    revoke: "Отключить",
    revokeTitle: "Отключить эту ссылку?",
    revokeEffect:
      "Больше никто не сможет войти в группу по этой ссылке. Те, кто уже в группе, останутся. Если кто-то воспользовался ею, но не виден в группе, остальные ссылки тоже перестанут работать.",
    revoked: "Ссылка отключена",
    linkFailed: "Не удалось подготовить ссылку",
    retry: "Повторить",
    members: "Люди",
    you: "вы",
    rename: "Изменить моё имя",
    alone: "Пока никто не присоединился.",
    removeMember: (name) => `Удалить из группы: ${name}`,
    removeTitle: (name) => `Удалить из группы: ${name}?`,
    removeDescription: (name) =>
      `${name} больше не увидит новых изменений. То, что уже получило устройство этого человека, может там остаться. Отправленные ранее ссылки перестанут работать, а другие участники ничего не потеряют.`,
    remove: "Удалить",
    removed: (name) => `${name} больше не в группе`,
    otherLists: "Другие списки этой группы",
    groupLists: "Списки этой группы",
    stop: "Закрыть общий доступ к списку",
    stopTitle: (list) => `Закрыть общий доступ к списку «${list}»?`,
    stopDescription: "Он снова станет только вашим, со всем содержимым. У остальных он исчезнет.",
    stopped: "Общий доступ к списку закрыт",
    leave: "Покинуть группу",
    leaveTitle: (group) => `Покинуть группу «${group}»?`,
    leaveDescription: "Все списки этой группы исчезнут с ваших устройств. У остальных они останутся.",
    leaveAlone:
      "В этой группе только вы: её списки будут потеряны. Чтобы сохранить их, сначала закройте к ним общий доступ.",
    leaveUnsent: "Не удалось отправить ваши последние изменения. Если покинуть группу сейчас, они пропадут.",
    leaveAnyway: "Всё равно покинуть",
    left: "Вы больше не в группе",
    cancel: "Отмена",
    failed: "Не получилось",
    offline: "Нет подключения: ваши изменения отправятся, когда оно появится.",
    syncing: "Обновляем…",
    upToDate: "Всё актуально",
    gone: "Этот список больше не получает изменения от других. Попросите новую ссылку.",
    inboxTitle: "Создайте список, которым можно поделиться",
    inboxDescription:
      "«Входящие» всегда остаются только вашими. Перенесите задачи оттуда в список и поделитесь этим списком.",
    inboxName: "Название списка",
    inboxNameDefault: "Общие дела",
    inboxTasks: (count) =>
      `Перенести в него ${plural(count, { one: "# задачу", few: "# задачи", many: "# задач" })} из «Входящих»`,
    inboxSubmit: "Создать список",
    settingsTitle: "Общие списки",
    settingsDescription: "Группы, с которыми вы делитесь списками.",
    settingsEmpty: "Чтобы поделиться списком, откройте его и нажмите «Поделиться».",
    haveLink: "Мне прислали ссылку",
    manage: "Управлять",
    lists: (count) => plural(count, { one: "# список", few: "# списка", many: "# списков" }),
    addedBy: (name, when) => `Добавлено: ${name}, ${when}`,
    completedBy: (name, when) => `Завершено: ${name}, ${when}`,
    joined: (name, group) => `${name} теперь в группе «${group}»`,
    taskGone: "Эту задачу удалил кто-то другой",
  },
  leftGroup: {
    title: (group) => `Вы больше не состоите в группе «${group}»`,
    description: "Её списки ещё есть на этом устройстве. Оставьте себе копию или сотрите их.",
    unsentDescription:
      "Вы стёрли её списки на другом устройстве, но изменения, сделанные здесь, так и не были отправлены. Оставьте себе копию или сотрите их и здесь.",
    keep: "Оставить копию",
    kept: "Теперь эти списки только ваши",
    erase: "Стереть",
    eraseTitle: "Стереть эти списки?",
    eraseDescription: "Вернуть их будет нельзя. У остальных участников группы они сохранятся.",
  },
  join: {
    title: "Приглашение",
    invites: (from) => `${from} приглашает вас`,
    into: (group) => `пользоваться списками группы «${group}» вместе`,
    reading: "Открываем приглашение…",
    joining: "Входим в группу…",
    name: "Ваше имя",
    nameHint: "Это имя увидят остальные.",
    submit: "Присоединиться",
    promise: "Без почты и без пароля. Ваши собственные списки остаются только вашими.",
    account: (label) => `Эти списки добавятся в аккаунт «${label}».`,
    already: (group) => `Вы уже в группе «${group}»`,
    open: "Открыть списки",
    haveAccount: "Я уже пользуюсь Tickleaf на другом устройстве",
    openApp: "Открыть в приложении",
    notNow: "Не сейчас",
    retry: "Повторить",
    unusable: "Это приглашение не работает",
    welcome: (group) => `Вы в группе «${group}»`,
    listsReady: "Нажмите на список, чтобы открыть его.",
    listsLater: "Списки появятся, как только восстановится подключение.",
    continue: "Продолжить",
    pasteTitle: "Присоединиться по ссылке",
    pasteDescription: "Вставьте ссылку-приглашение, которую вам прислали.",
    pasteLabel: "Ссылка-приглашение",
    pasteSubmit: "Открыть приглашение",
    otherServer: "Это приглашение с другого сервера Tickleaf: оно открывается по его собственному адресу.",
    openThere: "Открыть ссылку",
    localTitle: "Связаться с этим устройством?",
    localQuestion: (address) =>
      `Это приглашение ведёт к устройству в вашей сети: ${address}. Продолжайте, только если знаете, что это сервер Tickleaf.`,
    localRefused: (address) =>
      `Оно ведёт к устройству в вашей сети: ${address}. Этот сайт к нему не обращается. Спросите, по какому адресу открывать Tickleaf.`,
  },
  merge: {
    title: (list) => `Список «${list}» есть у вас дважды`,
    description:
      "У вас есть своя копия этого списка. Объедините её с общим списком: ничего не потеряется и не задвоится. Остальные увидят ваши заметки и изменения, а ваши напоминания останутся только вашими.",
    maybeTitle: (mine, shared) => (mine === shared ? `Два списка «${mine}»` : `«${mine}» и «${shared}»`),
    maybeDescription:
      "Это один и тот же список? Если да, объедините их, чтобы остался только один. Остальные увидят ваши заметки и изменения.",
    submit: "Объединить",
    keep: "Оставить оба",
    allTitle: (count: number) =>
      plural(count, {
        one: "# список есть у вас дважды",
        few: "# списка есть у вас дважды",
        many: "# списков есть у вас дважды",
      }),
    allDescription:
      "Объедините их сразу с общими списками: ничего не потеряется и не задвоится. Остальные увидят ваши заметки и изменения, а ваши напоминания останутся только вашими.",
    all: "Объединить все",
    done: "Списки объединены",
    doneAdded: (count) =>
      `${plural(count, { one: "# задача добавлена", few: "# задачи добавлены", many: "# задач добавлено" })} в общий список`,
    undo: "Отменить",
    undone: "Ваш список снова на месте",
    undoneAll: "Ваши списки снова на месте",
    questionTitle: "Это одна и та же задача?",
    questionDescription: "Эти задачи похожи. Отметьте те, которые на самом деле одно и то же.",
    mine: "У вас",
    shared: "В общем списке",
    confirm: "Объединить списки",
    failed: "Не удалось объединить списки",
  },
  keyReminder: {
    title: "Сохраните доступ к своим задачам",
    description:
      "Запишите свой ключ: без него задачи нельзя будет вернуть, если вы потеряете это устройство или очистите данные этого браузера.",
    show: "Показать мой ключ",
    later: "Позже",
    dialogDescription: "Запишите его на бумаге или храните в менеджере паролей. Никому его не отправляйте.",
    noted: "Ключ записан",
  },
  accounts: {
    defaultLabel: (n) => `Аккаунт ${number(n)}`,
    switcher: "Сменить аккаунт",
  },
  export: {
    columns: [
      "Название",
      "Описание",
      "Проект",
      "Родительская задача",
      "Срок",
      "Время",
      "Повтор",
      "Место",
      "Приоритет",
      "Фокус",
      "Состояние",
      "Дата завершения",
      "Дата создания",
      "Метки",
      "Ссылки",
      "Исполнитель",
    ],
    open: "Активная",
    done: "Завершена",
  },
  seed: {
    projects: ["Работа", "Дом", "Личное"],
    tasks: [
      {
        title: "Проверить отчёт по проекту",
        description: "Главы 3 и 4, затем отправить замечания.",
        dueOffset: -1,
        priority: 1,
        projectIndex: 0,
      },
      { title: "Оплатить счёт за электричество", dueOffset: 0, priority: 2, projectIndex: 1 },
      { title: "Купить лампочки", dueOffset: 0, priority: 4, projectIndex: 1 },
      { title: "Позвонить стоматологу", dueOffset: 1, priority: 3, projectIndex: 2 },
      { title: "Разобрать летние фотографии", dueOffset: null, priority: 4, projectIndex: null },
    ],
  },
}
