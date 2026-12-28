# Iteration 07 — card scale, rail insets, and lowered stack

Palette colors are intentionally unchanged.

- Story card width: 306px → 314px in the 390px study.
- Shared horizontal inset: 42px → 38px (`calc(100% - 76px)`).
- Card radius: 27px dark / 28px light.
- Center stack moves down 4px total: identity/status padding 23px → 27px, while card’s local gap 22px → 18px. The brand/status/card/meta/indicator relationship moves as one group, without dropping the card an extra amount.
- Author plate bottom: 14px → 10px.
- Dock bottom margin: 18px → 22px, producing 4px more clearance from the phone edge.
- Sunfade uses the same 314px rail, radii, group offset and dock spacing.

The brand block, status row, metadata row and indicator now align to the larger card edge instead of the old 42px mobile inset.
