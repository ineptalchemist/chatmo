# Checkpoint 17 — swipe carousel + underlay chat

Immutable copy after expanded stories gained gesture and desktop-input compatibility.

This pass contains:

- touch/pen left-right swipes with axis locking, velocity, thresholds and endpoint resistance
- upward touch/pen reveal and downward dismissal for a chat tray physically underneath the image
- laptop touchpad horizontal wheel navigation and vertical chat reveal/dismiss
- Shift+wheel support for conventional mouse wheels
- wheel inertia lockout, delta-mode normalization and pinch-zoom opt-out
- native chat-list scrolling and keyboard access without accidental chat dismissal
- mouse click-drag intentionally disabled; arrows, dots, keyboard and wiring events remain available
- FLIP-style viewer open/close and reduced-motion behavior preserved

Verified at 320×844, 390×844, 720×900 and 1440×900, including touch, mouse/touchpad, chat focus, comments submission events, inertia suppression and reduced motion.
