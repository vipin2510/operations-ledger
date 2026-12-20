import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Pin the workspace root (a stray ~/.git otherwise makes Next trace from $HOME).
  outputFileTracingRoot: import.meta.dirname,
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
