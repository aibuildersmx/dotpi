---
name: systematic-debugging
description: Use when encountering any bug, test failure, or unexpected behavior — before proposing fixes
---

# Systematic Debugging

**Iron Law:** NO FIXES WITHOUT ROOT CAUSE INVESTIGATION FIRST.

If you haven't completed Phase 1, you cannot propose fixes. Random fixes waste time and create new bugs.

## Phase 1: Root Cause Investigation

1. **Read error messages carefully** — don't skip stack traces, note line numbers and error codes
2. **Reproduce consistently** — exact steps, every time. Not reproducible? Gather more data, don't guess
3. **Check recent changes** — git diff, recent commits, new deps, config changes
4. **Gather evidence in multi-component systems** — log what enters/exits each component boundary, run once to see WHERE it breaks
5. **Trace data flow** — where does the bad value originate? Keep tracing up until you find the source. Fix at source, not at symptom

## Phase 2: Pattern Analysis

1. Find working examples of similar code in the same codebase
2. Compare working vs broken — list every difference, however small
3. Understand all dependencies and assumptions

## Phase 3: Hypothesis and Testing

1. Form a single, specific hypothesis: "X is the root cause because Y"
2. Make the SMALLEST possible change to test it — one variable at a time
3. Didn't work? Form NEW hypothesis. Don't stack fixes

## Phase 4: Implementation

1. Write a failing test that reproduces the bug
2. Implement a single fix addressing the root cause
3. Verify: test passes, no other tests broken
4. **If 3+ fixes failed:** STOP. Question the architecture. Discuss with the user before attempting more

## Red Flags — STOP and return to Phase 1

- "Quick fix for now, investigate later"
- "Just try changing X and see"
- "It's probably X, let me fix that"
- "I don't fully understand but this might work"
- Proposing solutions before tracing data flow
- Each fix reveals a new problem in a different place
