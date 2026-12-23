/** Only used to limit the requests of one address, which is off here. */
export function getConnInfo(): never {
  throw new Error("No connection in a page")
}

export function isIP(): number {
  return 0
}
