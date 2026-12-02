import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 避免 Next 因上层目录的其他 lockfile 误判 workspace root
  outputFileTracingRoot: process.cwd(),
  // LangGraph 的 SQLite checkpointer 依赖原生 better-sqlite3；交给 Node 加载。
  serverExternalPackages: ["@langchain/langgraph-checkpoint-sqlite"],
  eslint: { ignoreDuringBuilds: true },
  experimental: {
    serverActions: {
      bodySizeLimit: "4mb",
    },
  },
};

export default nextConfig;
