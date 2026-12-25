import type { APIRoute } from 'astro';
import { handleRendezvousXrpc, rendezvousClientIp } from '../../server/rendezvous-xrpc';
import { getRendezvousStore, getServiceAuthVerifier } from '../../server/rendezvous-runtime';

export const ALL: APIRoute = async (context) => {
  return handleRendezvousXrpc(context.request, {
    store: getRendezvousStore(),
    verifier: getServiceAuthVerifier(),
    clientIp: rendezvousClientIp(context.request.headers, context.clientAddress),
  });
};
