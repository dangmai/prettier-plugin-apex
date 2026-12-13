# 2. Align assignment, binary-ish, member-chain and ternary layout with Prettier core

Date: 2026-12-14

## Status

Accepted. Implemented on branch `assignment-overhaul`. The original 2025 WIP is
kept on `assignment-overhaul-old` for reference.

## Context

The plugin grew its own heuristics for where to break assignments, binary-ish
expressions (`+`, `&&`, `??`, ...), method/member chains and ternaries. They
were added one issue at a time and interact poorly, which produces a steady
stream of reports about odd breaks, e.g. #319, #573, #1740, #1762, #2366, #435,
and #1951.

Prettier core has solved the same problems for JavaScript and TypeScript, with
years of tuning and a large fixture suite behind it. Apex's expression grammar
is close enough to JS that most of those decisions translate directly.

## Decision

Follow Prettier core's default behavior, as of commit
[`f283d7f`](https://github.com/prettier/prettier/tree/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/src/language-js/print)
(`src/language-js/print/`), for:

- **Assignments** (`=`, compound operators, variable declarations, and
  name-value pairs in `new SObject(Name = ...)`): Prettier's `chooseLayout`
  layouts (`chain`, `chain-tail`, `break-after-operator`,
  `never-break-after-operator`, `fluid`, `only-left`), including the
  "poorly breakable call chain" rule and `hasShortKey` for name-value pairs.
  Operators stay at the end of the line.
- **Binary-ish expressions**, with `??` treated as binary-ish: same-precedence
  flattening, indentation decided by the parent context, and clarifying
  parentheses when operators of different precedence mix (`(a && b) || c`).
  Apex puts equality and relational operators in one precedence tier, unlike
  JS (checked against jorje), so `a == b < c` prints as `(a == b) < c`.
- **Return values**: a binary-ish value that breaks goes inside parentheses,
  as in Prettier's `return (\n  a &&\n  b\n);`.
- **Member chains**: a port of `member-chain.js`, including the capitalized
  "factory" head heuristic and the group-count cutoff. Apex is
  case-insensitive, but we keep Prettier's capitalization rule since
  conventionally formatted Apex capitalizes class names. One constraint is
  Apex's: jorje folds consecutive names (`Schema.SObjectType.Account.getX`)
  into one node, and the Salesforce compiler rejects line breaks between them
  (#69). jorje only splits names into separate nodes where the source had
  whitespace between them, so breaks only go there or after a call or index.
  In practice the head of a chain keeps its first call
  (`Schema.getGlobalDescribe()`), and the factory heuristic mostly decides the
  group-count cutoff.
- **Ternaries**: Prettier's default style, not `experimentalTernaries`.
- **Multiple declarators**: one per line when any of them has an initializer.
- **Last-argument expansion** for call arguments.

Upstream fixtures are ported to Apex as test cases, with a comment pointing at
the upstream fixture each one came from.

### Apex-specific departures

1. **SOQL/SOSL-headed expressions hug the opening bracket.** When an
   expression starts with a query (directly, or as the left operand of a
   binary expression, a ternary condition, an array index or the head of a
   member chain) and the statement doesn't fit on one line, `[` stays on the
   line of whatever precedes it (`=`, `switch on`, `(`) and the query breaks
   inside the brackets. What follows `]` stays attached to it:

   ```apex
   Boolean hasFoo = [
     SELECT Id
     FROM Something__c
     WHERE Account__c = :accountId
   ].size() > 0;
   ```

   Prettier would break after `=` for a binary or ternary right side, and only
   hug a bare literal (its `fluid` layout). A query block reads more like a
   function body than a data literal, and breaking before `[` wastes a line and
   an indent level, so we hug in every case. We considered hugging only when the
   query couldn't fit on the next line either, but Prettier's doc printer can't
   express that: it only measures up to the next possible line break. The
   statement is printed on one line if it fits, and otherwise the query is
   broken open, even if the query alone would fit, so the break never lands on
   an operator after `]`.

2. **Collection initializers act like JS array/object literals**, with a guard.
   Non-empty `new List/Set/Map<...>{...}` initializers are huggable last call
   arguments and, after `??`, `||` or `&&`, are kept on the operator's line, but
   only when the `new Type<...>{` head fits there. Unlike JS's one-character
   `{`, an Apex initializer head can be long and type arguments can't break, so
   an unconditional hug could overflow. If the head doesn't fit, the line breaks
   after the operator as for any other operand.

3. **SOQL/SOSL are huggable last call arguments**, like array literals in JS.

Requests in some issues that conflict with Prettier core (operator at the start
of the continuation line in #1762 and #2366, `]` and `.size()` on separate
lines in #573 and #1951, breaking plain property access in #319) are resolved
in Prettier's favor.

## Consequences

- Almost every Apex codebase will see formatting changes, so this ships in a
  major release with no opt-out option.
- Future layout questions default to "what does Prettier do for the JS
  equivalent", which keeps decisions consistent and cheap to make.
- Formatting inside SOQL/SOSL queries is unchanged.
