import { CircleCheck, Copy, RefreshCw, TriangleAlert } from "lucide-react"
import { type FormEvent, useId, useState } from "react"
import { toast } from "sonner"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { labels } from "@/lib/labels"
import {
  changeMcpPort,
  claudeMcpCommand,
  type McpServerState,
  mcpUrl,
  regenerateMcpToken,
  setMcpEnabled,
  useMcpServer,
} from "@/lib/mcp/mcp-server"
import { isValidMcpPort, MAX_MCP_PORT, MIN_MCP_PORT } from "@/lib/mcp/mcp-settings"

const text = labels.settings.mcp

const MASKED_TOKEN = "••••••••••••••••"

async function copyText(value: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(value)
    toast.success(text.copied)
  } catch {
    toast.error(text.copyFailed)
  }
}

async function runAction(action: () => Promise<void>, success?: string): Promise<void> {
  try {
    await action()
    if (success) toast.success(success)
  } catch (error) {
    toast.error(text.failed, { description: error instanceof Error ? error.message : String(error) })
  }
}

function ServerStatus({ status, error }: Pick<McpServerState, "status" | "error">) {
  if (status === "error") {
    return (
      <Alert variant="destructive">
        <TriangleAlert />
        <AlertTitle>{text.startFailed}</AlertTitle>
        {error && <AlertDescription>{error}</AlertDescription>}
      </Alert>
    )
  }
  return (
    <dl className="grid gap-1 sm:grid-cols-[12rem_1fr]">
      <dt className="text-sm text-muted-foreground">{text.status}</dt>
      <dd className="flex items-center gap-2 text-sm">
        {status === "running" && <CircleCheck className="size-4" />}
        {text.states[status]}
      </dd>
    </dl>
  )
}

function PortField({ port }: { port: number }) {
  const inputId = useId()
  const [draft, setDraft] = useState(String(port))

  const apply = (event: FormEvent) => {
    event.preventDefault()
    const next = Number(draft)
    if (!isValidMcpPort(next)) {
      toast.error(text.invalidPort(MIN_MCP_PORT, MAX_MCP_PORT))
      return
    }
    if (next !== port) void runAction(() => changeMcpPort(next))
  }

  return (
    <form className="flex items-end gap-2" onSubmit={apply}>
      <div className="space-y-1">
        <Label htmlFor={inputId}>{text.port}</Label>
        <Input
          id={inputId}
          className="w-28"
          inputMode="numeric"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
      </div>
      <Button type="submit" variant="outline">
        {text.portApply}
      </Button>
    </form>
  )
}

function Connection({ port, token }: { port: number; token: string }) {
  const maskedCommand = claudeMcpCommand(port, MASKED_TOKEN)
  return (
    <div className="space-y-4">
      <dl className="grid gap-1 sm:grid-cols-[12rem_1fr]">
        <dt className="text-sm text-muted-foreground">{text.url}</dt>
        <dd className="font-mono text-sm break-all">{mcpUrl(port)}</dd>
        <dt className="text-sm text-muted-foreground">{text.token}</dt>
        <dd className="font-mono text-sm">{MASKED_TOKEN}</dd>
      </dl>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => void copyText(token)}>
          <Copy />
          {text.copyToken}
        </Button>
        <Button variant="outline" onClick={() => void runAction(regenerateMcpToken, text.tokenRegenerated)}>
          <RefreshCw />
          {text.regenerateToken}
        </Button>
      </div>
      <div className="space-y-2">
        <p className="text-sm text-muted-foreground">{text.command}</p>
        <p className="rounded-2xl border border-border bg-app p-3 font-mono text-sm break-all">{maskedCommand}</p>
        <Button variant="outline" onClick={() => void copyText(claudeMcpCommand(port, token))}>
          <Copy />
          {text.copyCommand}
        </Button>
      </div>
    </div>
  )
}

export function McpCard() {
  const switchId = useId()
  const { settings, status, error } = useMcpServer()

  return (
    <Card>
      <CardHeader>
        <CardTitle>{text.title}</CardTitle>
        <CardDescription>{text.description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center gap-3">
          <Switch
            id={switchId}
            checked={settings.enabled}
            disabled={status === "starting"}
            onCheckedChange={(enabled) => void runAction(() => setMcpEnabled(enabled))}
          />
          <Label htmlFor={switchId}>{text.enable}</Label>
        </div>
        <ServerStatus status={status} error={error} />
        <PortField key={settings.port} port={settings.port} />
        <Connection port={settings.port} token={settings.token} />
        <Alert>
          <TriangleAlert />
          <AlertTitle>{text.warningTitle}</AlertTitle>
          <AlertDescription>{text.warning}</AlertDescription>
        </Alert>
      </CardContent>
    </Card>
  )
}
