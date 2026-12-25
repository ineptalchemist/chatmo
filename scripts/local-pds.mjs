// Starts a local PDS + PLC directory (in-memory, no database) and creates the
// test accounts used by the dev environment and the seed script, then stays
// up. Development fixtures only - never production.
// The PDS must be pointed at the local PLC (didPlcUrl), or it registers the
// account in the production plc.directory.
import { readdirSync, readFileSync } from 'node:fs';
import { TestPds, TestPlc } from '@atproto/dev-env';

const PASSWORD = 'hunter2hunter2';
const HANDLES = ['alice', 'bob', 'carol', 'dave'];
const LEX_AUTHORITY = { handle: 'lex-authority.test', email: 'lex-authority@chatmo.test' };

const plc = await TestPlc.create({});
const pds = await TestPds.create({ didPlcUrl: plc.url, serviceHandleDomains: ['.test'] });
const agent = pds.getAgent();
const members = [];

// OAuth tokens expand bare named space grants (space:space.chatmo.community)
// from the published declaration. The offline fixture serves the repo's
// lexicons from a local authority account so e2e/dev never need chatmo.space
// DNS or network access.
const lexAccount = await agent.api.com.atproto.server.createAccount({
  email: LEX_AUTHORITY.email,
  handle: LEX_AUTHORITY.handle,
  password: PASSWORD,
});
const lexDid = lexAccount.data.did;
pds.ctx.cfg.lexicon ??= {};
pds.ctx.cfg.lexicon.didAuthority = lexDid;
const lexAgent = pds.getAgent();
await lexAgent.login({ identifier: LEX_AUTHORITY.handle, password: PASSWORD });
const lexiconDir = new URL('../lexicons/space/chatmo/', import.meta.url);
for (const file of readdirSync(lexiconDir).filter((name) => name.endsWith('.json')).sort()) {
  const doc = JSON.parse(readFileSync(new URL(file, lexiconDir), 'utf8'));
  await lexAgent.com.atproto.repo.createRecord({
    repo: lexDid,
    collection: 'com.atproto.lexicon.schema',
    rkey: doc.id,
    record: doc,
  });
}

for (const name of HANDLES) {
  const account = await agent.api.com.atproto.server.createAccount({
    email: `${name}@chatmo.test`,
    handle: `${name}.test`,
    password: PASSWORD,
  });
  members.push({ handle: account.data.handle, did: account.data.did, password: PASSWORD });
}
const alice = members[0];
// `did`, `handle` and `password` at the top level are alice's, kept for the
// e2e flow; `members` is the full list the seed script signs in as.
console.log(JSON.stringify({
  plc: plc.url,
  pds: pds.url,
  handle: alice.handle,
  did: alice.did,
  members,
}));

const stop = async () => { await pds.close(); await plc.close(); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
