import { describe, expect, it } from 'vitest';
import {
  CHATMO_DID,
  CHATMO_SERVICE_AUDIENCE,
  DID_WEB_DOCUMENT,
  SECURITY_TXT_BODY,
  SECURITY_TXT_CONTACT,
  SECURITY_TXT_EXPIRES,
  didWebResponse,
  securityTxtResponse,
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

describe('security.txt (RFC 9116)', () => {
  it('publishes a private vulnerability contact with an unexpired date', () => {
    expect(SECURITY_TXT_CONTACT).toMatch(/^https:\/\/github\.com\/liminal-assembly\/chatmo\/security\//);
    expect(new Date(SECURITY_TXT_EXPIRES).getTime()).toBeGreaterThan(Date.now());
    expect(SECURITY_TXT_BODY).toContain(`Contact: ${SECURITY_TXT_CONTACT}`);
    expect(SECURITY_TXT_BODY).toContain(`Expires: ${SECURITY_TXT_EXPIRES}`);
    expect(SECURITY_TXT_BODY).toContain('Canonical: https://chatmo.space/.well-known/security.txt');
  });

  it('serves plain text for GET/HEAD and rejects other methods', async () => {
    const get = securityTxtResponse('GET');
    expect(get.status).toBe(200);
    expect(get.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(await get.text()).toBe(SECURITY_TXT_BODY);

    const head = securityTxtResponse('HEAD');
    expect(head.status).toBe(200);
    expect(head.body).toBeNull();

    const post = securityTxtResponse('POST');
    expect(post.status).toBe(405);
    expect(post.headers.get('allow')).toBe('GET, HEAD');
  });
});
