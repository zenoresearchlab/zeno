import type { NextConfig } from "next";
import { PHASE_PRODUCTION_BUILD } from "next/constants.js";

const nextConfig: NextConfig = {
  redirects() {
    return [{ source: "/docs/fitur", destination: "/docs/features", permanent: true }];
  },
  experimental: {
    agentFeedback: true,
  },
  serverExternalPackages: ["node-seal"],
  // Wallet sessions, KMS keys and onchain manifests are provisioned per host.
  outputFileTracingExcludes: { "/*": ["./.zeno/**/*"] },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "globals.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default async function config(phase: string) {
  if (phase === PHASE_PRODUCTION_BUILD) {
    const { refreshChangelogSnapshot } = await import("./scripts/changelog-snapshot.mjs");
    refreshChangelogSnapshot();
  }
  return nextConfig;
}
