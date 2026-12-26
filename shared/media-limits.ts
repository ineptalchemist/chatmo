// Shared media size limit (D38): upload validation (src/server/space-view.ts,
// native blobs upload) and the standalone adapter's request body cap
// (src/server/request-limits.ts) must agree, so both import this constant.
export const MAX_MEDIA_BLOB_BYTES = 10 * 1024 * 1024;

// Shared profile avatar limit for space profile uploads and the Bluesky avatar
// proxy (both bound bytes read from remote PDSes).
export const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
