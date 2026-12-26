// Dev-only /dev/stories scene fixtures: allowlisted PNG names read at runtime
// from the non-public fixtures/dev/story-scenes directory (never imported as
// Vite assets and never copied into dist/client).
// Covered by dev-story-scenes.unit.test.ts.
import { readFile } from 'node:fs/promises';

export const STORY_SCENE_NAMES = ['dusk.png', 'sea.png', 'garden.png'] as const;
export type StorySceneName = (typeof STORY_SCENE_NAMES)[number];

// Relative to this module: <repo>/fixtures/dev/story-scenes/. A production
// build resolves to a missing path, and the middleware dev gate already
// answers 404 for /dev/* before the route runs.
const sceneDir = new URL('../../fixtures/dev/story-scenes/', import.meta.url);

export function isStorySceneName(name: string): name is StorySceneName {
  return (STORY_SCENE_NAMES as readonly string[]).includes(name);
}

export async function readStoryScene(name: string): Promise<Uint8Array<ArrayBuffer> | null> {
  if (!isStorySceneName(name)) return null;
  try {
    return new Uint8Array(await readFile(new URL(name, sceneDir)));
  } catch {
    return null;
  }
}
