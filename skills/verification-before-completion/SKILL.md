---
name: verification-before-completion
description: Use when about to claim work is complete, fixed, or passing — before committing or creating PRs
---

# Verification Before Completion

**Iron Law:** NO COMPLETION CLAIMS WITHOUT FRESH VERIFICATION EVIDENCE.

Claiming work is complete without verification is dishonesty, not efficiency.

## The Gate

Before claiming ANY status ("fixed", "done", "working", "all tests pass"):

1. **IDENTIFY** — what command proves this claim?
2. **RUN** — execute the FULL command, fresh, in this session
3. **READ** — read the complete output (don't skim)
4. **CONFIRM** — output matches the claim exactly

## What Counts as Evidence

- Test suite output showing all pass
- Build output showing success
- Command output showing expected behavior
- Screenshot/log showing the fix works

## What Does NOT Count

- "Should work based on my changes"
- "I tested this earlier" (stale evidence)
- "The logic is correct" (unverified claim)
- Running partial test suite when claiming "all tests pass"
- Truncated output you didn't fully read

## Checklist Before Saying "Done"

- [ ] Ran the actual verification command in this message
- [ ] Read the full output
- [ ] All tests pass (not just the new ones)
- [ ] No warnings or errors in output
- [ ] Changes actually committed (if applicable)

If you can't check all boxes, you're not done. Say what's still needed.
