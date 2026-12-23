import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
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
