import { describe, expect, it } from 'vitest';
import {
  CHATMO_DID,
  CHATMO_SERVICE_AUDIENCE,
  DID_WEB_DOCUMENT,
  didWebResponse,
} from './well-known';

describe('did:web:chatmo.space document', () => {
  it('identifies the chatmo service audience for did:web resolution', () => {
    expect(CHATMO_DID).toBe('did:web:chatmo.space');
    expect(CHATMO_SERVICE_AUDIENCE).toBe('did:web:chatmo.space#chatmo');
    expect(DID_WEB_DOCUMENT).toEqual({
      '@context': ['https://www.w3.org/ns/did/v1'],
      id: 'did:web:chatmo.space',
      service: [
        {
          id: '#chatmo',
          type: 'ChatmoService',
          serviceEndpoint: 'https://chatmo.space',
        },
      ],
    });
  });

  it('serves JSON for GET/HEAD and rejects other methods', async () => {
    const get = didWebResponse('GET');
    expect(get.status).toBe(200);
    expect(get.headers.get('content-type')).toContain('application/json');
    expect(await get.json()).toEqual(DID_WEB_DOCUMENT);

    const head = didWebResponse('HEAD');
    expect(head.status).toBe(200);
    expect(head.body).toBeNull();

    const post = didWebResponse('POST');
    expect(post.status).toBe(405);
    expect(post.headers.get('allow')).toBe('GET, HEAD');
  });
});
