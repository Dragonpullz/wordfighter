import { defineConfig } from "vite";

// The client is served behind the NGINX edge on WORD_FIGHTER_PORT. HMR must use
// that public port so the websocket reaches Vite through the proxy.
export default defineConfig({
  server: {
    host: true,
    port: 5173,
    strictPort: true,
    allowedHosts: true,
    hmr: {
      clientPort: Number(process.env.WORD_FIGHTER_PORT ?? 8080),
    },
  },
});
