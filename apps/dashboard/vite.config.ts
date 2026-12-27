import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  server: { port: 5173 },
  // Flags load one by one when shown; inlined, all 270 would land in the bundle.
  build: { assetsInlineLimit: file => file.includes("flag-icons") ? false : undefined },
});
