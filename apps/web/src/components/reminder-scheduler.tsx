import { useEffect } from "react"
import { useTasks } from "@/lib/queries"
import { scheduleReminders } from "@/lib/reminders/reminder-notifications"
import { upcomingReminders } from "@/lib/reminders/reminder-plan"

const SCHEDULE_DELAY_MS = 1_000
const RESCHEDULE_INTERVAL_MS = 60 * 60 * 1_000

export function ReminderScheduler() {
  const { data: tasks } = useTasks()

  useEffect(() => {
    if (!tasks) return
    const schedule = () => {
      const now = new Date()
      scheduleReminders(upcomingReminders(tasks, now), now).catch((error) =>
        console.error("Programmation des rappels impossible", error),
      )
    }
    const debounce = setTimeout(schedule, SCHEDULE_DELAY_MS)
    const refresh = setInterval(schedule, RESCHEDULE_INTERVAL_MS)
    // Going to the background: a reminder set in the last second would be lost if the app is then closed.
    // Coming back: timers were stopped, and the next reminders may be due for scheduling.
    document.addEventListener("visibilitychange", schedule)
    return () => {
      document.removeEventListener("visibilitychange", schedule)
      clearTimeout(debounce)
      clearInterval(refresh)
    }
  }, [tasks])

  return null
}
