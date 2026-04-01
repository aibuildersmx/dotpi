---
name: test-driven-development
description: Use when implementing any feature or bugfix — before writing implementation code
---

# Test-Driven Development

**Iron Law:** NO PRODUCTION CODE WITHOUT A FAILING TEST FIRST.

Wrote code before the test? Delete it. Start over. No "reference", no "adapting" — delete means delete.

## Red-Green-Refactor

### RED — Write one failing test
- One behavior per test, clear name, real code (no mocks unless unavoidable)
- Run it. Confirm it fails for the right reason (feature missing, not typo)
- Test passes immediately? You're testing existing behavior. Fix the test.

### GREEN — Minimal code to pass
- Simplest code that makes the test green. Nothing more.
- Don't add features, refactor, or "improve" beyond what the test requires.
- Run tests. All green? Continue. Something broke? Fix now.

### REFACTOR — Clean up (tests stay green)
- Remove duplication, improve names, extract helpers
- No new behavior. Tests must stay green throughout.

### Repeat — Next failing test for next behavior

## When to Use

**Always:** new features, bug fixes, refactoring, behavior changes.

**Exceptions (ask user first):** throwaway prototypes, generated code, config files.

## Common Rationalizations (all wrong)

- "Too simple to test" → simple code breaks. Test takes 30 seconds.
- "I'll test after" → tests passing immediately prove nothing.
- "TDD slows me down" → TDD is faster than debugging. Always.
- "Need to explore first" → fine, but throw away exploration, then start with TDD.
- "Test is hard to write" → listen to the test. Hard to test = hard to use = bad design.

## Bug Fix Flow

1. Write failing test reproducing the bug
2. Watch it fail (confirms test catches the bug)
3. Write minimal fix
4. Watch it pass
5. Never fix bugs without a test
