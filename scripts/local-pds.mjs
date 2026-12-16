// Starts a local PDS + PLC directory (in-memory, no database) and creates a
// test account, then stays up. Development fixtures only - never production.
// The PDS must be pointed at the local PLC (didPlcUrl), or it registers the
// account in the production plc.directory.
import { TestPds, TestPlc } from '@atproto/dev-env';

const plc = await TestPlc.create({});
const pds = await TestPds.create({ didPlcUrl: plc.url, serviceHandleDomains: ['.test'] });
const agent = pds.getAgent();
const account = await agent.api.com.atproto.server.createAccount({
  email: 'alice@yapchat.test',
  handle: 'alice.test',
  password: 'hunter2hunter2',
});
console.log(JSON.stringify({ plc: plc.url, pds: pds.url, handle: account.data.handle, did: account.data.did }));

const stop = async () => { await pds.close(); await plc.close(); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
