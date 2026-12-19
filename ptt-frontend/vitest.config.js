import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// The browser development server uses local HTTPS. Unit tests need neither
// the server's certificates nor a configured Firebase environment.
export default defineConfig({
  envDir: false,
  plugins: [react()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    environment: "node",
    clearMocks: true,
    restoreMocks: true,
  },
});
