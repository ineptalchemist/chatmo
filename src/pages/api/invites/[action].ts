import type { APIRoute } from 'astro';
import { handleRendezvousWebRequest } from '../../../server/rendezvous-web';
import { getRendezvousStore } from '../../../server/rendezvous-runtime';
import { resolveAppSession } from '../../../server/session';

export const ALL: APIRoute = async (context) => {
  const action = context.params.action ?? '';
  const sid = context.cookies.get('sid')?.value;
  return handleRendezvousWebRequest(context.request, action, {
    store: getRendezvousStore(),
    sid,
    resolveSession: (value) => resolveAppSession(value),
  });
};
