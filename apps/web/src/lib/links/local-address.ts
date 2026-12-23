const LOCAL_DOMAINS = ["localhost", "local", "lan", "home", "internal", "intranet", "home.arpa", "fritz.box"]

const PRIVATE_IPV4: readonly (readonly [string, number])[] = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.168.0.0", 16],
]

const IPV4 = /^\d+\.\d+\.\d+\.\d+$/

function ipv4Value(address: string): number {
  return address.split(".").reduce((value, part) => value * 256 + Number(part), 0)
}

function isPrivateIpv4(value: number): boolean {
  return PRIVATE_IPV4.some(([network, bits]) => {
    const size = 2 ** (32 - bits)
    return Math.floor(value / size) === Math.floor(ipv4Value(network) / size)
  })
}

/** The eight groups of an address already shortened by the browser. */
function ipv6Groups(address: string): number[] {
  const [start = "", end] = address.split("::")
  const groupsOf = (text = "") => (text === "" ? [] : text.split(":").map((group) => Number.parseInt(group, 16)))
  const left = groupsOf(start)
  const right = groupsOf(end)
  return [...left, ...Array<number>(8 - left.length - right.length).fill(0), ...right]
}

function isPrivateIpv6(address: string): boolean {
  const groups = ipv6Groups(address)
  const [first = 0, second = 0] = groups
  const [high = 0, low = 0] = groups.slice(6)
  const isUniqueLocal = (first & 0xfe00) === 0xfc00
  const isLinkLocal = (first & 0xffc0) === 0xfe80
  // An IPv4 address written as IPv6, "::1" and "::" included.
  const holdsIpv4 = groups.slice(0, 5).every((group) => group === 0) || (first === 0x64 && second === 0xff9b)
  return isUniqueLocal || isLinkLocal || (holdsIpv4 && isPrivateIpv4(high * 65536 + low))
}

/** This device, or a machine that only the network around it can reach. What can't be read counts as one. */
export function isLocalAddress(url: string): boolean {
  if (!URL.canParse(url)) return true
  const host = new URL(url).hostname.replace(/\.$/, "").toLowerCase()
  if (host.startsWith("[")) return isPrivateIpv6(host.slice(1, -1))
  if (IPV4.test(host)) return isPrivateIpv4(ipv4Value(host))
  return !host.includes(".") || LOCAL_DOMAINS.some((domain) => host.endsWith(`.${domain}`) || host === domain)
}
