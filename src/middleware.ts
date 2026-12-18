import { defineMiddleware } from 'astro:middleware';

// Every /dev/* route is a development affordance (gallery, create-space).
// `import.meta.env.DEV` is a build-time constant: true under `astro dev`,
// false in a production build, so production returns 404 for the whole tree.
export const onRequest = defineMiddleware((context, next) => {
  const { pathname } = context.url;
  if ((pathname === '/dev' || pathname.startsWith('/dev/')) && !import.meta.env.DEV) {
    return new Response('Not found', {
      status: 404,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    });
  }
  return next();
});
