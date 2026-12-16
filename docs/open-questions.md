# Open questions

Status: open. (Settled items moved to [decisions.md](decisions.md).)

## Q9a - Client framework: Astro or SvelteKit?

Both can host a confidential (server-side) OAuth client. The OAuth work is
library-level (`@atproto/oauth-client-node` is framework-agnostic), so the choice
is about the rest of the app: routing, server endpoints, component model, and
ecosystem examples (SvelteKit: group-host console, Grain, pdsls).

Decide with a spike: sign-in + space credential exchange in each.

## Q10 - How far should the trust model expand?

v1 is community trust: a friend runs the server, members are invited, everyone
trusts everyone. Candidate stronger models, roughly in order of cost:

1. **Self-hosted PDS/space host** - the community runs its own infrastructure,
   so no third party's PDS sees the data. Costs: a server, backups, a domain.
2. **Group host with recovery keys** - collective control of the authority DID
   instead of one key holder (Atmosphere Groups "stewards").
3. **App-level encryption** - space records are not E2EE; an app could encrypt
   payloads so even the host cannot read them. Costs: key distribution to
   members, no server-side search/moderation.
4. **Per-member data minimization** - members' PDSes hold their plaintext by
   design; only self-hosting or encryption changes that.

Decide: which of these is a v1 constraint on the architecture (e.g. keep
payloads opaque), and which are later.
