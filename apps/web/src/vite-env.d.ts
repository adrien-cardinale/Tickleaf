declare const __APP_VERSION__: string
declare const __INCOMPLETE_LANGUAGES__: readonly string[]

interface ImportMetaEnv {
  /** Application registered at Microsoft for the import from To Do. Public by nature: it is not a secret. */
  readonly VITE_MICROSOFT_CLIENT_ID?: string
}
