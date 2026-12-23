import { Hono, type MiddlewareHandler } from "hono"
import { bodyLimit } from "hono/body-limit"
import { cors } from "hono/cors"
import { HTTPException } from "hono/http-exception"
import { createLogWaiters, type LogWaiters } from "./log-waiters"
import { rateLimit } from "./rate-limit"
import { createAccountRoutes } from "./routes/account"
import { createFileRoutes } from "./routes/files"
import { healthRoutes } from "./routes/health"
import { createInvitationRoutes } from "./routes/invitation"
import { createLogRoutes } from "./routes/log"
import type { Store } from "./store"

export type AppDeps = {
  store: Store
  waiters?: LogWaiters
  rateLimitPerMinute?: number
  trustProxy?: boolean
  allowedOrigins?: string[]
}

const MAX_BODY_BYTES = 9 * 1024 * 1024
const BODY_TOO_LARGE = "Requête trop volumineuse (9 Mo maximum)"
const CORS_METHODS = ["GET", "POST", "PUT", "DELETE"]
const CORS_HEADERS = ["Authorization", "Content-Type"]

// À placer après la limite de débit : bodyLimit remplace la requête brute, qui sert à Bun pour donner l'adresse du client.
const limitBody = bodyLimit({
  maxSize: MAX_BODY_BYTES,
  onError: (c) => c.json({ error: BODY_TOO_LARGE }, 413),
})

function corsFor(allowedOrigins: string[]): MiddlewareHandler {
  if (allowedOrigins.length === 0) return (_c, next) => next()
  return cors({ origin: allowedOrigins, allowMethods: CORS_METHODS, allowHeaders: CORS_HEADERS })
}

export function createApi({
  store,
  waiters = createLogWaiters(),
  rateLimitPerMinute = 0,
  trustProxy = false,
  allowedOrigins = [],
}: AppDeps) {
  return new Hono()
    .basePath("/api")
    .onError((error, c) => {
      if (error instanceof HTTPException) return error.getResponse()
      console.error(error)
      return c.json({ error: "Erreur interne du serveur" }, 500)
    })
    .notFound((c) => c.json({ error: "Ressource introuvable" }, 404))
    .use(corsFor(allowedOrigins))
    .use(rateLimit({ limit: rateLimitPerMinute, trustProxy }))
    .use(limitBody)
    .route("/health", healthRoutes)
    .route("/log", createLogRoutes({ store, waiters }))
    .route("/files", createFileRoutes(store))
    .route("/invitation", createInvitationRoutes({ store, waiters }))
    .route("/account", createAccountRoutes({ store, waiters }))
}
