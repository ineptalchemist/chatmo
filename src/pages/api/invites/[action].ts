// App-session JSON bridge for invite actions: delegates to rendezvous-web with the sid cookie resolved server-side.
// Covered by rendezvous-web.unit.test.ts and test/protocol/*.test.ts (store/flow).
import type { APIRoute } from 'astro';
import { rendezvousClientIp } from '../../../server/rendezvous-xrpc';
import { handleRendezvousWebRequest } from '../../../server/rendezvous-web';
import { getRendezvousStore } from '../../../server/rendezvous-runtime';
import { resolveAppSession } from '../../../server/session';
import { getSpaceView } from '../../../server/space-view';

export const ALL: APIRoute = async (context) => {
  const action = context.params.action ?? '';
  const sid = context.cookies.get('sid')?.value;
  const resolveSession = (value: string) => resolveAppSession(value);
  const response = await handleRendezvousWebRequest(context.request, action, {
    store: getRendezvousStore(),
    sid,
    resolveSession,
    clientIp: rendezvousClientIp(context.request.headers, context.clientAddress),
  });
  if (response.ok && sid && (action === 'create' || action === 'cancel' || action === 'ack')) {
    const did = await resolveSession(sid);
    if (did) (await getSpaceView()).clearInviteViewCaches?.(did);
  }
  return response;
};
