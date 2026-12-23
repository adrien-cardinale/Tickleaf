import { secureHeaders } from "hono/secure-headers"

const MAP_TILES = "https://tile.openstreetmap.org"
const PLACE_SEARCH = "https://nominatim.openstreetmap.org"
const MICROSOFT_IMPORT = ["https://login.microsoftonline.com", "https://graph.microsoft.com"]

export function securityHeaders() {
  return secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'wasm-unsafe-eval'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", "data:", "blob:", MAP_TILES],
      fontSrc: ["'self'", "data:"],
      connectSrc: ["'self'", PLACE_SEARCH, ...MICROSOFT_IMPORT],
      workerSrc: ["'self'"],
      manifestSrc: ["'self'"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
      frameAncestors: ["'self'"],
    },
  })
}
