export type SyncTask<Outcome> = (signal: AbortSignal) => Promise<Outcome>

export type SyncRunner<Outcome> = {
  joinOrStart(task: SyncTask<Outcome>): Promise<Outcome>
  replace(task: SyncTask<Outcome>): Promise<Outcome>
  settled(): Promise<void>
}

type ActiveRun<Outcome> = { outcome: Promise<Outcome>; controller: AbortController }

export function createSyncRunner<Outcome>(): SyncRunner<Outcome> {
  let active: ActiveRun<Outcome> | null = null

  function launch(task: SyncTask<Outcome>): Promise<Outcome> {
    const controller = new AbortController()
    const launched: ActiveRun<Outcome> = {
      controller,
      outcome: task(controller.signal).finally(() => {
        if (active === launched) active = null
      }),
    }
    active = launched
    return launched.outcome
  }

  async function settled(): Promise<void> {
    await active?.outcome.catch(() => undefined)
  }

  return {
    joinOrStart: (task) => active?.outcome ?? launch(task),
    replace(task) {
      active?.controller.abort()
      const previousSettled = settled()
      return launch(async (signal) => {
        await previousSettled
        return task(signal)
      })
    },
    settled,
  }
}
