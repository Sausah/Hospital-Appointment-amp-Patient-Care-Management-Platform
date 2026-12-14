import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@medicore/shared-types", "@medicore/validation"]
};

export default nextConfig;
