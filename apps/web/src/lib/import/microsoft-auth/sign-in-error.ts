import { labels } from "@/lib/labels"

export type SignInErrorKind = keyof typeof labels.import.signInErrors

export class SignInError extends Error {
  constructor(
    readonly kind: SignInErrorKind,
    options?: ErrorOptions,
  ) {
    super(labels.import.signInErrors[kind], options)
  }
}
