import { networkInterfaces } from "node:os";
import type { NextConfig } from "next";
import { ownAddresses } from "./lib/dev/ownAddresses";

const nextConfig: NextConfig = {
  // Development only: the dev server serves its resources to localhost alone. This also allows opening it from another computer
  // at this machine's own IPv4 addresses, and at no other host. They are read when this file loads: after an address
  // changes, restart the dev server.
  allowedDevOrigins: ownAddresses(networkInterfaces()),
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
