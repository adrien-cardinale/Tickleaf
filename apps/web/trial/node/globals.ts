class Bytes extends Uint8Array {
  override toString(): string {
    return Array.from(this, (byte) => byte.toString(16).padStart(2, "0")).join("")
  }
}

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  return left.every((byte, index) => byte === right[index])
}

/** Buffer.from and crypto.timingSafeEqual, which Bun gives to the relay. */
export function addBunGlobals(): void {
  const from = (value: string | ArrayBuffer) => {
    const bytes = typeof value === "string" ? new TextEncoder().encode(value) : new Uint8Array(value)
    return Bytes.from(bytes)
  }
  Object.assign(globalThis, { Buffer: { from } })
  Object.assign(crypto, { timingSafeEqual: sameBytes })
}
