import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (relative: string) => readFile(path.join(ROOT, relative), 'utf8');

describe('D42 home builder and profile hub home card', () => {
  it('guards the /profile/home route, POST intents and body limit', async () => {
    const page = await read('src/pages/profile/home.astro');

    expect(page).toContain("if (!session) return Astro.redirect('/');");
    expect(page).toContain('view.getHome(did, did)');
    expect(page).toContain('readFormDataWithLimit(Astro.request, HOME_BUILDER_BODY_LIMIT)');
    expect(page).toContain('parseHomeBuilderForm(form, { did, home: currentHome })');
    expect(page).toContain("if (parsed.intent === 'reset' && parsed.ok)");
    expect(page).toContain("if (parsed.intent === 'save' && parsed.ok)");
    expect(page).toContain('await view.deleteHome(did)');
    expect(page).toContain('await view.putHome(did, parsed.input)');
    expect(page).toContain("return Astro.redirect('/profile');");
    expect(page).toContain('homeResetErrorMessage(e)');
    expect(page).toContain('homeSaveErrorMessage(e)');
    expect(page).toContain('<HomeEditor view={editorView} />');
    expect(page).not.toMatch(/<script/i);
    expect(page).not.toMatch(/\b(private|confidential)\b/i);
  });

  it('renders the Your profile section with its fields, limits and safe upload', async () => {
    const page = await read('src/pages/profile/home.astro');
    const editor = await read('src/components/ProfileEditor.astro');

    expect(page).toContain("import ProfileEditor from '../../components/ProfileEditor.astro';");
    expect(page).toContain('parseProfileBuilderForm(form, profileContext)');
    expect(page).toContain('await view.putProfile(did,');
    expect(page).toContain('<ProfileEditor view={profileEditorView} />');
    expect(page).toContain("if (intent === 'profile')");
    expect(page).toContain('profileSaveErrorMessage(e)');
    expect(page).toContain('.getProfile(did, did)');

    for (const name of [
      'name="intent" value="profile"',
      'name="displayName"',
      'name="bio"',
      'name="avatarFile"',
      'name="avatarRemove"',
    ]) {
      expect(editor, name).toContain(name);
    }
    expect(editor).toContain('accept="image/jpeg,image/png,image/webp"');
    expect(editor).toContain('enctype="multipart/form-data"');
    expect(editor).toContain('data-astro-reload');
    expect(editor).toContain('1–64 characters');
    expect(editor).toContain('256 characters max.');
    expect(editor).toContain('up to 2 MB');
    expect(editor).toContain('Remove current avatar');
    expect(editor).toContain('Replace avatar');
    expect(editor).toContain('Save profile');
    expect(editor).toContain('role="alert"');
    expect(editor).toContain('aria-labelledby');
    expect(editor).not.toContain('set:html');
    expect(editor).toContain("import { initProfileEditor } from './profile-editor';");
    expect(editor).toContain('initProfileEditor();');
    expect(editor).toContain('data-avatar-input');
    expect(editor).toContain('data-avatar-status');
    expect(editor).not.toMatch(/\b(private|confidential)\b/i);
  });

  it('renders the editor with every D42 field, limits and safe uploads', async () => {
    const editor = await read('src/components/HomeEditor.astro');

    for (const name of [
      'name="headline"',
      'name="status"',
      'name="description"',
      'name="linkTitle"',
      'name="linkUrl"',
      'name="bannerFile"',
      'name="bannerRemove"',
      'name="keepPhoto"',
      'name="existingPhotoAlt"',
      'name="newPhoto"',
      'name="newPhotoAlt"',
      'name="intent" value="save"',
      'name="intent" value="reset"',
    ]) {
      expect(editor, name).toContain(name);
    }
    expect(editor).toContain('enctype="multipart/form-data"');
    expect(editor).toContain('accept="image/jpeg,image/png,image/webp"');
    expect(editor).toContain('data-astro-reload');
    expect(editor).toContain('64 characters max.');
    expect(editor).toContain('256 characters max.');
    expect(editor).toContain('Up to 6 links.');
    expect(editor).toContain('https:// web addresses only.');
    expect(editor).toContain('Up to 4 photos.');
    expect(editor).toContain('up to 10 MB');
    expect(editor).toContain('300 characters max');
    expect(editor).toContain('Reset home');
    expect(editor).toContain('returns your profile to the default identity view');
    expect(editor).toContain('Save');
    expect(editor).toContain('href="/profile"');
    expect(editor).toContain('aria-labelledby');
    expect(editor).toContain('role="alert"');
    expect(editor).not.toContain('set:html');
    expect(editor).not.toMatch(/<script/i);
    expect(editor).not.toMatch(/\b(private|confidential)\b/i);
  });

  it('renders the hub home card with preview, default copy and entry links', async () => {
    const card = await read('src/components/ProfileHomeCard.astro');
    const page = await read('src/pages/profile.astro');
    const shell = await read('src/components/ProfileScreen.astro');
    const hub = await read('src/components/ProfileHub.astro');

    expect(card).toContain('Your home');
    expect(card).toContain('bannerSrc');
    expect(card).toContain('home?.headline');
    expect(card).toContain('home?.status');
    expect(card).toContain('no home page yet');
    expect(card).toContain('href="/profile/home"');
    expect(card).toContain('Edit home');
    expect(card).toContain('href={`/home/${view.identity.did}`}');
    expect(card).toContain('View');
    expect(card).not.toContain('set:html');
    expect(card).not.toMatch(/<script/i);
    expect(card).not.toMatch(/\b(private|confidential)\b/i);

    expect(page).toContain("import ProfileScreen from '../components/ProfileScreen.astro';");
    expect(shell).toContain("import ProfileHub from './ProfileHub.astro';");
    expect(page).toContain('const [state, viewerProfile, viewerHome] = await Promise.all([');
    expect(page).toContain('view.getHome(did, did)');
    expect(page).toContain('buildHomeView({');
    expect(page).toContain('homeView={homeView}');
    expect(hub).toContain("import HomePage from './HomePage.astro';");
    expect(hub).toContain('<HomePage view={homeView} />');
  });

  it('exempts /profile/home from the small-form body cap', async () => {
    const limits = await read('src/server/request-limits.ts');
    expect(limits).toContain("export const HOME_BUILDER_PATH = '/profile/home';");
    expect(limits).toContain('export const HOME_BUILDER_BODY_LIMIT = ADAPTER_BODY_SIZE_LIMIT;');
    expect(limits).toContain('if (canonical === HOME_BUILDER_PATH) return null;');
  });
});
