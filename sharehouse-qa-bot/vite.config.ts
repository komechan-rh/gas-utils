import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    {
      name: "gas-entrypoint",
      generateBundle(_, bundle) {
        const chunk = bundle["index.js"];
        if (chunk?.type === "chunk") {
          chunk.code +=
            "\nfunction refreshSlideCache() { ShareHouseQaBotBundle.refreshSlideCache(); }" +
            "\nfunction doPost(e) { return ShareHouseQaBotBundle.doPost(e); }\n";
        }
      },
    },
  ],
  build: {
    emptyOutDir: true,
    minify: false,
    target: "es2017",
    lib: {
      entry: "src/index.ts",
      formats: ["iife"],
      name: "ShareHouseQaBotBundle",
    },
    rollupOptions: {
      output: {
        entryFileNames: "index.js",
      },
    },
  },
});
