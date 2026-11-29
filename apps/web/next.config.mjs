import { join } from 'node:path';

// Baseline protection headers for every page except the agency website widget.
// frame-ancestors 'self' / SAMEORIGIN: other sites cannot frame the app, the customer proposal page or invites.
const SECURITY_HEADERS = [
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'Content-Security-Policy', value: "frame-ancestors 'self'" },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
];

// Prisma files no server function loads. The app uses the native "library" engine (runtime/library.js +
// the one libquery_engine for the build machine); the wasm/edge/binary engines for other databases add
// about 58 MB to every function. Paths are relative to apps/web (tracing starts at the monorepo root).
const PRISMA_UNUSED = [
  '../../node_modules/@prisma/client/runtime/*.wasm-base64.*',
  '../../node_modules/@prisma/client/runtime/query_compiler_bg.*',
  '../../node_modules/@prisma/client/runtime/query_engine_bg.*',
  '../../node_modules/@prisma/client/runtime/wasm-*',
  '../../node_modules/@prisma/client/runtime/edge*',
  '../../node_modules/@prisma/client/runtime/react-native.*',
  '../../node_modules/@prisma/client/runtime/binary.*',
  '../../node_modules/.prisma/client/query_engine_bg.*',
  '../../node_modules/.prisma/client/wasm*',
  '../../node_modules/.prisma/client/edge.js',
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: false,
  poweredByHeader: false,
  transpilePackages: ['@gg/tripjack', '@gg/hotelbeds', '@gg/leamigo', '@gg/unifystays'],
  async headers() {
    // Static artwork (/promos, /brand) has fixed, un-hashed names, so it can't be
    // `immutable` — but caching for a day (and serving stale while revalidating for
    // a week) stops every page view re-validating ~1 MB of images.
    const cache = [{ key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=604800' }];
    return [
      { source: '/promos/:path*', headers: cache },
      { source: '/brand/:path*', headers: cache },
      // Everything except /widget/*: agencies embed the widget on their own sites with an iframe (Marketing page snippet).
      { source: '/((?!widget/).*)', headers: SECURITY_HEADERS },
      { source: '/widget/:path*', headers: [...SECURITY_HEADERS.filter((h) => h.key !== 'X-Frame-Options' && h.key !== 'Content-Security-Policy'), { key: 'Content-Security-Policy', value: 'frame-ancestors *' }] },
    ];
  },
  typedRoutes: true,
  // Trace from the monorepo root so Vercel's file tracer picks up workspace deps
  outputFileTracingRoot: join(process.cwd(), '../..'),
  // Force-include Next.js internal modules that nft sometimes misses on Vercel.
  // Fixes runtime "Cannot find module 'next/dist/compiled/source-map'" 500s.
  outputFileTracingIncludes: {
    '*': [
      './node_modules/next/dist/compiled/source-map/**/*',
      './node_modules/next/dist/compiled/source-map08/**/*',
    ],
  },
  outputFileTracingExcludes: { '*': PRISMA_UNUSED },
};
export default nextConfig;
