/** The name of the other app must not be cut at the end of a line, as "Microsoft To" / "Do". */
export function withUnbrokenName(text: string): string {
  return text.replaceAll("To Do", "To\u00a0Do")
}
