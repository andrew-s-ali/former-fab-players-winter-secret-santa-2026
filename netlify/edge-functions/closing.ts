/**
 * Takes the whole site offline as 25 December 2026 begins in US Eastern.
 *
 * An edge function because it runs ahead of everything, static files included,
 * and needs nobody to be at a keyboard on the day. To reopen the site, delete
 * this file and deploy. Nothing stored is touched.
 */
const CLOSES_AT = "2026-12-25T05:00:00Z";

export default function closing(request: Request): Response | undefined {
  const headers = {
    "content-type": "text/plain; charset=utf-8",
    "cache-control": "no-store",
  };

  if (Date.now() >= Date.parse(CLOSES_AT)) {
    return new Response("This site has closed.\n", { status: 410, headers });
  }
  if (new URL(request.url).pathname === "/closing-date") {
    return new Response(`${CLOSES_AT}\n`, { headers });
  }
  // Undefined hands the request on as though this were not here.
  return undefined;
}

export const config = { path: "/*", onError: "bypass" };
