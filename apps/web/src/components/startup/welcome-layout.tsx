import type { ReactNode } from "react"
import { BrandMark } from "@/components/brand-mark"
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { labels } from "@/lib/labels"

type WelcomeLayoutProps = { title?: ReactNode; description?: ReactNode; children: ReactNode }

/** A single card on an empty page, for what comes before the lists: first opening and invitations. */
export function WelcomeLayout({ title = labels.app.name, description, children }: WelcomeLayoutProps) {
  return (
    <main className="flex min-h-svh items-start justify-center bg-app px-4 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:items-center sm:px-6">
      <Card className="w-full max-w-lg">
        <CardHeader>
          <CardTitle role="heading" aria-level={1} className="flex items-center gap-2 text-xl leading-tight">
            <BrandMark className="size-6 shrink-0" />
            {title}
          </CardTitle>
          {description && <CardDescription>{description}</CardDescription>}
        </CardHeader>
        {children}
      </Card>
    </main>
  )
}
