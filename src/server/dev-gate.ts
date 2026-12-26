// /dev/* routes are development affordances (gallery, stories/messages
// previews, profile/landing/error previews, story-scene fixture route,
// create-space). `import.meta.env.DEV` is a build-time constant; this pure
// decision is unit-tested for production builds, including the nested
// story-scene route path.
export function isDevRequestPath(pathname: string): boolean {
  return pathname === '/dev' || pathname.startsWith('/dev/');
}

export function devRouteBlocked(pathname: string, devBuild: boolean): boolean {
  return !devBuild && isDevRequestPath(pathname);
}
