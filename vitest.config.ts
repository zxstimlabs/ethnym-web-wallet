import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { playwright } from "@vitest/browser-playwright";
import path from "path";

export default defineConfig({
  plugins: [react()],
  // Pre-bundle what the tests import. Otherwise Vite finds React and friends
  // mid-run, reloads, and component tests load two copies of React on a cold cache.
  optimizeDeps: {
    include: [
      "react",
      "react-dom",
      "react-dom/client",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
      "jotai",
      "jotai/utils",
      "@tanstack/react-form",
      "@base-ui/react/accordion",
      "@base-ui/react/button",
      "@base-ui/react/dialog",
      "@base-ui/react/input",
      "@base-ui/react/merge-props",
      "@base-ui/react/select",
      "@base-ui/react/tabs",
      "@base-ui/react/use-render",
      "cuer",
      "cuer/QrCode",
      "qr-scanner",
      "lucide-react",
      "class-variance-authority",
      "clsx",
      "tailwind-merge",
      "@scure/bip39",
      "dexie",
      "ox",
      "viem",
      "viem/accounts",
      "wagmi",
    ],
  },
  test: {
    browser: {
      provider: playwright(),
      enabled: true,
      headless: true,
      instances: [{ browser: "chromium" }],
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
