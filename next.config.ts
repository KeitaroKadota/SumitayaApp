import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 操作マニュアルの本文(src/app/admin/manual/route.ts が読む)を、サーバーのファイルに含める
  outputFileTracingIncludes: {
    "/admin/manual": ["./src/app/admin/manual/manual.html"],
    "/admin/manual/[slug]": ["./src/app/admin/manual/manual.html"],
  },
};

export default nextConfig;
