import type { PhoneName, SeenTask, Snapshot } from "../shared/world"

/** A change made on one phone and seen on the other. */
export type Arrival = { from: PhoneName; to: PhoneName; title: string; delayMs: number }

type Change = { from: PhoneName; look: string }

const OTHER = { lea: "marc", marc: "lea" } as const

/**
 * Times the changes from the moment the app has written them on one phone to the moment the other one holds them. Only
 * what is written after `since` counts: before it, the two copies were still becoming one.
 */
export function createArrivals(since: number, now: () => number = Date.now) {
  const seen: Record<PhoneName, Map<string, SeenTask>> = { lea: new Map(), marc: new Map() }
  const waiting = new Map<string, Change>()

  function arrivalOf(phone: PhoneName, task: SeenTask): Arrival | null {
    const change = waiting.get(task.id)
    const isElsewhere = seen[OTHER[phone]].get(task.id)?.look === task.look
    if (change?.from === OTHER[phone] && change.look === task.look) {
      waiting.delete(task.id)
      return {
        from: change.from,
        to: phone,
        title: task.title,
        delayMs: Math.max(0, now() - Date.parse(task.changedAt)),
      }
    }
    if (!isElsewhere) waiting.set(task.id, { from: phone, look: task.look })
    return null
  }

  return {
    /** Call it with every new state of a phone. Gives back the last change that has just reached it. */
    see(phone: PhoneName, { tasks }: Snapshot): Arrival | null {
      const shared = tasks.filter(({ spaceId }) => spaceId !== null)
      const recent = shared.filter(
        ({ id, look, changedAt }) => Date.parse(changedAt) > since && seen[phone].get(id)?.look !== look,
      )
      seen[phone] = new Map(shared.map((task) => [task.id, task]))
      return recent.map((task) => arrivalOf(phone, task)).findLast((arrival) => arrival !== null) ?? null
    },
  }
}
