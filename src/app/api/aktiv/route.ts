/*
 * Keep-alive for a shared-device sign-in (plan U4). The page calls it now and then while someone is using it.
 * The work happens in the request proxy (src/proxy.ts), which moves the activity clock on any request, so this
 * only answers. It reads and stores nothing.
 */
export function POST(): Response {
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}
