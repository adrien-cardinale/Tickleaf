import { isIP } from "node:net"
import type { Context } from "hono"
import { getConnInfo } from "hono/bun"

const IPV4_MAPPED = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i
const IPV6_GROUPS = 8
const IPV6_NETWORK_GROUPS = 4
const UNKNOWN_ADDRESS = "inconnue"

function groupsOf(part: string | undefined): string[] {
  return part ? part.split(":") : []
}

function expandIpv6(address: string): string[] {
  const [head, tail] = address.split("::")
  const headGroups = groupsOf(head)
  const tailGroups = groupsOf(tail)
  const missing = Math.max(0, IPV6_GROUPS - headGroups.length - tailGroups.length)
  return [...headGroups, ...Array<string>(missing).fill("0"), ...tailGroups]
}

// Un abonné IPv6 reçoit au moins un /64 : compter par adresse lui donnerait autant de fenêtres qu'il veut.
export function clientNetwork(address: string): string {
  const mapped = IPV4_MAPPED.exec(address)?.[1]
  if (mapped) return mapped
  if (isIP(address) !== 6) return address
  return `${expandIpv6(address).slice(0, IPV6_NETWORK_GROUPS).join(":")}::/64`
}

// Seule la dernière entrée vient du proxy de confiance : le client peut écrire toutes les précédentes.
function forwardedAddress(c: Context): string | undefined {
  const nearest = c.req.header("X-Forwarded-For")?.split(",").at(-1)?.trim()
  return nearest && isIP(nearest) !== 0 ? nearest : undefined
}

export function clientKeyOf(c: Context, trustProxy: boolean): string {
  const forwarded = trustProxy ? forwardedAddress(c) : undefined
  return clientNetwork(forwarded ?? getConnInfo(c).remote.address ?? UNKNOWN_ADDRESS)
}
