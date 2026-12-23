import { Hono } from "hono"
import { HTTPException } from "hono/http-exception"
import { createApi } from "./app"
import { ConfigError, loadConfig } from "./config"
import { createLogWaiters } from "./log-waiters"
import { securityHeaders } from "./security-headers"
import { mountSpa } from "./static"
import { openStore } from "./store"

function start(): void {
  const config = loadConfig()
  const store = openStore(config.databasePath, {
    allowSignup: config.allowSignup,
    ...(config.maxUserBytes === undefined ? {} : { maxUserBytes: config.maxUserBytes }),
    ...(config.maxTotalBytes === undefined ? {} : { maxTotalBytes: config.maxTotalBytes }),
  })

  const waiters = createLogWaiters()
  const app = new Hono()
  // Les onError/notFound d'une sous-app ne sont pas repris par app.route() : le contrat JSON de /api se déclare ici.
  app.onError((error, c) => {
    if (error instanceof HTTPException) return error.getResponse()
    console.error(error)
    const message = "Erreur interne du serveur"
    return c.req.path.startsWith("/api") ? c.json({ error: message }, 500) : c.text(message, 500)
  })
  app.notFound((c) =>
    c.req.path.startsWith("/api") ? c.json({ error: "Ressource introuvable" }, 404) : c.text("404 Not Found", 404),
  )
  app.use(securityHeaders())
  app.route(
    "/",
    createApi({
      store,
      waiters,
      rateLimitPerMinute: config.rateLimitPerMinute,
      trustProxy: config.trustProxy,
      allowedOrigins: config.allowedOrigins,
    }),
  )
  mountSpa(app, config.staticDir)

  // idleTimeout must stay above MAX_WAIT_SECONDS: a held request is a silent connection.
  const server = Bun.serve({ port: config.port, fetch: app.fetch, idleTimeout: 120 })
  console.log(`tickleaf (relais chiffré) écoute sur http://localhost:${server.port}`)

  const shutdown = (): void => {
    waiters.close()
    void server.stop().then(() => {
      store.close()
      process.exit(0)
    })
  }
  process.once("SIGINT", shutdown)
  process.once("SIGTERM", shutdown)
}

try {
  start()
} catch (error: unknown) {
  if (error instanceof ConfigError) console.error(`Configuration invalide : ${error.message}`)
  else console.error(error)
  process.exit(1)
}
