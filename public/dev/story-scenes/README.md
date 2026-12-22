# Story scene preview fixtures

Dev fixture art only — never production story content.

`dusk.png`, `sea.png` and `garden.png` are copied unmodified from the
`yapchat-design` repository's `design/assets/story-scenes/` directory
(306×480 Penpot exports with 26px corner radius). They were created as
original artwork in that repository's Penpot file with no external image
assets, and stand in for member photos only in the deterministic `/dev/stories`
preview.

Live story cards show member-uploaded images through the BFF blob route
(`/media/<repo>/<cid>`), never these files.
