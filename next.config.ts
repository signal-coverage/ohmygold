import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Development only: lets another computer on the local network use the dev server, which otherwise serves its resources to localhost alone.
  allowedDevOrigins: ["192.168.*.*"],
  cacheComponents: true,
  partialPrefetching: true,
  // Keeps the terminal to what needs attention: the browser console still shows warnings and logs.
  logging: { browserToTerminal: "error" },
  env: { NEXT_PUBLIC_CLERK_TELEMETRY_DISABLED: "1" },
  // CommonJS that reads and writes the workbooks: loaded by Node as it is, which is also how the tests run it.
  serverExternalPackages: ["exceljs"],
  turbopack: {
    rules: {
      // Icons only: an svg imported from anywhere else keeps Next's own image handling.
      // The leading `**/` matters: without it the rule matches nothing, the build still passes and every icon breaks at runtime.
      "**/components/icons/*.svg": {
        loaders: ["@svgr/webpack"],
        as: "*.js",
      },
    },
  },
};

export default nextConfig;
