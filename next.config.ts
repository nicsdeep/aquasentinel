import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // Inline the commit SHA at build time so /api/health can prove which commit is live.
  // CI sets GIT_COMMIT_SHA; Vercel Git builds provide VERCEL_GIT_COMMIT_SHA.
  env: {
    GIT_COMMIT_SHA: process.env.GIT_COMMIT_SHA || process.env.VERCEL_GIT_COMMIT_SHA || "",
  },
  poweredByHeader: false,
  // Screens parked while the signed-in experience is rebuilt one dashboard at a time (src/_parked/README.md).
  async redirects() {
    return [
      ...["/site", "/tasks", "/brief"].map((source) => ({
        source,
        destination: "/",
        permanent: false,
      })),
      // Incidents live under Alerts & incidents (17 Dec 2026); an old link by id still opens the incident.
      { source: "/incidents", destination: "/alerts", permanent: true },
      { source: "/incidents/:id", destination: "/alerts/:id", permanent: true },
      // The People console became Users (16 Dec 2026).
      { source: "/console", destination: "/users", permanent: true },
    ];
  },
};

export default nextConfig;
