import type { APIRoute } from 'astro';
import { isIP } from 'node:net';
import { handleRendezvousXrpc } from '../../server/rendezvous-xrpc';
import { getRendezvousStore, getServiceAuthVerifier } from '../../server/rendezvous-runtime';

export const ALL: APIRoute = async (context) => {
  const cfIp = context.request.headers.get('cf-connecting-ip');
  const clientIp = cfIp && isIP(cfIp) ? cfIp : context.clientAddress;
  return handleRendezvousXrpc(context.request, {
    store: getRendezvousStore(),
    verifier: getServiceAuthVerifier(),
    clientIp,
  });
};
