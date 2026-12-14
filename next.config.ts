import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every youth page depends on the visitor's cookies (language, session),
  // so the app renders on request and does not use Cache Components.
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
