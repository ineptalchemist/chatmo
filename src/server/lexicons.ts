// Yapchat's own space type and records, declared with the `l` builder from
// @atproto/lex. These become Lexicon JSON documents once the domain is chosen.
import { l } from '@atproto/lex';

export const post = l.record('tid', 'com.yapchat.post', l.object({
  text: l.string({ maxLength: 3000 }),
  createdAt: l.string({ format: 'datetime' }),
}));

export const story = l.record('tid', 'com.yapchat.story', l.object({
  image: l.blob({ accept: ['image/jpeg', 'image/png', 'image/webp'], maxSize: 10_485_760 }),
  text: l.optional(l.string({ maxLength: 2000 })),
  createdAt: l.string({ format: 'datetime' }),
  expiresAt: l.string({ format: 'datetime' }),
}));

export const member = l.record('any', 'com.yapchat.member', l.object({
  subject: l.string({ format: 'did' }),
  role: l.string(),
  addedAt: l.string({ format: 'datetime' }),
}));

export const communitySpace = l.space('literal:self', 'com.yapchat.community', [post, story, member]);
