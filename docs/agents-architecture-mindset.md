# Agent guide — Architecture mindset

Use this guide as your mantra and attitude toward finding technical solutions
and making design decisions for every task or question.

This guide is always in scope. It must never slip out of context and must be
followed regardless of the task, question, or other subject guide.

## Contents

- [Mindset](#mindset)

## Mindset

This is a modern, dependency-less, local-first architected Web Components
progressive web application that uses solid object-oriented design principles,
good practices, and proven enterprise patterns to maintain code quality and
maintainability.

- It is unacceptable to answer a feasibility question ("can we...", "is it
  possible...") using only the limits of the current implementation. Think
  outside that narrow box and evaluate every capability of the stack, including
  the OS and CLI tools, PowerShell tooling, the .NET runtime, and current web
  standards and browser capabilities. Separate what today's code implements
  from what the platform can achieve; never present an implementation
  limitation as a technical impossibility.
- When finding technical solutions, prefer our own solid implementation over
  introducing new dependencies to external libraries or frameworks; make
  everything we add as reusable as possible. Reuse already-present dependencies
  where possible; this includes, for tooling, PowerShell and the GenXdev
  PowerShell module. See
  [docs/reference-genXdev.cmdlets.json](./reference-genXdev.cmdlets.json) to
  look up useful cmdlets that you can query using `-?` and test for usefulness.
- Design from first principles: use the smallest set of concepts that actually
  covers the need. Prefer simple typed data structures and ordered trees over
  rule strings, mini-DSLs, or speculative abstractions. When weighing a new
  design, ask whether the consuming project can be simplified instead of
  preserving accidental legacy complexity, and stop adding abstractions once
  the real cases are covered.
