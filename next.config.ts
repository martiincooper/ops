import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // Addon nativo: no se empaqueta, se traza y copia a .next/standalone/node_modules
  serverExternalPackages: ["better-sqlite3"],
  poweredByHeader: false,
  // Trabajadores del build: Next abre cpus - 1 (47 en la flota, con pids.max 1000) y el build muere de EAGAIN.
  // La flota fija NEXT_BUILD_CPUS en workerEnv (.claude/implement-all.json); sin ella, el valor por defecto de Next.
  ...(Number(process.env.NEXT_BUILD_CPUS) > 0 ? { experimental: { cpus: Number(process.env.NEXT_BUILD_CPUS) } } : {}),
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(self), geolocation=(), microphone=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
