import { useEffect, useRef } from "react"
import { toast } from "sonner"
import { labels } from "@/lib/labels"
import { useAllMembers, useSpaces } from "@/lib/queries"

type Known = { spaces: ReadonlySet<string>; members: ReadonlySet<string> }

/** Tells whoever sent an invitation that it was accepted. */
export function useNewMembers(): void {
  const { data: spaces } = useSpaces()
  const { data: members } = useAllMembers()
  const known = useRef<Known | null>(null)

  useEffect(() => {
    if (!spaces || !members) return
    const before = known.current
    known.current = {
      spaces: new Set(spaces.map(({ memberId }) => memberId)),
      members: new Set(members.map(({ id }) => id)),
    }
    if (before === null) return
    for (const { id, memberId, name: group } of spaces) {
      // Everybody is new in a group that I just joined myself.
      if (!before.spaces.has(memberId)) continue
      const joined = members.filter((member) => member.spaceId === id && !before.members.has(member.id))
      for (const { name } of joined) toast.success(labels.share.joined(name, group))
    }
  }, [spaces, members])
}
