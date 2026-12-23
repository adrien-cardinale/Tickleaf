import type { WriteRefusal } from "../store"

export const UNAUTHORIZED = "Identifiants invalides"
export const SIGNUP_CLOSED = "Les inscriptions sont fermées sur ce serveur"
export const QUOTA_EXCEEDED = "Quota de stockage atteint sur ce serveur"
export const SERVER_FULL = "Espace de stockage du serveur épuisé"
export const ACCOUNT_DELETED = "Ce compte a été supprimé du serveur"
export const INVALID_BODY = "Corps de requête invalide"
export const INVALID_QUERY = "Paramètres de requête invalides"
const INVITATION_EXPIRED = "Cette invitation a expiré"
const WRITTEN_ONCE = "Une invitation ne change plus une fois créée, et seul son auteur peut la retirer"

export const REFUSALS = {
  unauthorized: { status: 401, error: UNAUTHORIZED },
  deleted: { status: 410, error: ACCOUNT_DELETED, reason: "deleted" },
  expired: { status: 410, error: INVITATION_EXPIRED, reason: "expired" },
  "written-once": { status: 409, error: WRITTEN_ONCE },
  "signup-closed": { status: 403, error: SIGNUP_CLOSED },
  "quota-exceeded": { status: 413, error: QUOTA_EXCEEDED },
  "server-full": { status: 413, error: SERVER_FULL },
} as const satisfies Record<WriteRefusal["kind"], { status: number; error: string; reason?: string }>
