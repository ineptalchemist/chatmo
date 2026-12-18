// Starts a local PDS + PLC directory (in-memory, no database) and creates the
// test accounts used by the dev environment and the seed script, then stays
// up. Development fixtures only - never production.
// The PDS must be pointed at the local PLC (didPlcUrl), or it registers the
// account in the production plc.directory.
import { TestPds, TestPlc } from '@atproto/dev-env';

const PASSWORD = 'hunter2hunter2';
const HANDLES = ['alice', 'bob', 'carol', 'dave'];

const plc = await TestPlc.create({});
const pds = await TestPds.create({ didPlcUrl: plc.url, serviceHandleDomains: ['.test'] });
const agent = pds.getAgent();
const members = [];
for (const name of HANDLES) {
  const account = await agent.api.com.atproto.server.createAccount({
    email: `${name}@yapchat.test`,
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
