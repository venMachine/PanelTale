import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async rewrites() {
    return {
      beforeFiles: [
        // Nuxt assets (before checking local files)
        {
          source: "/_nuxt/:path*",
          destination: "http://localhost:3001/_nuxt/:path*",
        },
      ],
      afterFiles: [
        // All other routes to Nuxt (after checking for local files like /api/*)
        {
          source: "/:path*",
          destination: "http://localhost:3001/:path*",
        },
      ],
      fallback: [],
    };
  },
};

export default nextConfig;
