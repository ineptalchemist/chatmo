# Open questions

Status: open. (Settled items moved to [decisions.md](decisions.md).)

## Q10 - How far should the trust model expand?

v1 is community trust: a friend runs the server, members are invited, everyone
trusts everyone. Candidate stronger models, roughly in order of cost:

1. **Self-hosted PDS/space host** - the community runs its own infrastructure,
   so no third party's PDS sees the data. Costs: a server, backups, a domain.
2. **Group host with recovery keys** - collective control of the authority DID
   instead of one key holder (Atmosphere Groups "stewards").
3. **App-level encryption** - partially settled. The v1 architecture constraint
   is decided: keep payloads opaque so a space can opt into encryption later
   without a rewrite (D11, implemented in the D14 record shapes). Encryption
   itself is deferred with an outline in D14; still undecided there:
   member key sharing and rotation, and browser-side vs server-side
   decryption. Decide both before implementing encryption.
4. **Per-member data minimization** - members' PDSes hold their plaintext by
   design; only self-hosting or encryption changes that.

Decide: which of 1, 2 and 4 are v1 constraints on the architecture, and which
are later.
