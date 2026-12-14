// Node-level heuristics ported from Prettier core's JS printer
// (src/language-js/print/{assignment,binaryish,member-chain,call-arguments}.js
// and their utilities). They only inspect the AST; the doc building lives in
// printer.ts. See adr/0002-align-expression-layout-with-prettier-core.md.
// Links to Prettier's source are pinned to commit f283d7f33a8b, so they can be
// compared with Prettier's current main to pick up upstream changes.
import type { AstPath } from "prettier";

import type * as jorje from "../vendor/apex-ast-serializer/typings/jorje.d.js";
import { APEX_TYPES, BINARY, BOOLEAN } from "./constants.js";
import {
  asConcrete,
  asEnriched,
  type EnrichedApexNode,
} from "./jorje-nodes.js";

export type BinaryishNode =
  jorje.BinaryExpr | jorje.BooleanExpr | jorje.NullCoalescingExpr;

export function isBinaryish(
  node: { "@class": string } | null | undefined,
): node is BinaryishNode {
  return (
    node != null &&
    (node["@class"] === APEX_TYPES.BOOLEAN_EXPRESSION ||
      node["@class"] === APEX_TYPES.BINARY_EXPRESSION ||
      node["@class"] === APEX_TYPES.NULL_COALESCING_EXPRESSION)
  );
}

export function getOperator(node: BinaryishNode): string {
  if (node["@class"] === APEX_TYPES.NULL_COALESCING_EXPRESSION) {
    return "??";
  }
  if (node.op["@class"] === APEX_TYPES.BOOLEAN_OPERATOR) {
    return BOOLEAN[(node as jorje.BooleanExpr).op.$];
  }
  return BINARY[(node as jorje.BinaryExpr).op.$];
}

const LOGICAL_OPERATORS = new Set(["&&", "||", "??"]);

/**
 * JS distinguishes `LogicalExpression` (`&&`, `||`, `??`) from
 * `BinaryExpression` (everything else). jorje splits operators differently
 * (comparisons are `BooleanExpr`), so we derive the JS kind from the operator.
 */
export function getBinaryishKind(
  node: { "@class": string } | null | undefined,
): string | undefined {
  if (!isBinaryish(node)) {
    return node?.["@class"];
  }
  return LOGICAL_OPERATORS.has(getOperator(node)) ? "logical" : "binary";
}

/**
 * Apex binary-ish operator precedence, lowest first, as jorje parses it
 * (checked for every pair of operators). Used to flatten operands and add
 * clarifying parentheses, never to restructure the tree.
 */
const PRECEDENCE = new Map<string, number>();
[
  ["??"],
  ["||"],
  ["&&"],
  ["|"],
  ["^"],
  ["&"],
  // Unlike JS and Java, Apex gives equality and relational operators the same
  // precedence. For `a > b == c > d`, JS parses (a > b) == (c > d), but jorje
  // parses ((a > b) == c) > d. Clarifying parentheses make that visible.
  ["==", "===", "!=", "!==", "<>", "<", ">", "<=", ">="],
  [">>", "<<", ">>>"],
  ["+", "-"],
  ["*", "/", "%"],
].forEach((tier, i) => {
  for (const op of tier) {
    PRECEDENCE.set(op, i);
  }
});

export function getPrecedence(op: string): number {
  const precedence = PRECEDENCE.get(op);
  /* v8 ignore next 3 */
  if (precedence === undefined) {
    throw new Error(`Failed to get precedence for operator ${op}`);
  }
  return precedence;
}

const EQUALITY_OPERATORS = new Set(["==", "!=", "===", "!==", "<>"]);
const MULTIPLICATIVE_OPERATORS = new Set(["*", "/", "%"]);
const BITSHIFT_OPERATORS = new Set([">>", ">>>", "<<"]);

/**
 * Port of Prettier's `shouldFlatten`.
 * https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/src/language-js/utilities/should-flatten.js#L20
 */
export function shouldFlatten(parentOp: string, nodeOp: string): boolean {
  if (getPrecedence(nodeOp) !== getPrecedence(parentOp)) {
    return false;
  }
  // x == y == z --> (x == y) == z
  // Apex-specific: since equality and relational operators share a
  // precedence, mixing them is also kept apart, e.g. (a == b) < c.
  if (EQUALITY_OPERATORS.has(parentOp) || EQUALITY_OPERATORS.has(nodeOp)) {
    return false;
  }
  // x * y / z --> (x * y) / z
  if (
    nodeOp !== parentOp &&
    MULTIPLICATIVE_OPERATORS.has(nodeOp) &&
    MULTIPLICATIVE_OPERATORS.has(parentOp)
  ) {
    return false;
  }
  // x << y << z --> (x << y) << z
  if (BITSHIFT_OPERATORS.has(parentOp) && BITSHIFT_OPERATORS.has(nodeOp)) {
    return false;
  }
  // x < y > z --> (x < y) > z
  if (parentOp === ">" && nodeOp === "<") {
    return false;
  }
  return true;
}

const BITWISE_OPERATORS = new Set(["|", "^", "&", ">>", ">>>", "<<"]);

/**
 * Port of Prettier's needs-parentheses rules for a binary-ish child of a
 * binary-ish parent that has no parentheses in the source.
 * https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/src/language-js/parentheses/needs-parentheses.js#L257 Prettier adds
 * these to make precedence obvious, e.g. `(a && b) || c`. They only ever wrap
 * a subtree as jorje parsed it, so they never change evaluation order.
 */
export function needsClarifyingParentheses(
  parent: BinaryishNode,
  node: BinaryishNode,
): boolean {
  const parentOperator = getOperator(parent);
  const operator = getOperator(node);
  if (
    getBinaryishKind(parent) === "logical" &&
    getBinaryishKind(node) === "logical"
  ) {
    return parentOperator !== operator;
  }
  const precedence = getPrecedence(operator);
  const parentPrecedence = getPrecedence(parentOperator);
  if (parentPrecedence > precedence) {
    return true;
  }
  if (
    parentPrecedence === precedence &&
    !shouldFlatten(parentOperator, operator)
  ) {
    return true;
  }
  return BITWISE_OPERATORS.has(parentOperator);
}

function isNode(value: unknown): value is EnrichedApexNode {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    typeof (value as { "@class"?: unknown })["@class"] === "string"
  );
}

export interface Enclosing {
  /** The closest ancestor that is a real jorje node. */
  parent: EnrichedApexNode | null;
  /** The property of `parent` that leads to the child. */
  key: PropertyKey | null;
  /** The direct child of `parent` on the way down (the node itself, or the
   * outermost skipped `NestedExpr`). */
  child: unknown;
  /** How many ancestor jorje nodes up `parent` is. */
  depth: number;
}

/**
 * Find the enclosing jorje node of the node at `level` ancestors above the
 * current one, skipping arrays, jorje `Optional` wrappers (`{ value }`), and,
 * if `skipNested` is set, parentheses (`NestedExpr`). Parentheses are explicit
 * nodes in jorje but not in Prettier's ESTree, so most parent checks ported
 * from Prettier need to look through them.
 */
export function getEnclosing(
  path: AstPath,
  skipNested = true,
  level = 0,
): Enclosing {
  const { stack } = path;
  let i = stack.length - 1;
  let seen = 0;
  // Walk up to the requested ancestor first.
  while (seen < level && i >= 2) {
    i -= 2;
    if (isNode(stack[i])) {
      seen += 1;
    }
  }
  let child: unknown = stack[i];
  let depth = level;
  while (i >= 2) {
    const key = stack[i - 1] as PropertyKey;
    const container = stack[i - 2];
    if (!isNode(container)) {
      i -= 2;
      continue;
    }
    depth += 1;
    if (skipNested && container["@class"] === APEX_TYPES.NESTED_EXPRESSION) {
      child = container;
      i -= 2;
      continue;
    }
    return { parent: container, key, child, depth };
  }
  return { parent: null, key: null, child, depth };
}

/** Strip any number of parentheses around an expression. */
export function stripNested<T extends { "@class": string }>(
  node: T,
): { "@class": string } {
  let current: { "@class": string } = node;
  while (current["@class"] === APEX_TYPES.NESTED_EXPRESSION) {
    current = (current as unknown as jorje.NestedExpr).expr;
  }
  return current;
}

export function hasComments(node: unknown): boolean {
  return (
    isNode(node) && Array.isArray(node.comments) && node.comments.length > 0
  );
}

export function hasLeadingOwnLineComment(node: unknown): boolean {
  if (!isNode(node) || !Array.isArray(node.comments)) {
    return false;
  }
  return node.comments.some(
    (comment) =>
      comment.leading &&
      (comment.placement === "ownLine" ||
        (comment["@class"] === APEX_TYPES.BLOCK_COMMENT &&
          comment.value.includes("\n"))),
  );
}

export function hasTrailingLineComment(node: unknown): boolean {
  if (!isNode(node) || !Array.isArray(node.comments)) {
    return false;
  }
  return node.comments.some(
    (comment) =>
      comment.trailing &&
      (comment.placement === "endOfLine" ||
        comment["@class"] === APEX_TYPES.INLINE_COMMENT),
  );
}

function getLiteralType(node: { "@class": string }): string | undefined {
  if (node["@class"] !== APEX_TYPES.LITERAL_EXPRESSION) {
    return undefined;
  }
  return (node as jorje.ExprLiteralExpr).type.$;
}

export function isStringLiteral(node: { "@class": string }): boolean {
  return getLiteralType(node) === "STRING";
}

export function isNumericLiteral(node: { "@class": string }): boolean {
  const type = getLiteralType(node);
  return (
    type === "INTEGER" ||
    type === "LONG" ||
    type === "DOUBLE" ||
    type === "DECIMAL"
  );
}

export function isBooleanLiteral(node: { "@class": string }): boolean {
  const type = getLiteralType(node);
  return type === "TRUE" || type === "FALSE";
}

export function isLiteral(node: { "@class": string }): boolean {
  return getLiteralType(node) !== undefined;
}

export function isSoqlOrSosl(node: { "@class": string }): boolean {
  return (
    node["@class"] === APEX_TYPES.SOQL_EXPRESSION ||
    node["@class"] === APEX_TYPES.SOSL_EXPRESSION
  );
}

/**
 * Whether an expression starts with a SOQL/SOSL query, i.e. the query's `[`
 * is the first thing printed. Such expressions hug the `[` to whatever
 * precedes them (an Apex-specific departure from Prettier, see the ADR).
 */
export function isSoqlHeaded(node: { "@class": string }): boolean {
  if (isSoqlOrSosl(node)) {
    return true;
  }
  const concrete = asConcrete(node as jorje.Expr);
  switch (concrete["@class"]) {
    case APEX_TYPES.BOOLEAN_EXPRESSION:
    case APEX_TYPES.BINARY_EXPRESSION:
    case APEX_TYPES.NULL_COALESCING_EXPRESSION:
      return isSoqlHeaded(concrete.left);
    case APEX_TYPES.METHOD_CALL_EXPRESSION:
    case APEX_TYPES.VARIABLE_EXPRESSION:
      return (
        concrete.dottedExpr.value !== undefined &&
        isSoqlHeaded(concrete.dottedExpr.value)
      );
    case APEX_TYPES.ARRAY_EXPRESSION:
      return isSoqlHeaded(concrete.expr);
    case APEX_TYPES.TERNARY_EXPRESSION:
      return isSoqlHeaded(concrete.condition);
    default:
      return false;
  }
}

/**
 * Non-empty `new List/Set/Map<...>{...}` initializers. They play the role of
 * JS array/object literals for argument hugging and inline logical
 * expressions.
 */
export function isCollectionLiteral(node: { "@class": string }): boolean {
  if (node["@class"] !== APEX_TYPES.NEW_EXPRESSION) {
    return false;
  }
  const creator = asConcrete((node as jorje.NewExpr).creator);
  switch (creator["@class"]) {
    case APEX_TYPES.NEW_LIST_LITERAL:
    case APEX_TYPES.NEW_SET_LITERAL:
      return creator.values.length > 0;
    case APEX_TYPES.NEW_MAP_LITERAL:
      return creator.pairs.length > 0;
    default:
      return false;
  }
}

/**
 * Port of `shouldInlineLogicalExpression`.
 * https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/src/language-js/print/binaryish.js#L401
 */
export function shouldInlineLogicalExpression(node: {
  "@class": string;
}): boolean {
  if (!isBinaryish(node) || getBinaryishKind(node) !== "logical") {
    return false;
  }
  return isCollectionLiteral(node.right);
}

/**
 * Port of `isInlineLogicalExpression`.
 * https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/src/language-js/print/binaryish.js#L41
 */
export function isInlineLogicalExpression(node: { "@class": string }): boolean {
  if (!isBinaryish(node) || !shouldInlineLogicalExpression(node)) {
    return false;
  }
  if (
    isBinaryish(node.left) &&
    shouldFlatten(getOperator(node), getOperator(node.left))
  ) {
    return isInlineLogicalExpression(node.left);
  }
  return true;
}

/** A plain identifier: a `VariableExpr` with one name and nothing before it. */
export function getIdentifierName(node: {
  "@class": string;
}): string | undefined {
  if (node["@class"] !== APEX_TYPES.VARIABLE_EXPRESSION) {
    return undefined;
  }
  const variable = node as jorje.VariableExpr;
  if (variable.dottedExpr.value !== undefined || variable.names.length !== 1) {
    return undefined;
  }
  return variable.names[0]?.value;
}

function isThisOrSuper(node: { "@class": string }): boolean {
  return (
    node["@class"] === APEX_TYPES.THIS_VARIABLE_EXPRESSION ||
    node["@class"] === APEX_TYPES.SUPER_VARIABLE_EXPRESSION
  );
}

/**
 * Port of `isLoneShortArgument`.
 * https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/src/language-js/utilities/is-lone-short-argument.js#L19
 */
export function isLoneShortArgument(
  node: { "@class": string },
  printWidth: number,
  originalText: string,
): boolean {
  if (hasComments(node)) {
    return false;
  }
  const threshold = printWidth * 0.25;
  if (isThisOrSuper(node)) {
    return true;
  }
  const name = getIdentifierName(node);
  if (name !== undefined) {
    return name.length <= threshold;
  }
  if (isStringLiteral(node)) {
    const loc = (node as jorje.ExprLiteralExpr).loc;
    return originalText.slice(loc.startIndex, loc.endIndex).length <= threshold;
  }
  if (node["@class"] === APEX_TYPES.PREFIX_EXPRESSION) {
    return isLoneShortArgument(
      (node as jorje.PrefixExpr).expr,
      printWidth,
      originalText,
    );
  }
  if (node["@class"] === APEX_TYPES.METHOD_CALL_EXPRESSION) {
    const call = node as jorje.MethodCallExpr;
    if (
      call.dottedExpr.value === undefined &&
      call.names.length === 1 &&
      call.inputParameters.length === 0
    ) {
      return (call.names[0]?.value.length ?? 0) <= threshold - 2;
    }
    return false;
  }
  return isLiteral(node);
}

const SIMPLE_UNARY_OPERATORS = new Set([
  "POSITIVE",
  "NEGATIVE",
  "NOT",
  "BITWISE_COMPLEMENT",
]);

/**
 * Port of `isSimpleCallArgument`.
 * https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/src/language-js/utilities/is-simple-call-argument.js#L35
 */
export function isSimpleCallArgument(
  node: { "@class": string },
  depth = 2,
): boolean {
  if (depth <= 0) {
    return false;
  }
  const isChildSimple = (child: { "@class": string }) =>
    isSimpleCallArgument(child, depth - 1);
  if (isLiteral(node) || isThisOrSuper(node)) {
    return true;
  }
  const concrete = asConcrete(node as jorje.Expr);
  switch (concrete["@class"]) {
    case APEX_TYPES.VARIABLE_EXPRESSION:
      return (
        concrete.dottedExpr.value === undefined ||
        isSimpleCallArgument(concrete.dottedExpr.value, depth)
      );
    case APEX_TYPES.METHOD_CALL_EXPRESSION:
      if (
        concrete.dottedExpr.value !== undefined &&
        !isSimpleCallArgument(concrete.dottedExpr.value, depth)
      ) {
        return false;
      }
      return (
        concrete.inputParameters.length <= depth &&
        concrete.inputParameters.every(isChildSimple)
      );
    case APEX_TYPES.NEW_EXPRESSION: {
      const creator = asConcrete(concrete.creator);
      switch (creator["@class"]) {
        case APEX_TYPES.NEW_LIST_LITERAL:
        case APEX_TYPES.NEW_SET_LITERAL:
          return creator.values.every(isChildSimple);
        case APEX_TYPES.NEW_STANDARD:
          return (
            creator.inputParameters.length <= depth &&
            creator.inputParameters.every(isChildSimple)
          );
        default:
          return false;
      }
    }
    case APEX_TYPES.ARRAY_EXPRESSION:
      return (
        isSimpleCallArgument(concrete.expr, depth) &&
        isSimpleCallArgument(concrete.index, depth)
      );
    case APEX_TYPES.PREFIX_EXPRESSION:
      if (SIMPLE_UNARY_OPERATORS.has(concrete.op.$)) {
        return isSimpleCallArgument(concrete.expr, depth);
      }
      return isSimpleCallArgument(concrete.expr, depth);
    case APEX_TYPES.POSTFIX_EXPRESSION:
      return isSimpleCallArgument(concrete.expr, depth);
    default:
      return false;
  }
}

/**
 * Whether an argument can be hugged as the last argument of a call. Port of
 * `couldExpandArg`, with SOQL/SOSL and collection initializers standing in
 * for JS array/object literals.
 * https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/src/language-js/print/call-arguments.js#L213
 */
export function couldExpandArg(node: { "@class": string }): boolean {
  return isSoqlOrSosl(node) || isCollectionLiteral(node);
}

export function getArgumentKind(node: { "@class": string }): string {
  if (isSoqlOrSosl(node)) {
    return "query";
  }
  if (node["@class"] === APEX_TYPES.NEW_EXPRESSION) {
    return asConcrete((node as jorje.NewExpr).creator)["@class"];
  }
  return node["@class"];
}

export function shouldExpandLastArg(args: { "@class": string }[]): boolean {
  const lastArg = args[args.length - 1];
  if (lastArg === undefined) {
    return false;
  }
  const penultimateArg = args[args.length - 2];
  return (
    !hasComments(lastArg) &&
    couldExpandArg(lastArg) &&
    (penultimateArg === undefined ||
      getArgumentKind(penultimateArg) !== getArgumentKind(lastArg))
  );
}

export function isAssignmentLike(node: { "@class": string } | null): boolean {
  return (
    node !== null &&
    (node["@class"] === APEX_TYPES.ASSIGNMENT_EXPRESSION ||
      node["@class"] === APEX_TYPES.VARIABLE_DECLARATION ||
      node["@class"] === APEX_TYPES.NAME_VALUE_PARAMETER ||
      node["@class"] === APEX_TYPES.MAP_LITERAL_KEY_VALUE)
  );
}

/** Nodes that make up a member/call chain: `a.b`, `a.b()`, `a[0]`. */
export function isChainNode(
  node: { "@class": string } | null | undefined,
): boolean {
  return (
    node != null &&
    (node["@class"] === APEX_TYPES.VARIABLE_EXPRESSION ||
      node["@class"] === APEX_TYPES.METHOD_CALL_EXPRESSION ||
      node["@class"] === APEX_TYPES.ARRAY_EXPRESSION)
  );
}

export { asEnriched };
