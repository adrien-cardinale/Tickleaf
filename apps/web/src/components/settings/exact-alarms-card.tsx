import { AlarmClock, CircleCheck } from "lucide-react"
import { showExactAlarmSettings } from "@/components/exact-alarm-offer"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { labels } from "@/lib/labels"
import { useExactAlarms } from "@/lib/reminders/exact-alarms"

const text = labels.reminders.exact

export function ExactAlarmsCard() {
  const status = useExactAlarms()
  if (!status?.hasSwitch) return null
  return (
    <Card>
      <CardHeader>
        <CardTitle>{text.title}</CardTitle>
        {!status.allowed && <CardDescription>{text.needed}</CardDescription>}
      </CardHeader>
      <CardContent className="space-y-3">
        {status.allowed && (
          <p className="flex items-start gap-2 text-sm text-muted-foreground">
            <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            {text.on}
          </p>
        )}
        <Button
          variant="outline"
          className="h-auto min-h-9 whitespace-normal pointer-coarse:h-auto pointer-coarse:min-h-11"
          onClick={showExactAlarmSettings}
        >
          <AlarmClock />
          {text.open}
        </Button>
      </CardContent>
    </Card>
  )
}
