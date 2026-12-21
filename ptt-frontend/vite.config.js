import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const local = (name) => fileURLToPath(new URL(name, import.meta.url));
const api = "http://127.0.0.1:8081";

// Publish the two browser resources explicitly. Public web configuration
// comes from the running classroom, so no local settings belong in a build.
const resources = new Map([
  ["logo.png", "image/png"],
  ["vad-processor.js", "text/javascript"],
]);
const resource = name => readFileSync(local("./public/" + name));
const classroomFiles = {
  name: "classroom-files",
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      const name = req.url.slice(1);
      if (!resources.has(name)) return next();
      res.setHeader("Content-Type", resources.get(name));
      res.end(resource(name));
    });
  },
  generateBundle() {
    for (const name of resources.keys()) {
      this.emitFile({ type: "asset", fileName: name, source: resource(name) });
    }
  },
};

export default defineConfig({
  envDir: false,
  publicDir: false,
  plugins: [react(), tailwindcss(), classroomFiles],
  build: { manifest: "build-manifest.json" },
  resolve: { alias: { "@": local("./src") } },
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: {
      "/ws": { target: api, changeOrigin: true, ws: true },
      "/api": { target: api, changeOrigin: true },
    },
  },
});
