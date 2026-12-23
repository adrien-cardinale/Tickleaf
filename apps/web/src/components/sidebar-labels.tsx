import { Link, useParams } from "@tanstack/react-router"
import { labelKey } from "@tickleaf/core"
import { Tag } from "lucide-react"
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar"
import { useKnownLabels } from "@/hooks/use-known-labels"
import { formatNumber } from "@/lib/format"
import { labels } from "@/lib/labels"

/** The labels of the open tasks; the group is absent as long as there is none. */
export function SidebarLabels({ onNavigate }: { onNavigate: () => void }) {
  const { isMobile } = useSidebar()
  const { label: active } = useParams({ strict: false })
  const used = useKnownLabels().filter((label) => label.open > 0)
  if (used.length === 0) return null

  return (
    <SidebarGroup>
      <SidebarGroupLabel>{labels.labels.title}</SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu>
          {used.map(({ name, open }) => {
            const isActive = active !== undefined && labelKey(active) === labelKey(name)
            return (
              <SidebarMenuItem key={name}>
                <SidebarMenuButton asChild isActive={isActive} tooltip={name} className="h-8.5 pe-9">
                  <Link
                    to="/label/$label"
                    params={{ label: name }}
                    replace={isMobile}
                    onClick={onNavigate}
                    aria-current={isActive ? "page" : undefined}
                  >
                    <Tag />
                    <bdi>{name}</bdi>
                  </Link>
                </SidebarMenuButton>
                <SidebarMenuBadge className="top-[7px]">{formatNumber(open)}</SidebarMenuBadge>
              </SidebarMenuItem>
            )
          })}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  )
}
