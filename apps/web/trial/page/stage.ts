import type { Message, PhoneName } from "../shared/world"
import { PHONES } from "../shared/world"
import { NAMES } from "./guide"

const NOTICE_MS = 5000

function find<Kind extends Element>(selector: string): Kind {
  const element = document.querySelector<Kind>(selector)
  if (!element) throw new Error(`Missing in the page: ${selector}`)
  return element
}

function housing(phone: PhoneName): HTMLElement {
  return find(`#phone-${phone}`)
}

function screenOf(phone: PhoneName): HTMLElement {
  return find(`#phone-${phone} .screen`)
}

export function frameOf(phone: PhoneName): HTMLIFrameElement | null {
  return housing(phone).querySelector("iframe")
}

/** Turns the phone on, or off and on again: the app starts from what the phone has kept. */
export function startPhone(phone: PhoneName): void {
  frameOf(phone)?.remove()
  const frame = document.createElement("iframe")
  frame.title = `Tickleaf sur le téléphone de ${NAMES[phone]}`
  frame.src = `phone.html?phone=${phone}`
  screenOf(phone).prepend(frame)
}

/** On a small screen, one phone at a time. */
export function showPhone(phone: PhoneName): void {
  find("#stage").setAttribute("data-shown", phone)
  for (const one of PHONES) find(`#switch-${one}`).setAttribute("aria-pressed", String(one === phone))
}

const STACKED = "(max-width: 1130px)"

/** Where the phones are below the guide, brings both back under the eyes. */
export function bringBackStage(): void {
  if (!matchMedia(STACKED).matches) return
  const isCalm = matchMedia("(prefers-reduced-motion: reduce)").matches
  find("#stage").scrollIntoView({ behavior: isCalm ? "auto" : "smooth" })
}

/** Marks the phone where the next step happens. */
export function pointAt(phone: PhoneName | null): void {
  for (const one of PHONES) {
    housing(one).toggleAttribute("data-next", one === phone)
    find(`#switch-${one}`).toggleAttribute("data-next", one === phone)
  }
}

function bannerOf(phone: PhoneName): HTMLElement {
  return find(`#phone-${phone} .banner`)
}

export function hideMessage(phone: PhoneName): void {
  bannerOf(phone).hidden = true
}

export function showMessage(phone: PhoneName, from: PhoneName, { text, url }: Message, onOpen: () => void): void {
  const banner = bannerOf(phone)
  const [title, content, open] = [
    document.createElement("strong"),
    document.createElement("p"),
    banner.ownerDocument.createElement("button"),
  ]
  title.textContent = `Message de ${NAMES[from]}`
  content.textContent = `${text} ${url}`.trim()
  open.type = "button"
  open.textContent = "Ouvrir le lien"
  open.addEventListener("click", () => {
    banner.hidden = true
    onOpen()
  })
  banner.replaceChildren(title, content, open)
  banner.hidden = false
}

const notices = new Map<PhoneName, ReturnType<typeof setTimeout>>()

export function showNotice(phone: PhoneName, text: string): void {
  const notice = find<HTMLElement>(`#phone-${phone} .notice`)
  clearTimeout(notices.get(phone))
  notice.textContent = text
  notice.hidden = false
  const hide = () => {
    notice.hidden = true
  }
  notices.set(phone, setTimeout(hide, NOTICE_MS))
}

export function clearStage(): void {
  for (const phone of PHONES) {
    hideMessage(phone)
    find<HTMLElement>(`#phone-${phone} .notice`).hidden = true
  }
}
