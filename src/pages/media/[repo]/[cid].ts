// BFF blob proxy route: delegates to the unit-tested handler (media-handler.ts).
import type { APIRoute } from 'astro';
import { createMediaHandler } from '../../../server/media-handler';
import { resolveViewer } from '../../../server/space-view';

export const GET: APIRoute = (context) => createMediaHandler({ resolveViewer })(context);
