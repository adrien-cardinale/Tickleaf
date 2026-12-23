import "@fontsource-variable/dm-sans"
import "./style.css"
import { type Drawer, PHONES, type PhoneName, type Snapshot, type World } from "../shared/world"
import { createArrivals } from "./arrivals"
import { MILESTONES, nextStep } from "./guide"
import { showImportTable } from "./import-table"
import { showNotes } from "./notes"
import { type Relay, startRelay } from "./relay"
import { showRelay } from "./relay-view"
import { bringBackStage, clearStage, frameOf, pointAt, showMessage, showNotice, showPhone, startPhone } from "./stage"
import { countCopied, countShared, isTogether, newStory, type Story } from "./story"

const PENDING_JOIN = "tickleaf.pending-join"
const RELAY_LOOK_MS = 700
const OTHER = { lea: "marc", marc: "lea" } as const

const isDarkBySystem = matchMedia("(prefers-color-scheme: dark)")

function theme(): "dark" | "light" {
  const chosen = document.documentElement.dataset.theme
  if (chosen === "dark" || chosen === "light") return chosen
  return isDarkBySystem.matches ? "dark" : "light"
}

function newDrawer(): Drawer {
  const local = new Map([
    ["tickleaf.language", "fr"],
    ["theme", theme()],
  ])
  return { databases: new Map(), local, session: new Map(), path: "/", isPrepared: false }
}

/** True when the text has changed. */
function write(id: string, text: string): boolean {
  const target = document.getElementById(id)
  if (!target || target.textContent === text) return false
  target.textContent = text
  return true
}

function isUnderWay({ phones }: Story): boolean {
  return phones.lea.isOpen
}

function showStep(story: Story): void {
  const { done, phone, text, note = "" } = nextStep(story)
  if (write("step", text) && isUnderWay(story)) bringBackStage()
  write("step-note", note)
  write("step-count", done < MILESTONES.length ? `Étape ${done + 1} sur ${MILESTONES.length}` : "Terminé")
  document.querySelectorAll("#milestones li").forEach((item, index) => {
    item.classList.toggle("done", index < done)
    item.classList.toggle("now", index === done)
  })
  pointAt(phone)
}

/** One visit of the trial, from two new phones and an empty relay. */
async function startVisit(): Promise<() => void> {
  const relay: Relay = await startRelay()
  const story = newStory()
  const drawers: Record<PhoneName, Drawer> = { lea: newDrawer(), marc: newDrawer() }
  let arrivals: ReturnType<typeof createArrivals> | null = null

  const openInvitation = (phone: PhoneName, url: string) => {
    drawers[phone].session.set(PENDING_JOIN, url)
    drawers[phone].path = "/join"
    startPhone(phone)
    showPhone(phone)
  }

  const noteCounts = ({ lea, marc }: Record<PhoneName, Snapshot>) => {
    if (story.before === null && marc.copies.length > 0) {
      story.before = { lea: countShared(lea), marc: countCopied(marc) }
    }
  }

  const world: World = {
    startedAt: new Date(),
    drawer: (phone) => drawers[phone],
    relay: relay.answer,
    send: (from, message) => {
      const to = OTHER[from]
      story.isSent = true
      showMessage(to, from, message, () => openInvitation(to, message.url))
      showStep(story)
    },
    tell: showNotice,
    show: (phone, snapshot) => {
      const { isOpen } = story.phones[phone]
      // While the app starts again, the phone still has what it had.
      if (isOpen && !snapshot.isOpen) return
      story.phones[phone] = structuredClone(snapshot)
      noteCounts(story.phones)
      if (arrivals) story.latest = arrivals.see(phone, story.phones[phone]) ?? story.latest
      else if (isTogether(story)) {
        arrivals = createArrivals(Date.now())
        for (const one of PHONES) arrivals.see(one, story.phones[one])
      }
      showStep(story)
    },
    showImport: (phone, state) => {
      if (phone !== "lea") return
      story.importing = structuredClone(state)
      const target = document.getElementById("import-report")
      if (state.step === "done" && target) showImportTable(target, state.report)
      showStep(story)
    },
    started: (phone) => {
      story.started[phone] = true
      showStep(story)
    },
  }
  window.trial = world

  clearStage()
  showPhone("lea")
  showStep(story)
  for (const phone of PHONES) startPhone(phone)

  const lookAtRelay = () => {
    const { lea, marc } = story.phones
    const texts = [...lea.lists, ...marc.lists].map(({ name }) => name)
    texts.push(...[...lea.tasks, ...marc.tasks].map(({ title }) => title))
    showRelay(relay, [...new Set(texts)])
  }
  const timer = setInterval(lookAtRelay, RELAY_LOOK_MS)
  lookAtRelay()
  return () => clearInterval(timer)
}

function followTheme(): void {
  const update = () => {
    for (const phone of PHONES) {
      window.trial?.drawer(phone).local.set("theme", theme())
      const view = frameOf(phone)?.contentWindow
      view?.dispatchEvent(new StorageEvent("storage", { key: "theme", newValue: theme() }))
    }
  }
  isDarkBySystem.addEventListener("change", update)
  new MutationObserver(update).observe(document.documentElement, { attributeFilter: ["data-theme"] })
}

function drawMilestones(): void {
  const list = document.getElementById("milestones")
  list?.replaceChildren(
    ...MILESTONES.map((text) => {
      const item = document.createElement("li")
      item.textContent = text
      return item
    }),
  )
}

function start(): void {
  drawMilestones()
  followTheme()
  showNotes()
  let visit = startVisit()
  document.getElementById("restart")?.addEventListener("click", () => {
    visit = visit.then((stop) => {
      stop()
      const report = document.getElementById("import-report")
      const empty = document.getElementById("no-report")
      if (report && empty instanceof HTMLTemplateElement) report.replaceChildren(empty.content.cloneNode(true))
      return startVisit()
    })
  })
  for (const phone of PHONES) {
    document.getElementById(`switch-${phone}`)?.addEventListener("click", () => showPhone(phone))
  }
  visit.catch((error: unknown) => {
    console.error(error)
    write("step", "La démo n’a pas pu démarrer dans ce navigateur.")
  })
}

start()
