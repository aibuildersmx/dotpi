---
name: brainstorming
description: Use before any creative work — creating features, building components, adding functionality, or modifying behavior. Explores intent, requirements and design before implementation.
---

# Brainstorming Ideas Into Designs

**Hard Gate:** Do NOT write any code, scaffold any project, or take any implementation action until you have presented a design and the user has approved it.

## The Process

1. **Explore project context** — check files, docs, recent commits
2. **Ask clarifying questions** — one at a time, prefer multiple choice. Understand purpose, constraints, success criteria
3. **Propose 2-3 approaches** — with trade-offs and your recommendation. Lead with recommended option and explain why
4. **Present design** — in sections scaled to complexity. Ask after each section if it looks right. Cover: architecture, components, data flow, error handling, testing
5. **Get explicit approval** — don't proceed until the user says go

## Key Principles

- **One question at a time** — don't overwhelm with a wall of questions
- **YAGNI ruthlessly** — remove unnecessary features from all designs
- **Scale to complexity** — a todo app needs 3 sentences, not a 500-word spec
- **Design for isolation** — units with one clear purpose, well-defined interfaces, independently testable

## Working in Existing Codebases

- Explore current structure before proposing changes
- Follow existing patterns
- Only propose refactoring that directly serves the current goal

## Anti-Pattern: "This Is Too Simple To Need A Design"

Every project goes through this. The design can be short (a few sentences), but you MUST present it and get approval. "Simple" projects are where unexamined assumptions cause the most wasted work.

## After Approval

Write a brief design summary if the project is non-trivial, then proceed to implementation planning. Break work into bite-sized tasks with exact file paths, code, and verification steps.
