// Shared media size limit: upload validation (src/server/space-view.ts) and the
// standalone adapter's request body cap (src/server/request-limits.ts) must
// agree, so both import this constant.
export const MAX_MEDIA_BLOB_BYTES = 10 * 1024 * 1024;
