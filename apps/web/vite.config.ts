import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath, URL } from "node:url";
import { defineConfig, loadEnv } from "vite";

// One .env at the repo root is shared by the web client and the server.
const envDir = "../..";

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, envDir, "");
  const serverUrl = `http://localhost:${env.PORT || 3000}`;

  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        "@": fileURLToPath(new URL("./src", import.meta.url)),
      },
    },
    envDir,
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: {
            // Libraries go in their own chunks so their file names, and so the
            // browser's cached copies, survive app-only deploys (REQ-102).
            groups: [
              {
                // Every page needs React and the router.
                name: "react",
                test: /[\\/]node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/,
                priority: 2,
              },
              {
                // Only the sandbox's 3D world loads three.js.
                name: "three",
                test: /[\\/]node_modules[\\/](three|three-stdlib|@react-three[\\/][^\\/]+)[\\/]/,
                priority: 1,
              },
            ],
          },
        },
      },
    },
    server: {
      // In dev, the client calls its own origin and Vite forwards to the server.
      proxy: {
        "/api": serverUrl,
        "/healthz": serverUrl,
        "/socket.io": { target: serverUrl, ws: true },
      },
    },
  };
});
