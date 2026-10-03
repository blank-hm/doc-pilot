/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ["@doc-pilot/shared"],
  output: "standalone",
};

export default nextConfig;
