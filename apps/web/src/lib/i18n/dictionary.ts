import type { fr } from "./fr"

type Widen<T> = T extends string
  ? string
  : T extends (...args: infer Args) => infer Result
    ? (...args: Args) => Widen<Result>
    : T extends object
      ? { readonly [Key in keyof T]: Widen<T[Key]> }
      : T

export type Dictionary = Widen<typeof fr>

type Partially<T> = T extends string | ((...args: never[]) => unknown)
  ? T
  : T extends readonly unknown[]
    ? readonly T[number][]
    : T extends object
      ? { readonly [Key in keyof T]?: Partially<T[Key]> }
      : T

/** What a language file exports: the texts that are missing are shown in English. */
export type Translation = Partially<Dictionary>
