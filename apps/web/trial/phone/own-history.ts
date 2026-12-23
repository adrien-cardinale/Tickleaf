type Entry = { state: unknown; url: string }

/**
 * Frames share the history of the page they are in: going back on one phone would undo the last step of the other.
 * This keeps the entries of a phone to itself, and only replaces its address.
 */
export function ownHistory(firstPath: string, onPath: (path: string) => void): void {
  const writeAddress = History.prototype.replaceState
  const entries: Entry[] = []
  let current = 0

  const show = ({ state, url }: Entry) => {
    writeAddress.call(window.history, state, "", url)
    onPath(window.location.pathname + window.location.search + window.location.hash)
  }

  const entryOf = (state: unknown, url?: string | URL | null): Entry => ({
    state,
    url: url ? new URL(url, window.location.href).href : window.location.href,
  })

  const go = (delta = 0) => {
    const entry = entries[current + delta]
    if (delta === 0 || !entry) return
    setTimeout(() => {
      current += delta
      show(entry)
      window.dispatchEvent(new PopStateEvent("popstate", { state: entry.state }))
    }, 0)
  }

  Object.assign(History.prototype, {
    pushState(state: unknown, _title: string, url?: string | URL | null) {
      entries.splice(current + 1, entries.length, entryOf(state, url))
      current += 1
      show(entries[current] as Entry)
    },
    replaceState(state: unknown, _title: string, url?: string | URL | null) {
      entries[current] = entryOf(state, url)
      show(entries[current] as Entry)
    },
    go,
    back: () => go(-1),
    forward: () => go(1),
  })
  window.history.replaceState(null, "", firstPath)
}
