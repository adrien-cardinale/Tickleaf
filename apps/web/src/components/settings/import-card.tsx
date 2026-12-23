import { Link } from "@tanstack/react-router"
import { Import } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { labels } from "@/lib/labels"

const text = labels.importScreen

export function ImportCard() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{text.settingsTitle}</CardTitle>
        <CardDescription>{text.settingsDescription}</CardDescription>
      </CardHeader>
      <CardContent>
        <Button variant="outline" asChild>
          <Link to="/import">
            <Import />
            {text.settingsAction}
          </Link>
        </Button>
      </CardContent>
    </Card>
  )
}
