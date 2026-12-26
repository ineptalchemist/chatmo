// Fixed user-facing error copy (#67). Server logs keep the details; pages
// render only these strings, never an upstream exception message.
export const ERROR_COPY = {
  storyImageRequired: 'Pick an image first.',
  storyImageUnsupported: "That file isn't a JPEG, PNG or WebP image.",
  storyImageTooLarge: 'That image is too large. Keep it under 10 MB.',
  homeImageUnsupported: "That file isn't a JPEG, PNG or WebP image.",
  homeImageTooLarge: 'That image is too large. Keep it under 10 MB.',
  homeImageInvalid: "That image couldn't be read. Choose a JPEG, PNG or WebP image under 10 MB.",
  homeTooLarge: 'Your home has too much text — trim a few fields and try again.',
  homeSaveFailed: "Couldn't save your home. Try again.",
  homeResetFailed: "Couldn't reset your home. Try again.",
  homeLoadFailed: "Couldn't load your home. Refresh to try again.",
  homeSessionExpired: 'Your sign-in expired. Sign in again and retry.',
  profileAvatarUnsupported: "That file isn't a JPEG, PNG or WebP image.",
  profileAvatarTooLarge: 'That image is too large. Keep it under 2 MB.',
  profileAvatarInvalid:
    "That image couldn't be read. Choose a JPEG, PNG or WebP image under 2 MB.",
  profileSaveFailed: "Couldn't save your profile. Try again.",
  profileSessionExpired: 'Your sign-in expired. Sign in again and retry.',
  storyPostFailed: "Couldn't post your story. Try again.",
  commentFailed: "Couldn't add your comment. Try again.",
  storiesLoadFailed: "Couldn't load stories. Refresh to try again.",
  commentsLoadFailed: 'Some comments could not be loaded.',
  friendsLoadFailed: "Couldn't load your circle. Refresh to try again.",
  friendsActionFailed: "Couldn't save that change. Try again.",
  messagesLoadFailed: "Couldn't load your messages.",
  messagesPartialError: 'Some conversations could not be loaded.',
  threadPartialError: 'Some messages could not be loaded.',
  messageEmpty: 'write a message first.',
  messageTooLong: 'that message is too long — keep it under 1000 characters.',
  messageSendFailed: "Couldn't send your message. Try again.",
  messageDeleteFailed: "Couldn't delete that message. Try again.",
  messageActionFailed: "Couldn't save that change. Try again.",
  messagesNotFound: "that conversation isn't available.",
} as const;

// Known validation/state errors from the friend service map to fixed copy;
// everything else gets the generic action message.
const FRIENDS_ERROR_COPY: Record<string, string> = {
  'enter a valid handle or DID': 'enter a valid handle or DID.',
  'could not resolve that handle': "couldn't find that handle — check the spelling.",
  'cannot invite yourself': "you can't invite yourself.",
  'cannot accept your own invitation': "you can't accept your own invitation.",
  'invitation not found or already answered': 'that invitation is no longer available.',
  'invalid friend request': "that invite couldn't be sent. Check the handle or DID and try again.",
  'rate limit exceeded': "that's too many invite changes for now — try again later.",
  'not a mutual': 'that person is no longer in your circle.',
  'sign-in session unavailable': 'your sign-in expired. Sign in again and retry.',
};

export function storyUploadErrorMessage(error: unknown): string {
  const code =
    error && typeof error === 'object' ? (error as { code?: unknown }).code : undefined;
  if (code === 'required') return ERROR_COPY.storyImageRequired;
  if (code === 'unsupported') return ERROR_COPY.storyImageUnsupported;
  if (code === 'too-large') return ERROR_COPY.storyImageTooLarge;
  return ERROR_COPY.storyPostFailed;
}

export function friendsActionErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  return FRIENDS_ERROR_COPY[message] ?? ERROR_COPY.friendsActionFailed;
}

// Fixed copy for the direct-message thread actions/reads (D39). Known service
// errors keep their friendly copy; anything else gets the caller's fallback.
const MESSAGE_ERROR_COPY: Record<string, string> = {
  'not a mutual': 'that person is no longer in your circle.',
  'sign-in session unavailable': 'your sign-in expired. Sign in again and retry.',
};

export function directMessageErrorMessage(
  error: unknown,
  fallback: string = ERROR_COPY.messageSendFailed,
): string {
  const message = error instanceof Error ? error.message : '';
  return MESSAGE_ERROR_COPY[message] ?? fallback;
}

export function logServerError(context: string, error: unknown): void {
  console.error(`chatmo: ${context}:`, error);
}
