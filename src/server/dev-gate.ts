// /dev/* routes are development affordances (gallery, stories preview,
// create-space). `import.meta.env.DEV` is a build-time constant; this pure
// decision is unit-tested for production builds.
export function isDevRequestPath(pathname: string): boolean {
  return pathname === '/dev' || pathname.startsWith('/dev/');
}

export function devRouteBlocked(pathname: string, devBuild: boolean): boolean {
  return !devBuild && isDevRequestPath(pathname);
}
