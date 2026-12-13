// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - tanstackStart, viteReact, tailwindcss, tsConfigPaths, nitro (build-only using cloudflare as a default target),
//     componentTagger (dev-only), VITE_* env injection, @ path alias, React/TanStack dedupe,
//     error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

// SPA mode: the pages are rendered on the client, so the static preview (Editor) can show them.
// Server features (login, server functions, SSR APIs) keep working in the deployed server build.
export default defineConfig({
  spa: {
    enabled: true,
  },
  tanstack: {
    spa: {
      enabled: true,
    },
  },
});
