// BFF avatar proxy route: DID-scoped server-side avatar lookup, served with
// the same revalidation/cache headers as the media proxy.
import type { APIRoute } from 'astro';
import { createAvatarHandler } from '../../server/avatar-handler';
import { resolveViewer } from '../../server/space-view';

export const GET: APIRoute = (context) => createAvatarHandler({ resolveViewer })(context);
