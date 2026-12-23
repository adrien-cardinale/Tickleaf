type Invoke = (command: string, args: unknown) => unknown

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window")

/** Makes the code under test believe it runs in the app on this system, or in a browser when null. */
export function runOn(platform: string | null, invoke: Invoke = () => null): void {
  const value =
    platform === null
      ? {}
      : {
          __TAURI_INTERNALS__: { invoke: async (command: string, args: unknown) => invoke(command, args) },
          __TAURI_OS_PLUGIN_INTERNALS__: { platform },
        }
  Object.defineProperty(globalThis, "window", { value, configurable: true })
}

export function restoreWindow(): void {
  if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow)
  else Reflect.deleteProperty(globalThis, "window")
}
