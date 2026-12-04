import { Search } from "lucide-react"
import type { KeyboardEvent } from "react"
import { useWorkspace } from "@/components/workspace-context"
import { labels } from "@/lib/labels"
import { SEARCH_INPUT_ID } from "@/lib/shortcuts"

export function SearchField() {
  const { search, setSearch } = useWorkspace()

  const leaveOnEscape = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Escape") return
    event.preventDefault()
    setSearch("")
    event.currentTarget.blur()
  }

  return (
    <label
      htmlFor={SEARCH_INPUT_ID}
      className="ml-auto hidden w-[300px] max-w-full items-center gap-2 rounded-full bg-app px-3.5 py-[7px] text-muted-foreground focus-within:ring-2 focus-within:ring-ring md:flex"
    >
      <Search className="size-3.5 shrink-0" aria-hidden="true" />
      <span className="sr-only">{labels.search.label}</span>
      <input
        id={SEARCH_INPUT_ID}
        type="search"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        onKeyDown={leaveOnEscape}
        placeholder={labels.search.placeholder}
        autoComplete="off"
        className="min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none placeholder:text-muted-foreground"
      />
    </label>
  )
}
