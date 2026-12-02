const headers = { 'Cache-Control': 'private, no-store, max-age=0' };

export async function onRequest({ request, env, params }) {
  if (request.method !== 'GET') {
    return Response.json({ error: 'method_not_allowed' }, { status: 405, headers: { ...headers, Allow: 'GET' } });
  }
  const asin = params.asin;
  if (typeof asin !== 'string' || !/^[A-Z0-9]{10}$/.test(asin)) {
    return Response.json({ error: 'invalid_asin' }, { status: 400, headers });
  }
  try {
    const response = await env.CATALOG.fetch('https://catalog.internal/v1/products/' + asin);
    if (response.ok) {
      return new Response(response.body, { headers: { ...headers, 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff' } });
    }
  } catch {
    // Static affiliate links remain usable if the binding or cache is unavailable.
  }
  return Response.json({ error: 'service_unavailable' }, { status: 503, headers });
}
