import { defineConfig } from "vite";

export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        dashboard: "index.html",
        login: "login.html",
      },
    },
  },
  server: {
    host: "0.0.0.0",
  },
});
