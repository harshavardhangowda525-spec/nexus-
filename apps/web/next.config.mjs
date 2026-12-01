/** @type {import('next').NextConfig} */
const API = (process.env.API_URL || process.env.NEXUS_API_ORIGIN || 'http://127.0.0.1:4000').replace(/\/+$/, '');
const nextConfig = {
  reactStrictMode: true,
  transpilePackages: ['@nexus/shared'],
  // The browser talks to the API through the web origin, so the session cookie is first-party.
  async rewrites() {
    return [
      { source: '/api/:path*', destination: `${API}/api/:path*` },
      { source: '/preview/:path*', destination: `${API}/preview/:path*` },
    ];
  },
};
export default nextConfig;
