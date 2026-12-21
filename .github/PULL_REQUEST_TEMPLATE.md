## What changed

<!-- one or two sentences -->

## Why

<!-- link the plan entry, doc, or issue this serves -->

## Checks

- [ ] Docs stay accurate (`docs/` is the current layer)
- [ ] `pnpm check` passes
- [ ] No secrets, credentials or tokens added
- [ ] Protocol facts carry a source link and date

## Verification

<!-- the commands you ran and their real results, not the expected ones -->

- `nix develop -c pnpm check`:
- `nix develop -c pnpm test` (and `pnpm e2e` when a browser flow changed):
- Property test finding? Note the failing seed and counterexample, or the regression test added.
