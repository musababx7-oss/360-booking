import os from "node:os";
import type { NextConfig } from "next";

// Development only: lets a phone on the same Wi-Fi open the dev server by this computer's IP.
// Private address ranges are listed as patterns, so a new Wi-Fi address works without editing this file.
const lanHosts = [
  ...Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === "IPv4" && !i.internal).map((i) => i!.address),
  "*.trycloudflare.com", // a Cloudflare quick tunnel (pnpm tunnel)
  "10.*.*.*", "192.168.*.*", ...Array.from({ length: 16 }, (_, k) => `172.${16 + k}.*.*`),
];

const nextConfig: NextConfig = {
  allowedDevOrigins: lanHosts,
  cacheComponents: true,
  partialPrefetching: true,
};

export default nextConfig;
