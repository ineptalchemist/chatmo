# Interactive demo iteration 03 — shadow bleed + two-stop action

- Fixes the story-card shadow clipping at the rail's south edge by reserving 10px top and 32px bottom shadow bleed inside the horizontal overflow container, with offsetting margins so surrounding geometry stays fixed.
- Restores the intended 350×549 card at a full-width 390px mobile shell and keeps the 306/480 aspect ratio as the shell scales down.
- Replaces generic black/gray elevations with palette-owned shadows: plum for Pearl and oxidized teal/umber for Sunfade, with separate light/dark strengths for card, shell, dock and controls.
- Uses exactly two colors in the centre action gradient: Pearl rose → iris; Sunfade apricot → cherry. Scene haze remains independent from action colors.
- Anchors the action halo to its button with an isolated positioning context, so the ring and drop shadow read as one control.
- Leaves the seven-story carousel, native scrolling, persistence, lower dock clearance and prior astral scenes unchanged.

Verification: 4 palette controls, 7 stories, 350px / 549px card at 390px, 32px bottom shadow bleed, no page overflow, no carousel-induced vertical page movement, working prev/indicator navigation, palette persistence, exactly two gradient stops, no remote assets, valid JS and balanced CSS braces. Browser-reviewed in all four palettes plus the 390px mobile shell.
