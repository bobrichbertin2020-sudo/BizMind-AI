import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // PDF downloads: load pdfkit from node_modules (not bundled) and ship its data folder
  serverExternalPackages: ["pdfkit"],
  outputFileTracingIncludes: {
    "/api/export/**": ["./node_modules/pdfkit/js/data/**"],
  },
  // Dev only: let the app work when opened from the LAN address, not just localhost
  allowedDevOrigins: ["192.168.56.1"],
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "*.supabase.co",
        port: "",
        pathname: "/storage/v1/object/public/**",
      },
    ],
  },
};

export default nextConfig;
