import { describe, expect, it } from 'vitest';
import { STORY_SCENE_NAMES, isStorySceneName, readStoryScene } from './dev-story-scenes';

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

describe('dev story-scene fixtures (#125)', () => {
  it('allowlists only the three scene PNGs', () => {
    expect([...STORY_SCENE_NAMES]).toEqual(['dusk.png', 'sea.png', 'garden.png']);
    for (const name of STORY_SCENE_NAMES) {
      expect(isStorySceneName(name)).toBe(true);
    }
    for (const name of ['', 'README.md', 'other.png', '../dusk.png', 'dusk.png/']) {
      expect(isStorySceneName(name)).toBe(false);
    }
  });

  it('reads PNG bytes from the non-public fixtures directory and refuses anything else', async () => {
    for (const name of STORY_SCENE_NAMES) {
      const bytes = await readStoryScene(name);
      expect(bytes).not.toBeNull();
      expect(Array.from(bytes?.subarray(0, PNG_SIGNATURE.length) ?? [])).toEqual(PNG_SIGNATURE);
    }
    expect(await readStoryScene('README.md')).toBeNull();
    expect(await readStoryScene('missing.png')).toBeNull();
    expect(await readStoryScene('../README.md')).toBeNull();
  });
});
