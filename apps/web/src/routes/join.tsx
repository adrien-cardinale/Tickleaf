import { createFileRoute } from "@tanstack/react-router"
import { useState } from "react"
import { AnswerInvitation } from "@/components/join/answer-invitation"
import { JoinedLists } from "@/components/join/joined-lists"
import { PasteLink } from "@/components/join/paste-link"
import { usePageTitle } from "@/hooks/use-page-title"
import { usePendingDeepLink } from "@/lib/deep-links"
import { labels } from "@/lib/labels"
import { membersQuery, projectsQuery, spacesQuery } from "@/lib/queries"

export const Route = createFileRoute("/join")({
  loader: ({ context: { queryClient } }) =>
    Promise.all([
      queryClient.ensureQueryData(spacesQuery),
      queryClient.ensureQueryData(membersQuery),
      queryClient.ensureQueryData(projectsQuery),
    ]),
  component: JoinPage,
})

function JoinPage() {
  usePageTitle(labels.join.title)
  const link = usePendingDeepLink("join")
  const [joined, setJoined] = useState<string | null>(null)
  if (link !== null) return <AnswerInvitation key={link.url} link={link} onJoined={setJoined} />
  return joined === null ? <PasteLink /> : <JoinedLists memberId={joined} />
}
