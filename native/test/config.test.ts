import { describe, expect, it } from 'vitest';
import {
  PRODUCTION_CLIENT_METADATA_URL,
  resolveClientMetadataUrl,
  resolveDohEndpoint,
} from '../src/config';

describe('native config (D38 slice D)', () => {
  it('compiles in the production client metadata URL', () => {
    expect(PRODUCTION_CLIENT_METADATA_URL).toBe('https://chatmo.space/native/client-metadata.json');
    expect(resolveClientMetadataUrl()).toBe(PRODUCTION_CLIENT_METADATA_URL);
    expect(resolveClientMetadataUrl('')).toBe(PRODUCTION_CLIENT_METADATA_URL);
    expect(resolveClientMetadataUrl('   ')).toBe(PRODUCTION_CLIENT_METADATA_URL);
  });

  it('accepts a valid https build-time override and falls back otherwise', () => {
    expect(resolveClientMetadataUrl('https://dev.chatmo.example/native/client-metadata.json')).toBe(
      'https://dev.chatmo.example/native/client-metadata.json',
    );
    expect(resolveClientMetadataUrl('http://chatmo.space/native/client-metadata.json')).toBe(
      PRODUCTION_CLIENT_METADATA_URL,
    );
    expect(resolveClientMetadataUrl('https://user:pw@chatmo.space/native/client-metadata.json')).toBe(
      PRODUCTION_CLIENT_METADATA_URL,
    );
    expect(resolveClientMetadataUrl('https://chatmo.space/native/client-metadata.json?x=1')).toBe(
      PRODUCTION_CLIENT_METADATA_URL,
    );
    expect(resolveClientMetadataUrl('not a url')).toBe(PRODUCTION_CLIENT_METADATA_URL);
  });

  it('normalizes the optional DoH endpoint override', () => {
    expect(resolveDohEndpoint()).toBeUndefined();
    expect(resolveDohEndpoint('')).toBeUndefined();
    expect(resolveDohEndpoint('http://insecure.example/dns-query')).toBeUndefined();
    expect(resolveDohEndpoint('https://dns.example/dns-query')).toBe('https://dns.example/dns-query');
  });
});
