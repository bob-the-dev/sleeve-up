---
name: sleeve-up
description: Use when planning, building, or reviewing Sleeve Up, a landscape, phone-in-the-middle-of-the-table Commander life counter with pregame discussion, turn tracking, and a postgame life-change play-by-play.
---

# Sleeve Up

Use the following project references as relevant to the task:

- [Product](product.md): user journey, scope, and acceptance criteria.
- [Technology](tech.md): proposed stack, architecture, and initial implementation steps.
- [Design](design.md): visual and interaction guidance.

## Keep the specs in sync (always)

Every request or decision from the user must end up in these references in the same change as the code, never later:

- What and why (user journey, rules, acceptance criteria) goes in [product.md](product.md); look and interaction (layout, sizes, colors, motion, wording) in [design.md](design.md); how (modules, state shape, algorithms, constants, verification) in [tech.md](tech.md). Update the user-facing README when behavior changes.
- Record answers to clarifying questions and corrections ("no, always at the top") as the rule itself, replacing the old wording rather than appending to it. Remove open decisions once they are settled, and fix any wording the change makes stale.
- Before finishing, re-read the user's recent requests and check each one against the references.

Keep the first release focused on life totals and the pregame flow. Treat proposals and open decisions in the references as such rather than as already implemented functionality.
