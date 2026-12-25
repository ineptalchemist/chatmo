# Open questions

Status: open. (Settled items moved to [decisions.md](decisions.md).)

## Q10 - How far should the trust model expand?

Update (2026-12-25): D33 moves native clients to device-held public OAuth
clients and a thin server, reducing server-held authority for native users;
the web app stays on the BFF for now. Items 1-3 remain open.

v1 is community trust: a friend runs the server, members are invited, everyone
trusts everyone. Candidate stronger models, roughly in order of cost:

1. **Self-hosted PDS/space host** - the community runs its own infrastructure,
   so no third party's PDS sees the data. Costs: a server, backups, a domain.
2. **Group host with recovery keys** - collective control of the authority DID
   instead of one key holder (Atmosphere Groups "stewards").
3. **App-level encryption** - deferred for v1 by D16: v1 uses Spaces access
   control plus the allowlist and trusts the space host and PDS (members-only,
   not confidential). The architecture constraint still holds: keep payloads
   opaque so a space can opt into encryption later without a rewrite (D11,
   implemented in D14; outline in D14, revisit triggers in D16). Still
   undecided for that later work: member key sharing and rotation, recovery,
   and browser-side decryption. Decide them before implementing encryption.
4. **Per-member data minimization** - members' PDSes hold their plaintext by
   design; only self-hosting or encryption changes that.

Decide: which of 1, 2 and 4 are v1 constraints on the architecture, and which
are later.
