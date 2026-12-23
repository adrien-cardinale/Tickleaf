import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { createRouter, RouterProvider } from "@tanstack/react-router"
import { ThemeProvider } from "next-themes"
import { Direction } from "radix-ui"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { PwaUpdater } from "@/components/pwa-updater"
import { AppBoot } from "@/components/startup/app-boot"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"
import { bootApp } from "@/lib/boot"
import { listenForDeepLinks } from "@/lib/deep-links"
import { isInterfaceRightToLeft } from "@/lib/i18n/locale"
import { prepareIosShell } from "@/lib/ios-shell"
import { blockNativeContextMenu } from "@/lib/native-context-menu"
import { isDesktopBuild, isTauri } from "@/lib/runtime"
import { APP_SCROLL_SELECTOR } from "@/lib/scroll"
import { routeTree } from "./routeTree.gen"

// The data is on this device: without "always", what one writes offline would only show once the connection is back.
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      refetchOnWindowFocus: false,
      staleTime: Number.POSITIVE_INFINITY,
      networkMode: "always",
      refetchOnReconnect: false,
    },
    mutations: { retry: false, networkMode: "always" },
  },
})

const boot = () => bootApp(queryClient)

const direction = isInterfaceRightToLeft ? "rtl" : "ltr"

if (isTauri()) blockNativeContextMenu()
prepareIosShell()
listenForDeepLinks().catch((error: unknown) => console.warn("Liens tickleaf:// indisponibles", error))

const router = createRouter({
  routeTree,
  basepath: import.meta.env.BASE_URL,
  context: { queryClient },
  defaultPreload: "intent",
  defaultPreloadStaleTime: 0,
  scrollRestoration: true,
  scrollToTopSelectors: [APP_SCROLL_SELECTOR],
})

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router
  }
}

const rootElement = document.getElementById("root")
if (!rootElement) throw new Error("Élément #root introuvable")

createRoot(rootElement).render(
  <StrictMode>
    <Direction.Provider dir={direction}>
      <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
        <QueryClientProvider client={queryClient}>
          <TooltipProvider>
            <AppBoot boot={boot}>
              <RouterProvider router={router} />
              {!isDesktopBuild() && <PwaUpdater />}
            </AppBoot>
            <Toaster
              dir={direction}
              position="bottom-center"
              offset={{ bottom: "calc(var(--bottom-inset) + 24px)" }}
              mobileOffset={{ bottom: "calc(var(--bottom-inset) + 12px)" }}
            />
          </TooltipProvider>
        </QueryClientProvider>
      </ThemeProvider>
    </Direction.Provider>
  </StrictMode>,
)
