import { fileURLToPath } from 'node:url'

const origin = process.env.RENTFLOW_API_ORIGIN ?? 'http://127.0.0.1:3001'
export default {
  poweredByHeader: false,
  output: 'standalone',
  experimental: { proxyClientMaxBodySize: '52mb' },
  turbopack: { root: fileURLToPath(new URL('.', import.meta.url)) },
  async headers() {
    return [
      { source: '/api/:path*', headers: [{ key: 'Cache-Control', value: 'private, no-store' }] },
      { source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache' }] },
    ]
  },
  async rewrites() {
    return [{ source: '/api/:path*', destination: origin + '/api/:path*' }]
  },
}
