import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import tailwindcss from '@tailwindcss/vite'
import path from "path"

import { aiAssistantPlugin } from './vite-plugins/ai-assistant.ts'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // Load every env var (the empty prefix includes non-VITE_ keys). The AI key
  // is only read here, on the dev/preview server, and never via
  // `import.meta.env`, so it is not bundled into the browser build.
  const env = loadEnv(mode, process.cwd(), '')

  return {
    plugins: [
      tailwindcss(),
      tanstackRouter(),
      react(),
      aiAssistantPlugin({
        apiKey: env.GEMINI_API_KEY || env.VITE_GEMINI_API_KEY,
        model: env.GEMINI_MODEL || env.VITE_GEMINI_MODEL,
      }),
    ],
    resolve: {
      alias: {
        "@": path.resolve(import.meta.dirname, "./src"),
      },
    },
  }
})
