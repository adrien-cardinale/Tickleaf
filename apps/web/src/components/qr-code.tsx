import { QRCodeSVG } from "qrcode.react"

const BACKGROUND = "#ffffff"
const FOREGROUND = "#000000"

/** Black on white in every theme: a scanner reads a code in the colours of the dark theme badly. */
export function QrCode({ value }: { value: string }) {
  return (
    <div className="w-full max-w-72 rounded-2xl border p-3" style={{ backgroundColor: BACKGROUND }}>
      <QRCodeSVG
        value={value}
        size={256}
        level="M"
        marginSize={2}
        bgColor={BACKGROUND}
        fgColor={FOREGROUND}
        className="block h-auto w-full"
      />
    </div>
  )
}
