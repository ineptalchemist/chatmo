// did:web:chatmo.space document (#98, D34): identifies the thin chatmo service
// audience for service-auth JWTs. Served from the app origin at
// https://chatmo.space/.well-known/did.json by middleware.
export const CHATMO_DID = 'did:web:chatmo.space';
export const CHATMO_SERVICE_FRAGMENT = 'chatmo';
export const CHATMO_SERVICE_AUDIENCE = `${CHATMO_DID}#${CHATMO_SERVICE_FRAGMENT}`;

export const DID_WEB_DOCUMENT = {
  '@context': ['https://www.w3.org/ns/did/v1'],
  id: CHATMO_DID,
  service: [
    {
      id: `#${CHATMO_SERVICE_FRAGMENT}`,
      type: 'ChatmoService',
      serviceEndpoint: 'https://chatmo.space',
    },
  ],
};

export function didWebResponse(method = 'GET'): Response {
  if (method !== 'GET' && method !== 'HEAD') {
    return new Response('method not allowed', {
      status: 405,
      headers: { allow: 'GET, HEAD', 'content-type': 'text/plain; charset=utf-8' },
    });
  }
  return new Response(method === 'HEAD' ? null : JSON.stringify(DID_WEB_DOCUMENT), {
    status: 200,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}
