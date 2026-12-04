import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* Route Consolidation Redirects (Phase 18H-P / ISS-02) */
  async redirects() {
    return [
      {
        source: '/applications',
        destination: '/leads',
        permanent: false,
      },
      {
        source: '/followups',
        destination: '/leads',
        permanent: false,
      },
      {
        source: '/reports',
        destination: '/attribution',
        permanent: false,
      },
    ];
  },
};

export default nextConfig;
