import type { AstPath, Doc } from "prettier";
import * as prettier from "prettier";

import type * as jorje from "../vendor/apex-ast-serializer/typings/jorje.d.js";
import {
  getTrailingComments,
  hasPrettierIgnore,
  printComment,
  printDanglingComment,
} from "./comments.js";
import {
  APEX_TYPES,
  ASSIGNMENT,
  BINARY,
  BOOLEAN,
  DATA_CATEGORY,
  MODIFIER,
  ORDER,
  ORDER_NULL,
  POSTFIX,
  PREFIX,
  QUERY,
  QUERY_WHERE,
  TRIGGER_USAGE,
} from "./constants.js";
import {
  asConcrete,
  asEnriched,
  type Enriched,
  type EnrichedApexNode,
  type EnrichedIfBlock,
} from "./jorje-nodes.js";
import type { ApexParserOptions } from "./options.js";
import {
  type BinaryishNode,
  type Enclosing,
  getBinaryishKind,
  getEnclosing,
  getIdentifierName,
  getOperator,
  hasComments,
  hasLeadingOwnLineComment,
  hasTrailingLineComment,
  isAssignmentLike,
  isBinaryish,
  isBooleanLiteral,
  isChainNode,
  isInlineLogicalExpression,
  isLoneShortArgument,
  isNumericLiteral,
  isSimpleCallArgument,
  isSoqlHeaded,
  isSoqlOrSosl,
  isStringLiteral,
  needsClarifyingParentheses,
  shouldExpandLastArg,
  shouldFlatten,
  shouldInlineLogicalExpression,
  stripNested,
} from "./layout.js";
import { type AnnotatedComment, assertNever, getParentType } from "./util.js";

const docBuilders = prettier.doc.builders;
const {
  align,
  breakParent,
  conditionalGroup,
  dedent,
  group,
  hardline,
  ifBreak,
  indent,
  indentIfBreak,
  join,
  label,
  line,
  lineSuffixBoundary,
  softline,
} = docBuilders;
const docUtils = prettier.doc.utils;
const { canBreak, willBreak } = docUtils;

type PrintFn = (path: AstPath) => Doc;

/**
 * The parent of the current node. Prettier types `getParentNode()` as the same
 * `T` as the current path node, but the parent is a different node — so we view
 * it as the full enriched node union, which lets `@class` checks and discriminant
 * narrowing work. Returns null at the root.
 */
function getParentNode(path: AstPath, count = 0): EnrichedApexNode | null {
  return path.getParentNode(count) as EnrichedApexNode | null;
}

function indentConcat(docs: Doc[]): Doc {
  return indent(docs);
}

function groupConcat(docs: Doc[]): Doc {
  return group(docs);
}

function groupIndentConcat(docs: Doc[]): Doc {
  return group(indent(docs));
}

function pushIfExist(
  parts: Doc[],
  doc: Doc,
  postDocs?: Doc[] | null,
  preDocs?: Doc[] | null,
): Doc[] {
  if (doc) {
    if (preDocs) {
      parts.push(...preDocs);
    }
    parts.push(doc);
    if (postDocs) {
      parts.push(...postDocs);
    }
  }
  return parts;
}

const ESCAPE_REPLACEMENTS: Record<string, string> = {
  "\\": "\\\\",
  "\u0008": "\\b",
  "\t": "\\t",
  "\n": "\\n",
  "\f": "\\f",
  "\r": "\\r",
  "'": "\\'",
};
function escapeString(text: string): string {
  return text.replace(
    // biome-ignore lint/suspicious/noControlCharactersInRegex: We do want to escape this control character
    /[\\\u0008\t\n\f\r']/g,
    (character) => ESCAPE_REPLACEMENTS[character] as string,
  );
}

// ===== Return =====

function handleReturnStatement(
  path: AstPath<Enriched<jorje.ReturnStmnt>>,
  print: PrintFn,
): Doc {
  const node = path.node;
  const expr = node.expr.value;
  if (expr === undefined) {
    return ["return", ";"];
  }
  // Like Prettier, a binary-ish return value that breaks gets parentheses
  // for layout. Redundant source parentheses are dropped so they don't
  // double up; the AST comparison ignores them (see massageAstNode).
  // https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/src/language-js/print/return-statement.js#L16
  let keys = ["expr", "value"];
  let current: { "@class": string } = expr;
  while (
    current["@class"] === APEX_TYPES.NESTED_EXPRESSION &&
    !hasComments(current) &&
    isBinaryish(stripNested(current))
  ) {
    current = (current as jorje.NestedExpr).expr;
    keys = [...keys, "expr"];
  }
  const exprDoc: Doc = (path.call as (fn: PrintFn, ...names: string[]) => Doc)(
    print,
    ...keys,
  );
  // SOQL/SOSL-headed values hug `[` instead (see the ADR).
  if (isBinaryish(current) && !isSoqlHeaded(current)) {
    return [
      "return ",
      group([
        ifBreak("("),
        indent([softline, exprDoc]),
        softline,
        ifBreak(")"),
      ]),
      ";",
    ];
  }
  if (isSoqlHeaded(stripNested(current))) {
    const hugged = hugLeadingQuery("return ", exprDoc);
    if (hugged !== undefined) {
      return [hugged, ";"];
    }
  }
  return ["return ", exprDoc, ";"];
}

function handleTriggerUsage(path: AstPath): Doc {
  const node: jorje.TriggerDeclUnit["usages"][number] = path.getNode();
  return TRIGGER_USAGE[node.$];
}

// ===== Binary-ish expressions (port of Prettier's binaryish.js) =====
// https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/src/language-js/print/binaryish.js#L73

/** Operand lists of binary-ish nodes flattened into their parent. */
const binaryishParts = new WeakMap<object, Doc[]>();

function isFlattenedChild(
  node: BinaryishNode,
  parent: EnrichedApexNode | null,
  key: PropertyKey | null,
): boolean {
  return (
    isBinaryish(parent) &&
    key === "left" &&
    shouldFlatten(getOperator(parent), getOperator(node))
  );
}

/**
 * The jorje-node depth of the top of the flattened chain this node belongs
 * to (0 for the node itself), so every operand can share the top's context.
 */
function getBinaryishTopLevel(path: AstPath): number {
  let level = 0;
  let current = path.node as BinaryishNode;
  while (true) {
    const { parent, key, depth } = getEnclosing(path, false, level);
    if (!isFlattenedChild(current, parent, key)) {
      return level;
    }
    current = parent as unknown as BinaryishNode;
    level = depth;
  }
}

function isCallLike(node: { "@class": string } | null): boolean {
  switch (node?.["@class"]) {
    case APEX_TYPES.METHOD_CALL_EXPRESSION:
    case APEX_TYPES.NEW_STANDARD:
    case APEX_TYPES.NEW_KEY_VALUE:
    case APEX_TYPES.THIS_METHOD_CALL_EXPRESSION:
    case APEX_TYPES.SUPER_METHOD_CALL_EXPRESSION:
    case APEX_TYPES.JAVA_METHOD_CALL_EXPRESSION:
      return true;
    default:
      return false;
  }
}

function isInsideParenthesisContext(enclosing: Enclosing): boolean {
  const parentClass = enclosing.parent?.["@class"];
  return (
    (parentClass === APEX_TYPES.IF_BLOCK && enclosing.key === "expr") ||
    ((parentClass === APEX_TYPES.WHILE_LOOP ||
      parentClass === APEX_TYPES.DO_LOOP) &&
      enclosing.key === "condition")
  );
}

function handleBinaryishExpression(
  path: AstPath<Enriched<BinaryishNode>>,
  print: PrintFn,
): Doc {
  const doc = printBinaryishExpression(path, print);
  const { parent, key } = getEnclosing(path, false);
  if (
    isBinaryish(parent) &&
    (key === "left" || key === "right") &&
    !isFlattenedChild(path.node, parent, key) &&
    needsClarifyingParentheses(parent, path.node)
  ) {
    return ["(", doc, ")"];
  }
  return doc;
}

function printBinaryishExpression(
  path: AstPath<Enriched<BinaryishNode>>,
  print: PrintFn,
): Doc {
  const node = path.node;
  const operator = getOperator(node);
  const topLevel = getBinaryishTopLevel(path);
  const topEnclosing = getEnclosing(path, true, topLevel);
  const isInsideParenthesis = isInsideParenthesisContext(topEnclosing);

  // Left operand: either the flattened operand list of a same-precedence
  // child, or a single grouped operand.
  const leftDoc: Doc = path.call(print, "left");
  const leftParts = binaryishParts.get(node.left);
  const parts: Doc[] =
    leftParts !== undefined && leftDoc === leftParts
      ? [...leftParts]
      : [group(leftDoc)];

  // Right operand.
  const rightDoc: Doc = path.call(print, "right");
  let right: Doc;
  if (shouldInlineLogicalExpression(node)) {
    // Prettier keeps an array/object literal on the operator's line. An Apex
    // initializer head (`new Map<String, List<Id>>{`) can be long, so only
    // keep it there when the head fits (see the ADR).
    const groupId = Symbol("inline-logical");
    right = [
      operator,
      group(indent(line), { id: groupId }),
      indentIfBreak(rightDoc, { groupId }),
    ];
  } else {
    right = [operator, line, rightDoc];
  }

  const { parent, key } = getEnclosing(path);
  const nodeKind = getBinaryishKind(node);
  const shouldBreak = hasTrailingLineComment(node.left);
  const shouldGroup =
    shouldBreak ||
    (!(isInsideParenthesis && nodeKind === "logical") &&
      getBinaryishKind(parent) !== nodeKind &&
      getBinaryishKind(stripNested(node.left)) !== nodeKind &&
      getBinaryishKind(stripNested(node.right)) !== nodeKind);
  parts.push(" ", shouldGroup ? group(right, { shouldBreak }) : right);

  const direct = getEnclosing(path, false);
  if (isFlattenedChild(node, direct.parent, direct.key)) {
    binaryishParts.set(node, parts);
    return parts;
  }

  if (isInsideParenthesis) {
    return parts;
  }
  const parentClass = parent?.["@class"];
  // Break inside the parentheses of `(a || b).foo()`, `!(a || b)` etc.
  if (
    (key === "dottedExpr" && isChainNode(parent)) ||
    parentClass === APEX_TYPES.PREFIX_EXPRESSION ||
    parentClass === APEX_TYPES.CAST_EXPRESSION
  ) {
    return group([indent([softline, ...parts]), softline]);
  }
  let shouldNotIndent =
    (parentClass === APEX_TYPES.RETURN_STATEMENT && !isSoqlHeaded(node)) ||
    (parentClass === APEX_TYPES.FOR_C_STYLE_CONTROL && key === "condition");
  if (parentClass === APEX_TYPES.TERNARY_EXPRESSION && key === "condition") {
    const grandparent = getEnclosing(path, true, topEnclosing.depth).parent;
    shouldNotIndent =
      grandparent?.["@class"] !== APEX_TYPES.RETURN_STATEMENT &&
      !isCallLike(grandparent);
  }
  // Assignments indent their right side themselves (break-after-operator),
  // except when it hugs a SOQL/SOSL head (see the ADR), in which case the
  // chain needs its own indentation.
  const shouldIndentIfInlining =
    isAssignmentLike(parent) && !isSoqlHeaded(node);
  if (
    shouldNotIndent ||
    isInlineLogicalExpression(node) ||
    (!shouldInlineLogicalExpression(node) && shouldIndentIfInlining)
  ) {
    return group(parts);
  }
  const [head, ...rest] = parts;
  return group([head ?? "", indent(rest)]);
}

function handleAssignmentExpression(
  path: AstPath<Enriched<jorje.AssignmentExpr>>,
  print: PrintFn,
  options: ApexParserOptions,
): Doc {
  return printAssignment(
    path,
    options,
    path.call(print, "left"),
    [" ", path.call(print, "op")],
    path.node.right,
    () => path.call(print, "right"),
  );
}

const QUERY_LABEL = "apex-query";

/**
 * Copy `doc` with its first group broken. Prettier keeps a query's label
 * when it adds comments, so the group can be inside an array with them.
 */
function breakFirstGroup(doc: Doc): Doc | undefined {
  if (Array.isArray(doc)) {
    for (let i = 0; i < doc.length; i += 1) {
      const broken = breakFirstGroup(doc[i] as Doc);
      if (broken !== undefined) {
        const copy = [...doc];
        copy[i] = broken;
        return copy;
      }
    }
    return undefined;
  }
  if (typeof doc === "object" && doc.type === "group") {
    return { ...doc, break: true };
  }
  return undefined;
}

/**
 * Copy `doc` with its leading SOQL/SOSL query group broken, or return
 * undefined if it doesn't start with one.
 */
function breakLeadingQuery(doc: Doc): Doc | undefined {
  if (typeof doc === "string") {
    return undefined;
  }
  if (Array.isArray(doc)) {
    for (let i = 0; i < doc.length; i += 1) {
      const part = doc[i] as Doc;
      if (part === "" || (Array.isArray(part) && part.length === 0)) {
        continue;
      }
      const broken = breakLeadingQuery(part);
      if (broken === undefined) {
        return undefined;
      }
      const copy = [...doc];
      copy[i] = broken;
      return copy;
    }
    return undefined;
  }
  switch (doc.type) {
    case "label": {
      if (doc.label === QUERY_LABEL) {
        const broken = breakFirstGroup(doc.contents);
        return broken === undefined ? undefined : { ...doc, contents: broken };
      }
      const broken = breakLeadingQuery(doc.contents);
      return broken === undefined ? undefined : { ...doc, contents: broken };
    }
    case "group": {
      // A conditional group's states would go out of step with its contents.
      if (doc.expandedStates) {
        return undefined;
      }
      const broken = breakLeadingQuery(doc.contents);
      return broken === undefined ? undefined : { ...doc, contents: broken };
    }
    case "indent":
    case "align": {
      const broken = breakLeadingQuery(doc.contents);
      return broken === undefined ? undefined : { ...doc, contents: broken };
    }
    default:
      return undefined;
  }
}

/**
 * Apex-specific: print `prefix` followed by a SOQL/SOSL-headed value on one
 * line if it fits, and otherwise with the query hugged and broken open, e.g.
 * `Boolean b = [\n  SELECT ...\n].size() > 0;` (see the ADR).
 */
function hugLeadingQuery(prefix: Doc, valueDoc: Doc): Doc | undefined {
  const broken = breakLeadingQuery(valueDoc);
  if (broken === undefined) {
    return undefined;
  }
  // A conditional group stops breaks propagating, so pass them on.
  return [
    willBreak(valueDoc) ? breakParent : "",
    conditionalGroup([
      [prefix, valueDoc],
      [prefix, broken],
    ]),
  ];
}

// ===== Assignments (port of Prettier's assignment.js) =====
// https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/src/language-js/print/assignment.js

type AssignmentLayout =
  | "only-left"
  | "chain"
  | "chain-tail"
  | "break-after-operator"
  | "never-break-after-operator"
  | "fluid";

// https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/src/language-js/print/assignment.js#L361
function isPoorlyBreakableMemberOrCallChain(
  node: { "@class": string },
  options: ApexParserOptions,
  deep = false,
): boolean {
  const concrete = asConcrete(node as jorje.Expr);
  switch (concrete["@class"]) {
    case APEX_TYPES.METHOD_CALL_EXPRESSION: {
      if (isMemberChainNode(concrete)) {
        return false;
      }
      const args = concrete.inputParameters;
      const isPoorlyBreakableCall =
        args.length === 0 ||
        (args.length === 1 &&
          isLoneShortArgument(
            args[0] as jorje.Expr,
            options.printWidth,
            options.originalText,
          ));
      if (!isPoorlyBreakableCall) {
        return false;
      }
      return concrete.dottedExpr.value === undefined
        ? true
        : isPoorlyBreakableMemberOrCallChain(
            concrete.dottedExpr.value,
            options,
            true,
          );
    }
    case APEX_TYPES.VARIABLE_EXPRESSION:
      if (concrete.dottedExpr.value !== undefined) {
        return isPoorlyBreakableMemberOrCallChain(
          concrete.dottedExpr.value,
          options,
          true,
        );
      }
      // `a.b` is a member access on an identifier; a lone `a` only counts as
      // the root of a chain we came through.
      return concrete.names.length > 1 || deep;
    case APEX_TYPES.ARRAY_EXPRESSION:
      return isPoorlyBreakableMemberOrCallChain(concrete.expr, options, true);
    case APEX_TYPES.THIS_VARIABLE_EXPRESSION:
    case APEX_TYPES.SUPER_VARIABLE_EXPRESSION:
      return deep;
    default:
      return false;
  }
}

// https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/src/language-js/print/assignment.js#L201
function shouldBreakAfterOperator(
  rightNode: { "@class": string },
  options: ApexParserOptions,
  hasShortKey: boolean,
): boolean {
  const node = stripNested(rightNode);
  // Apex-specific: SOQL/SOSL-headed right sides hug `[` (see the ADR).
  if (isSoqlHeaded(node)) {
    return false;
  }
  if (isBinaryish(node) && !shouldInlineLogicalExpression(node)) {
    return true;
  }
  if (node["@class"] === APEX_TYPES.TERNARY_EXPRESSION) {
    const condition = stripNested((node as jorje.TernaryExpr).condition);
    return isBinaryish(condition) && !shouldInlineLogicalExpression(condition);
  }
  if (hasShortKey) {
    return false;
  }
  let current = node;
  while (current["@class"] === APEX_TYPES.PREFIX_EXPRESSION) {
    current = (current as jorje.PrefixExpr).expr;
  }
  return (
    isStringLiteral(current) ||
    isPoorlyBreakableMemberOrCallChain(current, options)
  );
}

/** The text of a doc made only of strings, or undefined. */
function getDocText(doc: Doc): string | undefined {
  if (typeof doc === "string") {
    return doc;
  }
  if (Array.isArray(doc)) {
    let text = "";
    for (const part of doc) {
      const partText = getDocText(part);
      if (partText === undefined) {
        return undefined;
      }
      text += partText;
    }
    return text;
  }
  return undefined;
}

// https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/src/language-js/print/assignment.js#L404
function isShortKey(keyDoc: Doc, options: ApexParserOptions): boolean {
  const text = getDocText(keyDoc);
  // With a short key, breaking after `=` moves the value left by fewer than
  // 3 columns, which isn't worth a line.
  return text !== undefined && text.length < options.tabWidth + 3;
}

// https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/src/language-js/print/assignment.js#L110
function chooseAssignmentLayout(
  path: AstPath,
  leftDoc: Doc,
  rightNode: { "@class": string } | undefined,
  options: ApexParserOptions,
): AssignmentLayout {
  if (rightNode === undefined) {
    return "only-left";
  }
  const node = path.node as EnrichedApexNode;
  const isTail = rightNode["@class"] !== APEX_TYPES.ASSIGNMENT_EXPRESSION;
  if (node["@class"] === APEX_TYPES.ASSIGNMENT_EXPRESSION) {
    const enclosing = getEnclosing(path);
    const parentClass = enclosing.parent?.["@class"];
    if (
      parentClass === APEX_TYPES.ASSIGNMENT_EXPRESSION ||
      parentClass === APEX_TYPES.VARIABLE_DECLARATION
    ) {
      const grandparentClass = getEnclosing(path, true, enclosing.depth)
        .parent?.["@class"];
      if (
        !isTail ||
        (grandparentClass !== APEX_TYPES.EXPRESSION_STATEMENT &&
          grandparentClass !== APEX_TYPES.VARIABLE_DECLARATIONS)
      ) {
        return isTail ? "chain-tail" : "chain";
      }
    }
  }
  const isHeadOfLongChain =
    !isTail &&
    (rightNode as jorje.AssignmentExpr).right["@class"] ===
      APEX_TYPES.ASSIGNMENT_EXPRESSION;
  if (isHeadOfLongChain || hasLeadingOwnLineComment(rightNode)) {
    return "break-after-operator";
  }
  const hasShortKey =
    (node["@class"] === APEX_TYPES.NAME_VALUE_PARAMETER ||
      node["@class"] === APEX_TYPES.MAP_LITERAL_KEY_VALUE) &&
    isShortKey(leftDoc, options);
  if (shouldBreakAfterOperator(rightNode, options, hasShortKey)) {
    return "break-after-operator";
  }
  if (
    !canBreak(leftDoc) &&
    (hasShortKey || isBooleanLiteral(rightNode) || isNumericLiteral(rightNode))
  ) {
    return "never-break-after-operator";
  }
  return "fluid";
}

/**
 * Port of Prettier's `printAssignment`, shared by assignment expressions,
 * https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/src/language-js/print/assignment.js#L40
 *
 * variable declarations, name-value pairs and map literal entries.
 * @param operator the operator with its leading space, e.g. ` =`.
 */
function printAssignment(
  path: AstPath,
  options: ApexParserOptions,
  leftDoc: Doc,
  operator: Doc,
  rightNode: { "@class": string } | undefined,
  printRight: () => Doc,
): Doc {
  const layout = chooseAssignmentLayout(path, leftDoc, rightNode, options);
  const rightDoc: Doc = rightNode ? printRight() : "";
  if (layout === "fluid" && rightNode && isSoqlHeaded(stripNested(rightNode))) {
    const hugged = hugLeadingQuery([group(leftDoc), operator, " "], rightDoc);
    if (hugged !== undefined) {
      return hugged;
    }
  }
  switch (layout) {
    case "break-after-operator":
      return group([group(leftDoc), operator, group(indent([line, rightDoc]))]);
    case "never-break-after-operator":
      return group([group(leftDoc), operator, " ", rightDoc]);
    case "fluid": {
      const groupId = Symbol("assignment");
      return group([
        group(leftDoc),
        operator,
        group(indent(line), { id: groupId }),
        lineSuffixBoundary,
        indentIfBreak(rightDoc, { groupId }),
      ]);
    }
    case "chain":
      return [group(leftDoc), operator, line, rightDoc];
    case "chain-tail":
      return [group(leftDoc), operator, indent([line, rightDoc])];
    case "only-left":
      return leftDoc;
  }
}

// ===== Call arguments (port of Prettier's call-arguments.js) =====
// https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/src/language-js/print/call-arguments.js#L56

function printCallArguments(
  path: AstPath,
  print: PrintFn,
  argsKey = "inputParameters",
): Doc {
  const args = (path.node as Record<string, unknown>)[argsKey] as jorje.Expr[];
  if (args.length === 0) {
    return "()";
  }
  const printed: Doc[] = path.map(print, argsKey);
  const lastIndex = printed.length - 1;
  const printedArguments: Doc[] = printed.map((doc, index) =>
    index === lastIndex ? doc : [doc, ",", line],
  );
  const allArgsBrokenOut = () =>
    group(["(", indent([line, ...printedArguments]), line, ")"], {
      shouldBreak: true,
    });

  if (shouldExpandLastArg(args)) {
    const headArgs = printedArguments.slice(0, -1);
    if (headArgs.some((doc) => willBreak(doc))) {
      return allArgsBrokenOut();
    }
    const lastArg = printed[lastIndex] as Doc;
    if (willBreak(lastArg)) {
      return [
        breakParent,
        conditionalGroup([
          ["(", ...headArgs, group(lastArg, { shouldBreak: true }), ")"],
          allArgsBrokenOut(),
        ]),
      ];
    }
    return conditionalGroup([
      ["(", ...headArgs, lastArg, ")"],
      ["(", ...headArgs, group(lastArg, { shouldBreak: true }), ")"],
      allArgsBrokenOut(),
    ]);
  }

  return group(["(", indent([softline, ...printedArguments]), softline, ")"], {
    shouldBreak: printedArguments.some((doc) => willBreak(doc)),
  });
}

// ===== Member chains (port of Prettier's member-chain.js and member.js) =====
// https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/src/language-js/print/member-chain.js#L54
// https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/src/language-js/print/member.js#L38

type ChainNode =
  | Enriched<jorje.VariableExpr>
  | Enriched<jorje.MethodCallExpr>
  | Enriched<jorje.ArrayExpr>;

/** Docs for the parts of one chain node, recorded while it is printed. */
interface ChainNodeDocs {
  /** `.a.b` (or `a.b` for a chain root): jorje's glued name list. */
  names?: Doc;
  /** `(args)` for a method call. */
  args?: Doc;
  /** `[index]` for an array expression. */
  index?: Doc;
}
const chainNodeDocs = new WeakMap<object, ChainNodeDocs>();
/** Printed docs of the non-chain expressions that chains start from. */
const chainRootDocs = new WeakMap<object, Doc>();

/**
 * One element of a linearized chain, mirroring Prettier's `printedNodes`.
 * jorje folds `a.b.c(1)` into one node with names [a, b, c], so each name is
 * its own Prettier-style member here. `glued` marks members that can't be
 * preceded by a line break: names inside one jorje node, and the first name
 * after `this`/`super` or a bare name list (#62, #98, #69).
 */
interface ChainElement {
  type: "root" | "member" | "call" | "index";
  doc: Doc;
  rootKind?: "identifier" | "this" | "soql" | "other";
  name?: string;
  glued?: boolean;
  numeric?: boolean;
  args?: jorje.Expr[];
  hasComment?: boolean;
  /** The element ends with a trailing comment, which ends its group. */
  hasTrailingComment?: boolean;
}

/**
 * What an inner chain node prints as: its parent prints the whole chain.
 * Prettier still wraps it in the node's comments, which the parent picks
 * back up (see splitChainComments).
 */
// A unique (empty) doc: Prettier wraps it in comments without copying it.
const CHAIN_PLACEHOLDER: Doc = [];

/**
 * Split the doc Prettier printed for an inner chain node into the comments
 * before and after it.
 */
function splitChainComments(
  printed: Doc | undefined,
): { leading: Doc; trailing: Doc } | undefined {
  if (printed === CHAIN_PLACEHOLDER) {
    return { leading: "", trailing: "" };
  }
  if (Array.isArray(printed)) {
    const index = printed.indexOf(CHAIN_PLACEHOLDER);
    if (index !== -1) {
      return {
        leading: printed.slice(0, index),
        trailing: printed.slice(index + 1),
      };
    }
  }
  return undefined;
}

function getChainChild(node: ChainNode): jorje.Expr | undefined {
  if (node["@class"] === APEX_TYPES.ARRAY_EXPRESSION) {
    return node.expr;
  }
  return node.dottedExpr.value;
}

function getRootKind(node: {
  "@class": string;
}): NonNullable<ChainElement["rootKind"]> {
  if (
    node["@class"] === APEX_TYPES.THIS_VARIABLE_EXPRESSION ||
    node["@class"] === APEX_TYPES.SUPER_VARIABLE_EXPRESSION
  ) {
    return "this";
  }
  return isSoqlOrSosl(node) ? "soql" : "other";
}

/**
 * Flatten a chain into Prettier-style elements. With `withDocs`, each element
 * carries the doc recorded while its node was printed; without, only the
 * structure is computed (for layout decisions made before printing).
 */
function linearizeChain(node: ChainNode, withDocs: boolean): ChainElement[] {
  const elements: ChainElement[] = [];
  const docs = withDocs ? chainNodeDocs.get(node) : undefined;
  const child = getChainChild(node);
  // Whether a line break may go before this node's first name.
  let canBreakBefore = true;
  if (child !== undefined) {
    const comments = withDocs
      ? splitChainComments(chainRootDocs.get(child))
      : { leading: "", trailing: "" };
    if (isChainNode(child) && comments !== undefined) {
      const start = elements.length;
      elements.push(...linearizeChain(child as ChainNode, withDocs));
      if (hasComments(child)) {
        const first = elements[start];
        const last = elements[elements.length - 1];
        if (first && last) {
          first.doc = [comments.leading, first.doc];
          last.doc = [last.doc, comments.trailing];
          first.hasComment = true;
          last.hasTrailingComment = true;
        }
      }
      // jorje only splits a name list into separate nodes where the source
      // already had whitespace, so a break there is known to compile.
      canBreakBefore = true;
    } else {
      const rootKind = getRootKind(child);
      elements.push({
        type: "root",
        doc: withDocs ? (chainRootDocs.get(child) ?? "") : "",
        rootKind,
        hasComment: hasComments(child),
      });
      canBreakBefore = rootKind !== "this";
    }
  }
  if (node["@class"] === APEX_TYPES.ARRAY_EXPRESSION) {
    elements.push({
      type: "index",
      doc: docs?.index ?? "",
      numeric: isNumericLiteral(node.index),
    });
    return elements;
  }
  node.names.forEach((name, i) => {
    // The names doc covers the whole list, so it goes on the first element.
    const doc = i === 0 ? (docs?.names ?? "") : "";
    if (child === undefined && i === 0) {
      elements.push({
        type: "root",
        doc,
        rootKind: "identifier",
        name: name.value,
      });
    } else {
      elements.push({
        type: "member",
        doc,
        name: name.value,
        // Breaking inside a name list can stop it compiling, e.g.
        // `Schema\n.SObjectType` (#69).
        glued: i > 0 || !canBreakBefore,
      });
    }
  });
  if (node["@class"] === APEX_TYPES.METHOD_CALL_EXPRESSION) {
    elements.push({
      type: "call",
      doc: docs?.args ?? "",
      args: node.inputParameters,
    });
  }
  return elements;
}

function isFactory(name: string): boolean {
  return /^[A-Z]|^[$_]+$/.test(name);
}

interface ChainAnalysis {
  groups: ChainElement[][];
  shouldMerge: boolean;
  /** Whether Prettier would print (and label) this as a member chain. */
  isMemberChain: boolean;
}

/**
 * The grouping half of Prettier's `printMemberChain`.
 * https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/src/language-js/print/member-chain.js#L54
 */
function analyzeChain(
  elements: ChainElement[],
  isExpressionStatement: boolean,
  tabWidth: number,
): ChainAnalysis {
  const isCall = (e: ChainElement | undefined) => e?.type === "call";
  const isMemberish = (e: ChainElement | undefined) =>
    e?.type === "member" || e?.type === "index";
  const isNumericIndex = (e: ChainElement | undefined) =>
    e?.type === "index" && e.numeric === true;

  // The first group is the root, then any calls and numeric indexes, then
  // (for a non-call root) all member accesses but the last.
  const groups: ChainElement[][] = [];
  let currentGroup: ChainElement[] = elements.slice(0, 1);
  let i = 1;
  for (; i < elements.length; i += 1) {
    if (isCall(elements[i]) || isNumericIndex(elements[i])) {
      currentGroup.push(elements[i] as ChainElement);
    } else {
      break;
    }
  }
  if (!isCall(elements[0])) {
    for (; i + 1 < elements.length; i += 1) {
      if (isMemberish(elements[i]) && isMemberish(elements[i + 1])) {
        currentGroup.push(elements[i] as ChainElement);
      } else {
        break;
      }
    }
  }
  groups.push(currentGroup);
  // Each following group is members followed by calls.
  currentGroup = [];
  let hasSeenCall = false;
  for (; i < elements.length; i += 1) {
    const element = elements[i] as ChainElement;
    if (hasSeenCall && isMemberish(element)) {
      if (isNumericIndex(element)) {
        currentGroup.push(element);
        continue;
      }
      groups.push(currentGroup);
      currentGroup = [];
      hasSeenCall = false;
    }
    if (isCall(element)) {
      hasSeenCall = true;
    }
    currentGroup.push(element);
    if (element.hasTrailingComment) {
      groups.push(currentGroup);
      currentGroup = [];
      hasSeenCall = false;
    }
  }
  if (currentGroup.length > 0) {
    groups.push(currentGroup);
  }
  // A group that can't start on its own line belongs to the one before it.
  for (let g = groups.length - 1; g > 0; g -= 1) {
    if (groups[g]?.[0]?.glued) {
      groups[g - 1]?.push(...(groups[g] ?? []));
      groups.splice(g, 1);
    }
  }

  // Keep factory calls like `Database.query(q)` on the first line.
  const shouldNotWrap = (): boolean => {
    const hasComputed = groups[1]?.[0]?.type === "index";
    const first = groups[0] ?? [];
    if (first.length === 1) {
      const head = first[0] as ChainElement;
      const name = head.name ?? "";
      return (
        (head.rootKind === "this" ||
          (head.rootKind === "identifier" &&
            (isFactory(name) ||
              (isExpressionStatement && name.length <= tabWidth) ||
              hasComputed))) &&
        !head.hasComment
      );
    }
    const last = first[first.length - 1];
    return (
      last?.type === "member" && (isFactory(last.name ?? "") || hasComputed)
    );
  };
  const shouldMerge = groups.length >= 2 && shouldNotWrap();
  const cutoff = shouldMerge ? 3 : 2;
  const hasComment = elements.some((e) => e.hasComment);
  return {
    groups,
    shouldMerge,
    isMemberChain: groups.length > cutoff || hasComment,
  };
}

/** Whether a call's callee is a member access (`x.foo()`, not `foo()`). */
function hasMemberCallee(elements: ChainElement[]): boolean {
  return elements.length > 2;
}

/** Whether `node` would print as a (labeled) member chain. */
function isMemberChainNode(node: { "@class": string }): boolean {
  if (node["@class"] !== APEX_TYPES.METHOD_CALL_EXPRESSION) {
    return false;
  }
  const elements = linearizeChain(node as ChainNode, false);
  return (
    hasMemberCallee(elements) && analyzeChain(elements, false, 2).isMemberChain
  );
}

function printElements(elements: ChainElement[]): Doc[] {
  return elements.map((element) => element.doc);
}

/**
 * The printing half of Prettier's `printMemberChain`.
 * https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/src/language-js/print/member-chain.js#L54
 */
function printMemberChain(
  elements: ChainElement[],
  isExpressionStatement: boolean,
  options: ApexParserOptions,
): Doc {
  const { groups, shouldMerge, isMemberChain } = analyzeChain(
    elements,
    isExpressionStatement,
    options.tabWidth,
  );
  const printedGroups = groups.map(printElements);
  const oneLine = printedGroups;
  if (!isMemberChain) {
    return group(oneLine);
  }
  const printIndentedGroups = (rest: ChainElement[][]): Doc =>
    rest.length === 0
      ? ""
      : indent(rest.map((g) => [hardline, printElements(g)]));
  const expanded: Doc = [
    printElements(groups[0] ?? []),
    shouldMerge ? printElements(groups[1] ?? []) : "",
    printIndentedGroups(groups.slice(shouldMerge ? 2 : 1)),
  ];
  const callArgs = elements
    .filter((e) => e.type === "call")
    .map((e) => e.args ?? []);
  if (
    elements.some((e) => e.hasComment) ||
    (callArgs.length > 2 &&
      callArgs.some((args) =>
        args.some((arg) => !isSimpleCallArgument(arg)),
      )) ||
    printedGroups.slice(0, -1).some((g) => willBreak(g))
  ) {
    return group(expanded);
  }
  return [
    willBreak(oneLine) ? breakParent : "",
    conditionalGroup([oneLine, expanded]),
  ];
}

/**
 * Print a whole chain from its outermost node: a member chain up to the last
 * call, then any trailing member lookups (port of `printMemberExpression`).
 * https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/src/language-js/print/member.js#L38
 */
function printChain(path: AstPath<ChainNode>, options: ApexParserOptions): Doc {
  const elements = linearizeChain(path.node, true);
  const { parent } = getEnclosing(path);
  let lastCall = -1;
  elements.forEach((element, i) => {
    if (element.type === "call") {
      lastCall = i;
    }
  });
  const prefix = elements.slice(0, lastCall + 1);
  const rest = elements.slice(lastCall + 1);
  const parts: Doc[] = [];
  let objectIsMemberChain = false;
  if (lastCall === -1) {
    parts.push(elements[0]?.doc ?? "");
    rest.shift();
  } else if (hasMemberCallee(prefix)) {
    objectIsMemberChain = analyzeChain(
      prefix,
      false,
      options.tabWidth,
    ).isMemberChain;
    parts.push(
      printMemberChain(
        prefix,
        rest.length === 0 &&
          parent?.["@class"] === APEX_TYPES.EXPRESSION_STATEMENT,
        options,
      ),
    );
  } else {
    parts.push(printElements(prefix));
  }
  if (rest.length === 0) {
    return parts;
  }
  const lastCallElement = elements[lastCall];
  const objectIsCallWithArguments =
    lastCallElement !== undefined && (lastCallElement.args?.length ?? 0) > 0;
  const parentClass = parent?.["@class"];
  const shouldInlineAll =
    (parentClass === APEX_TYPES.ASSIGNMENT_EXPRESSION &&
      getIdentifierName((parent as unknown as jorje.AssignmentExpr).left) ===
        undefined) ||
    ((parentClass === APEX_TYPES.ASSIGNMENT_EXPRESSION ||
      parentClass === APEX_TYPES.VARIABLE_DECLARATION) &&
      (objectIsCallWithArguments || objectIsMemberChain));
  rest.forEach((element, i) => {
    const previous = i === 0 ? elements[Math.max(lastCall, 0)] : rest[i - 1];
    const shouldInline =
      shouldInlineAll ||
      element.type === "index" ||
      element.glued === true ||
      // Apex-specific: what follows a query's `]` stays attached to it.
      previous?.rootKind === "soql" ||
      (previous?.type === "index" &&
        elements[0]?.rootKind === "soql" &&
        lastCall === -1);
    parts.push(
      shouldInline ? element.doc : group(indent([softline, element.doc])),
    );
  });
  return parts;
}

function isChainConsumer(path: AstPath): boolean {
  const { parent, key } = getEnclosing(path, false);
  return (
    isChainNode(parent) &&
    ((key === "dottedExpr" &&
      parent?.["@class"] !== APEX_TYPES.ARRAY_EXPRESSION) ||
      (key === "expr" && parent?.["@class"] === APEX_TYPES.ARRAY_EXPRESSION))
  );
}

/**
 * Shared handler for the nodes that make up chains. Inner nodes only record
 * their docs; the outermost node of a chain prints the whole chain.
 */
function handleChainNode(
  path: AstPath<ChainNode>,
  print: PrintFn,
  options: ApexParserOptions,
): Doc {
  const node = path.node;
  const child = getChainChild(node);
  if (child !== undefined) {
    const childDoc: Doc =
      node["@class"] === APEX_TYPES.ARRAY_EXPRESSION
        ? path.call(print, "expr")
        : (path as AstPath<Enriched<jorje.MethodCallExpr>>).call(
            print,
            "dottedExpr",
            "value",
          );
    chainRootDocs.set(child, childDoc);
  }
  const docs: ChainNodeDocs = {};
  if (node["@class"] === APEX_TYPES.ARRAY_EXPRESSION) {
    const indexDoc: Doc = path.call(print, "index");
    // A literal index is short and looks bad broken up.
    docs.index =
      node.index["@class"] === APEX_TYPES.LITERAL_EXPRESSION
        ? ["[", indexDoc, "]"]
        : group(["[", indent([softline, indexDoc]), softline, "]"]);
  } else {
    const namesDoc = join(".", path.map(print, "names"));
    docs.names =
      child === undefined ? namesDoc : [node.isSafeNav ? "?." : ".", namesDoc];
    if (node["@class"] === APEX_TYPES.METHOD_CALL_EXPRESSION) {
      docs.args = printCallArguments(path, print);
    }
  }
  chainNodeDocs.set(node, docs);
  // The parent chain node prints this one as part of the whole chain.
  if (isChainConsumer(path)) {
    return CHAIN_PLACEHOLDER;
  }
  return printChain(path, options);
}

function handleJavaVariableExpression(
  path: AstPath<Enriched<jorje.JavaVariableExpr>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push("java:");
  parts.push(join(".", path.map(print, "names")));
  return parts;
}

function handleLiteralExpression(
  path: AstPath<Enriched<jorje.ExprLiteralExpr>>,
  print: PrintFn,
  options: prettier.ParserOptions,
): Doc {
  const node = path.node;
  const literalType: Doc = path.call(print, "type", "$");
  if (literalType === "NULL") {
    return "null";
  }
  const literalDoc: Doc = path.call(print, "literal", "$");
  let doc: Doc | undefined;
  if (literalType === "STRING") {
    // #165 - We have to use the original string because it might contain Unicode code points,
    // which gets converted to displayed characters automatically by Java after being parsed by jorje.
    doc = options.originalText.slice(node.loc.startIndex, node.loc.endIndex);
  } else if (
    literalType === "LONG" ||
    literalType === "DECIMAL" ||
    literalType === "DOUBLE"
  ) {
    const literal = options.originalText.slice(
      node.loc.startIndex,
      node.loc.endIndex,
    );
    let lastCharacter = literal[literal.length - 1];
    /* v8 ignore next 3 */
    if (lastCharacter === undefined) {
      lastCharacter = "";
    }
    const lowercasedLastCharacter = lastCharacter.toLowerCase();
    // We handle the letters d and l at the end of Decimal and Long manually:
    // ```
    // Decimal a = 1.0D
    // Long b = 4324234234l
    // ```
    // should be formatted to:
    // ```
    // Decimal a = 1.0d
    // Long b = 4324234234L
    // ```
    // In general we try to keep keywords lowercase, however uppercase L is better
    // the lowercase l because lowercase l can be mistaken for number 1
    if (lowercasedLastCharacter === "d") {
      doc = `${literal.substring(0, literal.length - 1)}d`;
    } else if (lowercasedLastCharacter === "l") {
      doc = `${literal.substring(0, literal.length - 1)}L`;
    } else {
      doc = literal;
    }
  }
  if (doc) {
    return doc;
  }
  return literalDoc;
}

function handleBinaryOperation(
  path: AstPath<Enriched<jorje.BinaryExpr["op"]>>,
): Doc {
  const node = path.node;
  return BINARY[node.$];
}

function handleBooleanOperation(
  path: AstPath<Enriched<jorje.BooleanExpr["op"]>>,
): Doc {
  const node = path.node;
  return BOOLEAN[node.$];
}

function handleAssignmentOperation(
  path: AstPath<Enriched<jorje.AssignmentExpr["op"]>>,
): Doc {
  const node = path.node;
  return ASSIGNMENT[node.$];
}

function getDanglingCommentDocs(
  path: AstPath,
  _print: PrintFn,
  options: ApexParserOptions,
) {
  const node = path.getNode();
  if (!node.comments) {
    return [];
  }
  node.danglingComments = node.comments.filter(
    (comment: AnnotatedComment) => !comment.leading && !comment.trailing,
  );
  const danglingCommentParts: Doc[] = [];
  path.each((commentPath: AstPath) => {
    danglingCommentParts.push(printDanglingComment(commentPath, options));
  }, "danglingComments");
  // Assignment instead of `delete`, which would force a hidden-class
  // transition on the node.
  node.danglingComments = undefined;
  return danglingCommentParts;
}

function handleAnonymousBlockUnit(
  path: AstPath<Enriched<jorje.AnonymousBlockUnit>>,
  print: PrintFn,
): Doc {
  // Unlike other compilation units, Anonymous Unit cannot have dangling comments,
  // so we don't have to handle them here.
  const parts: Doc[] = [];
  const memberParts = path
    .map(print, "members")
    .filter((member: Doc) => member);
  for (let i = 0; i < memberParts.length; i++) {
    const memberDoc = memberParts[i];
    if (!memberDoc) {
      continue;
    }
    if (i === 0) {
      parts.push(memberDoc);
    } else {
      parts.push(hardline);
      parts.push(memberDoc);
    }

    // #1892 - respect trailing empty line even for ignored nodes.
    // `members` is `BlockMember[]` (abstract), so Prettier can't type the
    // navigation into `[i].stmnt`; the cast escapes its key-checking only.
    if (
      (path as AstPath).call(
        (innerPath: AstPath) =>
          hasPrettierIgnore(innerPath) &&
          asEnriched(innerPath.getNode()).trailingEmptyLine,
        "members",
        i,
        "stmnt",
      )
    ) {
      parts.push(hardline);
    }
  }
  return parts;
}

function handleTriggerDeclarationUnit(
  path: AstPath<Enriched<jorje.TriggerDeclUnit>>,
  print: PrintFn,
  options: ApexParserOptions,
) {
  const usageDocs: Doc[] = path.map(print, "usages");
  const targetDocs: Doc[] = path.map(print, "target");
  const danglingCommentDocs: Doc[] = getDanglingCommentDocs(
    path,
    print,
    options,
  );

  const parts: Doc[] = [];
  const usageParts = [];
  parts.push("trigger");
  parts.push(" ");
  parts.push(path.call(print, "name"));
  parts.push(" ");
  parts.push("on");
  parts.push(" ");
  parts.push(join(",", targetDocs));
  parts.push("(");
  // Usage
  usageParts.push(softline);
  usageParts.push(join([",", line], usageDocs));
  usageParts.push(dedent(softline));
  parts.push(groupIndentConcat(usageParts));

  parts.push(")");
  parts.push(" ");
  parts.push("{");
  const memberParts = path
    .map(print, "members")
    .filter((member: Doc) => member);

  const memberDocs: Doc[] = memberParts.map(
    (memberDoc: Doc, index: number, allMemberDocs: Doc[]) => {
      const innerDocs = [memberDoc];
      if (index !== allMemberDocs.length - 1) {
        innerDocs.push(hardline);
      }
      // #1892 - respect trailing empty line even for ignored nodes.
      // `members` is `BlockMember[]` (abstract), so Prettier can't type the
      // navigation into `[index].stmnt`; the cast escapes its key-checking only.
      if (
        (path as AstPath).call(
          (innerPath: AstPath) =>
            hasPrettierIgnore(innerPath) &&
            asEnriched(innerPath.getNode()).trailingEmptyLine,
          "members",
          index,
          "stmnt",
        )
      ) {
        innerDocs.push(hardline);
      }
      return innerDocs;
    },
  );
  if (danglingCommentDocs.length > 0) {
    parts.push(indent([hardline, ...danglingCommentDocs]), hardline);
  } else if (memberDocs.length > 0) {
    parts.push(indent([hardline, ...memberDocs]), hardline);
  }
  parts.push("}");
  return parts;
}

function handleInterfaceDeclaration(
  path: AstPath<Enriched<jorje.InterfaceDecl>>,
  print: PrintFn,
  options: ApexParserOptions,
) {
  const node = path.node;

  const superInterface: Doc = path.call(print, "superInterface", "value");
  const modifierDocs: Doc[] = path.map(print, "modifiers");
  const memberParts = path
    .map(print, "members")
    .filter((member: Doc) => member);
  const danglingCommentDocs: Doc[] = getDanglingCommentDocs(
    path,
    print,
    options,
  );

  const memberDocs: Doc[] = memberParts.map(
    (memberDoc: Doc, index: number, allMemberDocs: Doc[]) => {
      if (index !== allMemberDocs.length - 1) {
        return [memberDoc, hardline];
      }
      return memberDoc;
    },
  );

  const parts: Doc[] = [];
  if (modifierDocs.length > 0) {
    parts.push(modifierDocs);
  }
  parts.push("interface");
  parts.push(" ");
  parts.push(path.call(print, "name"));
  if (node.typeArguments.value) {
    const typeArgumentParts: Doc[] = path.map(print, "typeArguments", "value");
    parts.push("<");
    parts.push(join(", ", typeArgumentParts));
    parts.push(">");
  }
  if (superInterface) {
    parts.push(" ");
    parts.push("extends");
    parts.push(" ");
    parts.push(superInterface);
  }
  parts.push(" ");
  parts.push("{");
  if (danglingCommentDocs.length > 0) {
    parts.push(indent([hardline, ...danglingCommentDocs]), hardline);
  } else if (memberDocs.length > 0) {
    parts.push(indent([hardline, ...memberDocs]), hardline);
  }
  parts.push("}");
  return parts;
}

function handleClassDeclaration(
  path: AstPath<Enriched<jorje.ClassDecl>>,
  print: PrintFn,
  options: ApexParserOptions,
): Doc {
  const node = path.node;

  const superClass: Doc = path.call(print, "superClass", "value");
  const modifierDocs: Doc[] = path.map(print, "modifiers");
  const memberParts = path
    .map(print, "members")
    .filter((member: Doc) => member);
  const danglingCommentDocs: Doc[] = getDanglingCommentDocs(
    path,
    print,
    options,
  );

  const memberDocs: Doc[] = memberParts.map(
    (memberDoc: Doc, index: number, allMemberDocs: Doc[]) => {
      const innerDocs = [memberDoc];
      if (index !== allMemberDocs.length - 1) {
        innerDocs.push(hardline);
      }
      // #1892 - respect trailing empty line even for ignored nodes
      if (
        path.call(
          (innerPath) =>
            hasPrettierIgnore(innerPath) &&
            asEnriched(innerPath.getNode()).trailingEmptyLine,
          "members",
          index,
        )
      ) {
        innerDocs.push(hardline);
      }
      return innerDocs;
    },
  );

  const parts: Doc[] = [];
  if (modifierDocs.length > 0) {
    parts.push(modifierDocs);
  }
  parts.push("class");
  parts.push(" ");
  parts.push(path.call(print, "name"));
  if (node.typeArguments.value) {
    const typeArgumentParts: Doc[] = path.map(print, "typeArguments", "value");
    parts.push("<");
    parts.push(join(", ", typeArgumentParts));
    parts.push(">");
  }
  if (superClass !== "") {
    parts.push(" ");
    parts.push("extends");
    parts.push(" ");
    parts.push(superClass);
  }
  const interfaces: Doc[] = path.map(print, "interfaces");
  if (interfaces.length > 0) {
    parts.push(" ");
    parts.push("implements");
    parts.push(" ");
    parts.push(join(", ", interfaces));
  }
  parts.push(" ");
  parts.push("{");
  if (danglingCommentDocs.length > 0) {
    parts.push(indent([hardline, ...danglingCommentDocs]), hardline);
  } else if (memberDocs.length > 0) {
    parts.push(indent([hardline, ...memberDocs]), hardline);
  }
  parts.push("}");
  return parts;
}

function handleAnnotation(
  path: AstPath<Enriched<jorje.Annotation>>,
  print: PrintFn,
): Doc {
  const node = path.node;
  const parts: Doc[] = [];
  const trailingParts: Doc[] = [];
  const parameterParts = [];
  const parameterDocs: Doc[] = path.map(print, "parameters");
  if (node.comments) {
    // We print the comments manually because this method adds a hardline
    // at the end of the annotation. If we left it to Prettier to print trailing
    // comments it can lead to unstable formatting like this:
    // ```
    // @isTest
    // // Trailing Comment
    // void method() {}
    // ```
    path.each((innerPath) => {
      const commentNode = innerPath.getNode();
      // This can only be a trailing comment, because if it is a leading one,
      // it will be attached to the Annotation's parent node (e.g. MethodDecl)
      if (commentNode?.trailing) {
        trailingParts.push(" ");
        trailingParts.push(printComment(innerPath));
      }
    }, "comments");
  }
  parts.push("@");
  parts.push(path.call(print, "name", "value"));
  if (parameterDocs.length > 0) {
    parameterParts.push("(");
    parameterParts.push(softline);
    parameterParts.push(join(line, parameterDocs));
    parameterParts.push(dedent(softline));
    parameterParts.push(")");
    parts.push(groupIndentConcat(parameterParts));
  }
  parts.push(...trailingParts);
  parts.push(hardline);
  return parts;
}

function handleAnnotationKeyValue(
  path: AstPath<Enriched<jorje.AnnotationKeyValue>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push(path.call(print, "key", "value"));
  parts.push("=");
  parts.push(path.call(print, "value"));
  return parts;
}

function handleAnnotationValue(
  childClass: string,
  path: AstPath,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  const cls = childClass as jorje.AnnotationValue["@class"];
  switch (cls) {
    case APEX_TYPES.TRUE_ANNOTATION_VALUE:
      parts.push("true");
      break;
    case APEX_TYPES.FALSE_ANNOTATION_VALUE:
      parts.push("false");
      break;
    case APEX_TYPES.STRING_ANNOTATION_VALUE:
      parts.push("'");
      parts.push(path.call(print, "value"));
      parts.push("'");
      break;
    default:
      return assertNever(cls);
  }
  return parts;
}

function handleAnnotationString(
  path: AstPath<Enriched<jorje.AnnotationString>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push("'");
  parts.push(path.call(print, "value"));
  parts.push("'");
  return parts;
}

function handleClassTypeRef(
  path: AstPath<Enriched<jorje.ClassTypeRef>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push(join(".", path.map(print, "names")));
  const typeArgumentDocs: Doc[] = path.map(print, "typeArguments");
  if (typeArgumentDocs.length > 0) {
    parts.push("<");
    parts.push(join(", ", typeArgumentDocs));
    parts.push(">");
  }
  return parts;
}

function handleArrayTypeRef(
  path: AstPath<Enriched<jorje.ArrayTypeRef>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push(path.call(print, "heldType"));
  parts.push("[]");
  return parts;
}

function handleJavaTypeRef(
  path: AstPath<Enriched<jorje.JavaTypeRef>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push("java:");
  parts.push(join(".", path.map(print, "names")));
  return parts;
}

function handleStatementBlockMember(
  modifier?: string,
): (
  path: AstPath<
    Enriched<jorje.StmntBlockMember | jorje.StaticStmntBlockMember>
  >,
  print: PrintFn,
) => Doc {
  return (path, print) => {
    const statementDoc: Doc = path.call(print, "stmnt");

    const parts: Doc[] = [];
    if (modifier) {
      parts.push(modifier);
      parts.push(" ");
    }
    pushIfExist(parts, statementDoc);
    return parts;
  };
}

function handlePropertyDeclaration(
  path: AstPath<Enriched<jorje.PropertyDecl>>,
  print: PrintFn,
): Doc {
  const modifierDocs: Doc[] = path.map(print, "modifiers");
  const getterDoc: Doc = path.call(print, "getter", "value");
  const setterDoc: Doc = path.call(print, "setter", "value");

  const parts: Doc[] = [];
  const innerParts = [];
  parts.push(join("", modifierDocs));
  parts.push(path.call(print, "type"));
  parts.push(" ");
  parts.push(path.call(print, "name"));
  parts.push(" ");
  parts.push("{");
  if (getterDoc || setterDoc) {
    innerParts.push(line);
  }
  if (getterDoc) {
    innerParts.push(getterDoc);
    if (setterDoc) {
      innerParts.push(line);
    } else {
      innerParts.push(dedent(line));
    }
  }
  pushIfExist(innerParts, setterDoc, [dedent(line)]);
  parts.push(groupIndentConcat(innerParts));
  parts.push("}");
  return groupConcat(parts);
}

function handlePropertyGetterSetter(
  action: "get" | "set",
): (
  path: AstPath<Enriched<jorje.PropertyGetter | jorje.PropertySetter>>,
  print: PrintFn,
) => Doc {
  return (path, print) => {
    const statementDoc: Doc = path.call(print, "stmnt", "value");

    const parts: Doc[] = [];
    parts.push(path.call(print, "modifier", "value"));
    parts.push(action);
    if (statementDoc) {
      parts.push(" ");
      parts.push(statementDoc);
    } else {
      parts.push(";");
    }
    return parts;
  };
}

function handleMethodDeclaration(
  path: AstPath<Enriched<jorje.MethodDecl>>,
  print: PrintFn,
): Doc {
  const statementDoc: Doc = path.call(print, "stmnt", "value");
  const modifierDocs: Doc[] = path.map(print, "modifiers");
  const parameterDocs: Doc[] = path.map(print, "parameters");

  const parts: Doc[] = [];
  const parameterParts = [];
  // Modifiers
  if (modifierDocs.length > 0) {
    parts.push(modifierDocs);
  }
  // Return type
  pushIfExist(parts, path.call(print, "type", "value"), [" "]);
  // Method name
  parts.push(path.call(print, "name"));
  // Params
  parts.push("(");
  if (parameterDocs.length > 0) {
    parameterParts.push(softline);
    parameterParts.push(join([",", line], parameterDocs));
    parameterParts.push(dedent(softline));
    parts.push(groupIndentConcat(parameterParts));
  }
  parts.push(")");
  // Body
  pushIfExist(parts, statementDoc, null, [" "]);
  if (!statementDoc) {
    parts.push(";");
  }
  return parts;
}

function handleModifierParameterRef(
  path: AstPath<Enriched<jorje.ModifierParameterRef>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  // Modifiers
  parts.push(join("", path.map(print, "modifiers")));
  // Type
  parts.push(path.call(print, "typeRef"));
  parts.push(" ");
  // Value
  parts.push(path.call(print, "name"));
  return parts;
}

function handleEmptyModifierParameterRef(
  path: AstPath<Enriched<jorje.EmptyModifierParameterRef>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  // Type
  parts.push(path.call(print, "typeRef"));
  parts.push(" ");
  // Value
  parts.push(path.call(print, "name"));
  return parts;
}

function handleStatement(
  childClass: string,
  path: AstPath,
  print: PrintFn,
): Doc {
  let doc: Doc | undefined;
  // `StmntViaChildHandler` excludes the statement classes that have their own
  // single handler, so this switch only needs the statements that fall through
  // to here. The `cls satisfies never` in the default is the exhaustiveness
  // guard: a newly-generated `Stmnt` subtype with no handler leaves `cls`
  // non-`never` there and fails to compile.
  const cls = childClass as StmntViaChildHandler;
  switch (cls) {
    case APEX_TYPES.VARIABLE_DECLARATION_STATEMENT:
      return handleVariableDeclarationStatement(path, print);
    case APEX_TYPES.DML_INSERT_STATEMENT:
      doc = "insert";
      break;
    case APEX_TYPES.DML_UPDATE_STATEMENT:
      doc = "update";
      break;
    case APEX_TYPES.DML_UPSERT_STATEMENT:
      doc = "upsert";
      break;
    case APEX_TYPES.DML_DELETE_STATEMENT:
      doc = "delete";
      break;
    case APEX_TYPES.DML_UNDELETE_STATEMENT:
      doc = "undelete";
      break;
    /* v8 ignore start */
    default:
      cls satisfies never;
      throw new Error(
        `Statement ${childClass} is not supported. Please file a bug report.`,
      );
    /* v8 ignore stop */
  }
  const node = asConcrete<jorje.Stmnt>(path.getNode());
  const parts: Doc[] = [];
  parts.push(doc);
  parts.push(" ");
  pushIfExist(parts, path.call(print, "runAsMode", "value"), [" "], ["as "]);
  parts.push(path.call(print, "expr"));
  // upsert statement has an extra param that can be tacked on at the end
  if (node["@class"] === APEX_TYPES.DML_UPSERT_STATEMENT) {
    pushIfExist(parts, path.call(print, "id", "value"), null, [indent(line)]);
  }
  parts.push(";");
  return groupConcat(parts);
}

function handleDmlMergeStatement(
  path: AstPath<Enriched<jorje.DmlMergeStmnt>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push("merge");
  parts.push(" ");
  pushIfExist(parts, path.call(print, "runAsMode", "value"), [" "], ["as "]);
  parts.push(path.call(print, "expr1"));
  parts.push(line);
  parts.push(path.call(print, "expr2"));
  parts.push(";");
  return groupIndentConcat(parts);
}

function handleEnumDeclaration(
  path: AstPath<Enriched<jorje.EnumDecl>>,
  print: PrintFn,
  options: ApexParserOptions,
): Doc {
  const modifierDocs: Doc[] = path.map(print, "modifiers");
  const memberDocs: Doc[] = path.map(print, "members");
  const danglingCommentDocs = getDanglingCommentDocs(path, print, options);

  const parts: Doc[] = [];
  pushIfExist(parts, join("", modifierDocs));
  parts.push("enum");
  parts.push(" ");
  parts.push(path.call(print, "name"));
  parts.push(" ");
  parts.push("{");
  if (danglingCommentDocs.length > 0) {
    parts.push(indent([hardline, ...danglingCommentDocs]), hardline);
  } else if (memberDocs.length > 0) {
    parts.push(indent([hardline, join([",", hardline], memberDocs)]), hardline);
  }
  parts.push("}");
  return parts;
}

function handleSwitchStatement(
  path: AstPath<Enriched<jorje.SwitchStmnt>>,
  print: PrintFn,
): Doc {
  const whenBlocks: Doc[] = path.map(print, "whenBlocks");

  const exprDoc: Doc = path.call(print, "expr");
  // SOQL/SOSL-headed values hug `[` (see the ADR).
  const hugged = isSoqlHeaded(stripNested(path.node.expr))
    ? hugLeadingQuery("switch on ", exprDoc)
    : undefined;
  if (hugged !== undefined) {
    return [
      hugged,
      " {",
      indent([hardline, join(hardline, whenBlocks)]),
      hardline,
      "}",
    ];
  }
  const parts: Doc[] = [];
  parts.push("switch on");
  parts.push(groupConcat([line, exprDoc]));
  parts.push(" ");
  parts.push("{");
  parts.push(hardline);
  parts.push(join(hardline, whenBlocks));
  parts.push(dedent(hardline));
  parts.push("}");
  return groupIndentConcat(parts);
}

function handleValueWhen(
  path: AstPath<Enriched<jorje.ValueWhen>>,
  print: PrintFn,
): Doc {
  const whenCaseDocs: Doc[] = path.map(print, "whenCases");
  const statementDoc: Doc = path.call(print, "stmnt");

  const parts: Doc[] = [];
  parts.push("when");
  parts.push(" ");
  const whenCaseGroup = group(indent(join([",", line], whenCaseDocs)));
  parts.push(whenCaseGroup);
  parts.push(" ");
  pushIfExist(parts, statementDoc);
  return parts;
}

function handleElseWhen(
  path: AstPath<Enriched<jorje.ElseWhen>>,
  print: PrintFn,
): Doc {
  const statementDoc: Doc = path.call(print, "stmnt");

  const parts: Doc[] = [];
  parts.push("when");
  parts.push(" ");
  parts.push("else");
  parts.push(" ");
  pushIfExist(parts, statementDoc);
  return parts;
}

function handleTypeWhen(
  path: AstPath<Enriched<jorje.TypeWhen>>,
  print: PrintFn,
): Doc {
  const statementDoc: Doc = path.call(print, "stmnt");

  const parts: Doc[] = [];
  parts.push("when");
  parts.push(" ");
  parts.push(path.call(print, "typeRef"));
  parts.push(" ");
  parts.push(path.call(print, "name"));
  parts.push(" ");
  pushIfExist(parts, statementDoc);
  return parts;
}

function handleEnumCase(
  path: AstPath<Enriched<jorje.EnumCase>>,
  print: PrintFn,
): Doc {
  return join(".", path.map(print, "identifiers"));
}

function handleInputParameters(path: AstPath, print: PrintFn): Doc[] {
  // In most cases, the descendant nodes inside `inputParameters` will create
  // their own groups. However, in certain circumstances (i.e. with binaryish
  // behavior), they rely on groups created by their parents. That's why we
  // wrap each inputParameter in a group here. See #693 for an example case.
  return path.map(print, "inputParameters").map((paramDoc) => group(paramDoc));
}

function handleRunAsBlock(
  path: AstPath<Enriched<jorje.RunAsBlock>>,
  print: PrintFn,
): Doc {
  const paramDocs: Doc[] = handleInputParameters(path, print);
  const statementDoc: Doc = path.call(print, "stmnt");

  const parts: Doc[] = [];
  parts.push("System.runAs");
  parts.push("(");
  parts.push(join([",", line], paramDocs));
  parts.push(")");
  parts.push(" ");
  pushIfExist(parts, statementDoc);
  return parts;
}

const ONE_LINE_EMPTY_BLOCK_OWNERS = new Set<string>([
  APEX_TYPES.METHOD_DECLARATION,
  APEX_TYPES.PROPERTY_GETTER,
  APEX_TYPES.PROPERTY_SETTER,
  APEX_TYPES.STATEMENT_BLOCK_MEMBER,
  APEX_TYPES.STATIC_STATEMENT_BLOCK_MEMBER,
  APEX_TYPES.FOR_LOOP,
  APEX_TYPES.WHILE_LOOP,
  APEX_TYPES.DO_LOOP,
  APEX_TYPES.VALUE_WHEN,
  APEX_TYPES.TYPE_WHEN,
  APEX_TYPES.ELSE_WHEN,
]);

/**
 * Whether an empty block prints as `{}`. Like Prettier, function and loop
 * bodies, initializers, switch cases, and a `catch` without `finally` do, while
 * `if`/`else`/`try`/`finally` bodies keep `{` and `}` on separate lines:
 * https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/src/language-js/print/block.js#L35-L56
 */
function shouldPrintEmptyBlockOnOneLine(
  path: AstPath<Enriched<jorje.BlockStmnt>>,
): boolean {
  let owner = getParentNode(path);
  // Optional bodies (methods, accessors, for/while loops) sit under stmnt.value.
  if (owner && !owner["@class"]) {
    owner = getParentNode(path, 1);
  }
  const ownerClass = owner?.["@class"];
  if (ownerClass === undefined) {
    return false;
  }
  // Anonymous Apex wraps each top-level statement in a StmntBlockMember, so
  // there it is a bare block, not an initializer.
  if (
    ownerClass === APEX_TYPES.STATEMENT_BLOCK_MEMBER &&
    getParentNode(path, 1)?.["@class"] === APEX_TYPES.ANONYMOUS_BLOCK_UNIT
  ) {
    return false;
  }
  if (ownerClass === APEX_TYPES.CATCH_BLOCK) {
    const tryBlock = getParentNode(path, 1);
    return (
      tryBlock?.["@class"] === APEX_TYPES.TRY_CATCH_FINALLY_BLOCK &&
      !tryBlock.finallyBlock.value
    );
  }
  return ONE_LINE_EMPTY_BLOCK_OWNERS.has(ownerClass);
}

function handleBlockStatement(
  path: AstPath<Enriched<jorje.BlockStmnt>>,
  print: PrintFn,
  options: ApexParserOptions,
): Doc {
  const parts: Doc[] = [];
  const danglingCommentDocs = getDanglingCommentDocs(path, print, options);
  const statementDocs: Doc[] = path.map(print, "stmnts");

  parts.push("{");
  if (danglingCommentDocs.length > 0) {
    parts.push([hardline, ...danglingCommentDocs]);
  } else if (statementDocs.length > 0) {
    parts.push(hardline);
    for (let i = 0; i < statementDocs.length; i++) {
      const statementDoc = statementDocs[i];
      if (!statementDoc) {
        continue;
      }
      if (i === 0) {
        parts.push(statementDoc);
      } else {
        parts.push(hardline);
        parts.push(statementDoc);
      }

      // #1892 - respect trailing empty line even for ignored nodes
      if (
        path.call(
          (innerPath) =>
            hasPrettierIgnore(innerPath) &&
            asEnriched(innerPath.getNode()).trailingEmptyLine,
          "stmnts",
          i,
        )
      ) {
        parts.push(hardline);
      }
    }
  } else if (shouldPrintEmptyBlockOnOneLine(path)) {
    return "{}";
  }
  parts.push(dedent(hardline));
  parts.push("}");
  return groupIndentConcat(parts);
}

function handleTryCatchFinallyBlock(
  path: AstPath<Enriched<jorje.TryCatchFinallyBlock>>,
  print: PrintFn,
): Doc {
  const node = path.node;
  const tryStatementDoc: Doc = path.call(print, "tryBlock");
  const catchBlockDocs: Doc[] = path.map(print, "catchBlocks");
  const finallyBlockDoc: Doc = path.call(print, "finallyBlock", "value");

  const parts: Doc[] = [];
  parts.push("try");
  parts.push(" ");
  pushIfExist(parts, tryStatementDoc);

  const tryBlockContainsTrailingComments: boolean =
    asEnriched(node.tryBlock).comments?.some((comment) => comment.trailing) ??
    false;

  let catchBlockContainsLeadingOwnLineComments: boolean[] = [];
  let catchBlockContainsTrailingComments: boolean[] = [];
  if (catchBlockDocs.length > 0) {
    catchBlockContainsLeadingOwnLineComments = node.catchBlocks.map(
      (catchBlock) =>
        asEnriched(catchBlock).comments?.some(
          (comment) => comment.leading && comment.placement === "ownLine",
        ) ?? false,
    );
    catchBlockContainsTrailingComments = node.catchBlocks.map(
      (catchBlock) =>
        asEnriched(catchBlock).comments?.some((comment) => comment.trailing) ??
        false,
    );
    catchBlockDocs.forEach((catchBlockDoc: Doc, index: number) => {
      const shouldAddHardLineBeforeCatch =
        catchBlockContainsLeadingOwnLineComments[index] ||
        catchBlockContainsTrailingComments[index - 1] ||
        (index === 0 && tryBlockContainsTrailingComments);
      if (shouldAddHardLineBeforeCatch) {
        parts.push(hardline);
      } else {
        parts.push(" ");
      }
      parts.push(catchBlockDoc);
    });
  }
  const finallyBlockContainsLeadingOwnLineComments = asEnriched(
    node.finallyBlock?.value,
  )?.comments?.some(
    (comment) => comment.leading && comment.placement === "ownLine",
  );
  const shouldAddHardLineBeforeFinally =
    finallyBlockContainsLeadingOwnLineComments ||
    (catchBlockContainsTrailingComments.length > 0 &&
      catchBlockContainsTrailingComments[
        catchBlockContainsTrailingComments.length - 1
      ]) ||
    (catchBlockContainsTrailingComments.length === 0 &&
      tryBlockContainsTrailingComments);
  pushIfExist(parts, finallyBlockDoc, null, [
    shouldAddHardLineBeforeFinally ? hardline : " ",
  ]);
  return parts;
}

function handleCatchBlock(
  path: AstPath<Enriched<jorje.CatchBlock>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push("catch");
  parts.push(" ");
  parts.push("(");
  parts.push(path.call(print, "parameter"));
  parts.push(")");
  parts.push(" ");
  pushIfExist(parts, path.call(print, "stmnt"));
  return parts;
}

function handleFinallyBlock(
  path: AstPath<Enriched<jorje.FinallyBlock>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push("finally");
  parts.push(" ");
  pushIfExist(parts, path.call(print, "stmnt"));
  return parts;
}

function handleVariableDeclarations(
  path: AstPath<Enriched<jorje.VariableDecls>>,
  print: PrintFn,
): Doc {
  const modifierDocs: Doc[] = path.map(print, "modifiers");

  const parts: Doc[] = [];
  // Modifiers
  parts.push(join("", modifierDocs));

  // Type
  parts.push(path.call(print, "type"));
  parts.push(" ");
  // Variable declarations
  const declarationDocs: Doc[] = path.map(print, "decls");
  const hasValue = path.node.decls.some(
    (decl) => decl.assignment.value !== undefined,
  );
  const [first, ...rest] = declarationDocs;
  parts.push(first ?? "");
  parts.push(indent(rest.map((doc) => [",", hasValue ? hardline : line, doc])));
  parts.push(";");
  return groupConcat(parts);
}

function handleVariableDeclarationStatement(
  path: AstPath<Enriched<jorje.VariableDeclStmnt>>,
  print: PrintFn,
): Doc {
  return path.call(print, "variableDecls");
}

function handleLocationIdentifier(
  path: AstPath<Enriched<jorje.LocationIdentifier>>,
  print: PrintFn,
): Doc {
  return path.call(print, "value");
}

function handleLiteralCase(
  path: AstPath<Enriched<jorje.LiteralCase>>,
  print: PrintFn,
): Doc {
  return path.call(print, "expr");
}

function handleClassDeclarationUnit(
  path: AstPath<Enriched<jorje.ClassDeclUnit>>,
  print: PrintFn,
): Doc {
  return path.call(print, "body");
}

function handleEnumDeclarationUnit(
  path: AstPath<Enriched<jorje.EnumDeclUnit>>,
  print: PrintFn,
): Doc {
  return path.call(print, "body");
}

function handleInterfaceDeclarationUnit(
  path: AstPath<Enriched<jorje.InterfaceDeclUnit>>,
  print: PrintFn,
): Doc {
  return path.call(print, "body");
}

function handlePropertyMember(
  path: AstPath<Enriched<jorje.PropertyMember>>,
  print: PrintFn,
): Doc {
  return path.call(print, "propertyDecl");
}

function handleFieldMember(
  path: AstPath<Enriched<jorje.FieldMember>>,
  print: PrintFn,
): Doc {
  return path.call(print, "variableDecls");
}

function handleMethodMember(
  path: AstPath<Enriched<jorje.MethodMember>>,
  print: PrintFn,
): Doc {
  return path.call(print, "methodDecl");
}

function handleInnerClassMember(
  path: AstPath<Enriched<jorje.InnerClassMember>>,
  print: PrintFn,
): Doc {
  return path.call(print, "body");
}

function handleInnerEnumMember(
  path: AstPath<Enriched<jorje.InnerEnumMember>>,
  print: PrintFn,
): Doc {
  return path.call(print, "body");
}

function handleInnerInterfaceMember(
  path: AstPath<Enriched<jorje.InnerInterfaceMember>>,
  print: PrintFn,
): Doc {
  return path.call(print, "body");
}

function handleSelectCaseExpression(
  path: AstPath<Enriched<jorje.SelectCaseExpr>>,
  print: PrintFn,
): Doc {
  return path.call(print, "expr");
}

function handleWhenOperator(
  path: AstPath<Enriched<jorje.WhenOp>>,
  print: PrintFn,
): Doc {
  return path.call(print, "identifier");
}

function handleCaseOperator(
  path: AstPath<Enriched<jorje.CaseOp>>,
  print: PrintFn,
): Doc {
  return path.call(print, "identifier");
}

function handleGroupByExpression(
  path: AstPath<Enriched<jorje.GroupByExpr>>,
  print: PrintFn,
): Doc {
  return path.call(print, "field");
}

function handleGeolocationExpression(
  path: AstPath<Enriched<jorje.GeolocationExpr>>,
  print: PrintFn,
): Doc {
  return path.call(print, "expr");
}

function handleNumberLiteral(
  path: AstPath<Enriched<jorje.NumberLiteral>>,
  print: PrintFn,
): Doc {
  // The generated typings model `number` as a primitive, but jorje serializes
  // it as a boxed Double (`{ "$": number }`), so we navigate into "$". Cast to
  // the untyped AstPath to escape Prettier's key-checking against the typings.
  return (path as AstPath).call(print, "number", "$");
}

function handleNumberExpression(
  path: AstPath<Enriched<jorje.NumberExpr>>,
  print: PrintFn,
): Doc {
  return path.call(print, "expr");
}

function handleQueryLiteralExpression(
  path: AstPath<Enriched<jorje.QueryExprLiteralExpr>>,
  print: PrintFn,
): Doc {
  return path.call(print, "literal");
}

function handleApexExpression(
  path: AstPath<Enriched<jorje.ApexExpr>>,
  print: PrintFn,
): Doc {
  return path.call(print, "expr");
}

function handleVariableDeclaration(
  path: AstPath<Enriched<jorje.VariableDecl>>,
  print: PrintFn,
  options: ApexParserOptions,
): Doc {
  const value = path.node.assignment.value;
  return printAssignment(
    path,
    options,
    path.call(print, "name"),
    " =",
    value,
    () => path.call(print, "assignment", "value"),
  );
}

function handleNewStandard(
  path: AstPath<Enriched<jorje.NewStandard>>,
  print: PrintFn,
): Doc {
  return [path.call(print, "type"), printCallArguments(path, print)];
}

function handleNewKeyValue(
  path: AstPath<Enriched<jorje.NewKeyValue>>,
  print: PrintFn,
): Doc {
  const keyValueDocs: Doc[] = path.map(print, "keyValues");

  const parts: Doc[] = [];
  parts.push(path.call(print, "type"));
  parts.push("(");
  if (keyValueDocs.length > 0) {
    parts.push(softline);
    parts.push(join([",", line], keyValueDocs));
    parts.push(dedent(softline));
  }
  parts.push(")");
  return groupIndentConcat(parts);
}

function handleNameValueParameter(
  path: AstPath<Enriched<jorje.NameValueParameter>>,
  print: PrintFn,
  options: ApexParserOptions,
): Doc {
  return printAssignment(
    path,
    options,
    path.call(print, "name"),
    " =",
    path.node.value,
    () => path.call(print, "value"),
  );
}

function handleThisMethodCallExpression(
  path: AstPath<Enriched<jorje.ThisMethodCallExpr>>,
  print: PrintFn,
): Doc {
  return ["this", printCallArguments(path, print)];
}

function handleSuperMethodCallExpression(
  path: AstPath<Enriched<jorje.SuperMethodCallExpr>>,
  print: PrintFn,
): Doc {
  return ["super", printCallArguments(path, print)];
}

function handleJavaMethodCallExpression(
  path: AstPath<Enriched<jorje.JavaMethodCallExpr>>,
  print: PrintFn,
): Doc {
  return [
    "java:",
    join(".", path.map(print, "names")),
    printCallArguments(path, print),
  ];
}

function handleNestedExpression(
  path: AstPath<Enriched<jorje.NestedExpr>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push("(");
  parts.push(path.call(print, "expr"));
  parts.push(")");
  return parts;
}

function handleNewSetInit(
  path: AstPath<Enriched<jorje.NewSetInit>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  const expressionDoc: Doc = path.call(print, "expr", "value");

  // Type
  parts.push("Set");
  parts.push("<");
  parts.push(join([",", " "], path.map(print, "types")));
  parts.push(">");
  // Param
  parts.push("(");
  pushIfExist(parts, expressionDoc, [dedent(softline)], [softline]);
  parts.push(")");
  return groupIndentConcat(parts);
}

function handleNewSetLiteral(
  path: AstPath<Enriched<jorje.NewSetLiteral>>,
  print: PrintFn,
): Doc {
  const valueDocs: Doc[] = path.map(print, "values");

  const parts: Doc[] = [];
  // Type
  parts.push("Set");
  parts.push("<");
  parts.push(join([",", " "], path.map(print, "types")));
  parts.push(">");
  // Values
  parts.push("{");
  if (valueDocs.length > 0) {
    parts.push(line);
    parts.push(join([",", line], valueDocs));
    parts.push(dedent(line));
  }
  parts.push("}");
  return groupIndentConcat(parts);
}

function handleNewListInit(
  path: AstPath<Enriched<jorje.NewListInit>>,
  print: PrintFn,
): Doc {
  // We can declare lists in the following ways:
  // new Object[size];
  // new Object[] { value, ... };
  // new List<Object>(); // Provides AST consistency.
  // new List<Object>(size);

  // #262 - We use Object[size] if a literal number is provided.
  // We use List<Object>(param) otherwise.
  // This should provide compatibility for all known types without knowing
  // if the parameter is a variable (copy constructor) or literal size.
  const node = path.node;
  const expressionDoc: Doc = path.call(print, "expr", "value");
  const parts: Doc[] = [];
  const typeParts = path.map(print, "types");
  const initExpr = node.expr.value ? asConcrete(node.expr.value) : undefined;
  const hasLiteralNumberInitializer =
    typeParts.length &&
    typeParts[0] !== undefined &&
    typeof typeParts[0] !== "string" &&
    "length" in typeParts[0] &&
    typeParts[0].length < 4 &&
    initExpr?.["@class"] === APEX_TYPES.LITERAL_EXPRESSION &&
    initExpr.type.$ === "INTEGER";

  // Type
  if (!hasLiteralNumberInitializer) {
    parts.push("List<");
  }
  parts.push(join(".", typeParts));
  if (!hasLiteralNumberInitializer) {
    parts.push(">");
  }
  // Param
  parts.push(hasLiteralNumberInitializer ? "[" : "(");
  pushIfExist(parts, expressionDoc, [dedent(softline)], [softline]);
  parts.push(hasLiteralNumberInitializer ? "]" : ")");
  return groupIndentConcat(parts);
}

function handleNewMapInit(
  path: AstPath<Enriched<jorje.NewMapInit>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  const expressionDoc: Doc = path.call(print, "expr", "value");

  parts.push("Map");
  // Type
  parts.push("<");
  const typeDocs: Doc[] = path.map(print, "types");
  parts.push(join(", ", typeDocs));
  parts.push(">");
  parts.push("(");
  pushIfExist(parts, expressionDoc, [dedent(softline)], [softline]);
  parts.push(")");
  return groupIndentConcat(parts);
}

function handleNewMapLiteral(
  path: AstPath<Enriched<jorje.NewMapLiteral>>,
  print: PrintFn,
): Doc {
  const valueDocs: Doc[] = path.map(print, "pairs");

  const parts: Doc[] = [];
  // Type
  parts.push("Map");
  parts.push("<");
  parts.push(join(", ", path.map(print, "types")));
  parts.push(">");
  // Values
  parts.push("{");
  if (valueDocs.length > 0) {
    parts.push(line);
    parts.push(join([",", line], valueDocs));
    parts.push(dedent(line));
  }
  parts.push("}");
  return groupIndentConcat(parts);
}

function handleMapLiteralKeyValue(
  path: AstPath<Enriched<jorje.MapLiteralKeyValue>>,
  print: PrintFn,
  options: ApexParserOptions,
): Doc {
  return printAssignment(
    path,
    options,
    path.call(print, "key"),
    " =>",
    path.node.value,
    () => path.call(print, "value"),
  );
}

function handleNewListLiteral(
  path: AstPath<Enriched<jorje.NewListLiteral>>,
  print: PrintFn,
): Doc {
  const valueDocs: Doc[] = path.map(print, "values");

  const parts: Doc[] = [];
  // Type
  parts.push("List<");
  parts.push(join(".", path.map(print, "types")));
  parts.push(">");
  // Values
  parts.push("{");
  if (valueDocs.length > 0) {
    parts.push(line);
    parts.push(join([",", line], valueDocs));
    parts.push(dedent(line));
  }
  parts.push("}");
  return groupIndentConcat(parts);
}

function handleNewExpression(
  path: AstPath<Enriched<jorje.NewExpr>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push("new");
  parts.push(" ");
  parts.push(path.call(print, "creator"));
  return parts;
}

function handleIfElseBlock(
  path: AstPath<Enriched<jorje.IfElseBlock>>,
  print: PrintFn,
): Doc {
  const node = path.node;
  const parts: Doc[] = [];
  const ifBlockDocs: Doc[] = path.map(print, "ifBlocks");
  const elseBlockDoc: Doc = path.call(print, "elseBlock", "value");
  // There are differences when we handle block vs expression statements in
  // if bodies and else body. For expression statement, we need to add a
  // hardline after a statement vs a space for block statement. For example:
  // if (a)
  //   b = 1;
  // else if (c) {
  //   b = 2;
  // }
  const ifBlockContainsBlockStatement: boolean[] = node.ifBlocks.map(
    (ifBlock: jorje.IfBlock) =>
      ifBlock.stmnt["@class"] === APEX_TYPES.BLOCK_STATEMENT,
  );
  const ifBlockContainsLeadingOwnLineComments: boolean[] = node.ifBlocks.map(
    (ifBlock) =>
      asEnriched(ifBlock).comments?.some(
        (comment) => comment.leading && comment.placement === "ownLine",
      ) ?? false,
  );
  const ifBlockContainsTrailingComments: boolean[] = node.ifBlocks.map(
    (ifBlock) =>
      asEnriched(ifBlock).comments?.some((comment) => comment.trailing) ??
      false,
  );

  let lastIfBlockHardLineInserted = false;
  ifBlockDocs.forEach((ifBlockDoc: Doc, index: number) => {
    if (index > 0) {
      const shouldAddHardLineBeforeElseIf =
        !ifBlockContainsBlockStatement[index - 1] ||
        ifBlockContainsLeadingOwnLineComments[index] ||
        ifBlockContainsTrailingComments[index - 1];
      if (shouldAddHardLineBeforeElseIf) {
        parts.push(hardline);
      } else {
        parts.push(" ");
      }
    }
    parts.push(ifBlockDoc);
    // We also need to handle the last if block, since it might need to add
    // either a space or a hardline before the else block
    if (index === ifBlockDocs.length - 1 && elseBlockDoc) {
      if (ifBlockContainsBlockStatement[index]) {
        parts.push(" ");
      } else {
        parts.push(hardline);
        lastIfBlockHardLineInserted = true;
      }
    }
  });
  if (elseBlockDoc) {
    const elseBlockContainsLeadingOwnLineComments = asEnriched(
      node.elseBlock?.value,
    )?.comments?.some(
      (comment) => comment.leading && comment.placement === "ownLine",
    );
    const lastIfBlockContainsTrailingComments =
      ifBlockContainsTrailingComments[
        ifBlockContainsTrailingComments.length - 1
      ];
    const shouldAddHardLineBeforeElse =
      !lastIfBlockHardLineInserted &&
      (elseBlockContainsLeadingOwnLineComments ||
        lastIfBlockContainsTrailingComments);
    if (shouldAddHardLineBeforeElse) {
      parts.push(hardline);
    }
    parts.push(elseBlockDoc);
  }
  return groupConcat(parts);
}

function handleIfBlock(path: AstPath<EnrichedIfBlock>, print: PrintFn): Doc {
  const node = path.node;
  const statementType: Doc = path.call(print, "stmnt", "@class");
  const statementDoc: Doc = path.call(print, "stmnt");

  const parts: Doc[] = [];
  const conditionParts = [];
  if (node.ifBlockIndex > 0) {
    parts.push("else");
    parts.push(" ");
  }
  parts.push("if");
  parts.push(" ");
  // Condition expression
  conditionParts.push("(");
  conditionParts.push(softline);
  conditionParts.push(path.call(print, "expr"));
  conditionParts.push(dedent(softline));
  conditionParts.push(")");
  parts.push(groupIndentConcat(conditionParts));
  // Body block
  if (statementType === APEX_TYPES.BLOCK_STATEMENT) {
    parts.push(" ");
    pushIfExist(parts, statementDoc);
  } else {
    pushIfExist(parts, group(indent([hardline, statementDoc])));
  }
  return parts;
}

function handleElseBlock(
  path: AstPath<Enriched<jorje.ElseBlock>>,
  print: PrintFn,
): Doc {
  const statementType: Doc = path.call(print, "stmnt", "@class");
  const statementDoc: Doc = path.call(print, "stmnt");

  const parts: Doc[] = [];
  parts.push("else");
  // Body block
  if (statementType === APEX_TYPES.BLOCK_STATEMENT) {
    parts.push(" ");
    pushIfExist(parts, statementDoc);
  } else {
    pushIfExist(parts, group(indent([hardline, statementDoc])));
  }
  return parts;
}

// ===== Ternaries (port of Prettier's ternary-old.js) =====
// https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/src/language-js/print/ternary-old.js#L188

function isTernary(node: { "@class": string } | null | undefined): boolean {
  return node?.["@class"] === APEX_TYPES.TERNARY_EXPRESSION;
}

/** Whether `key` holds the object of a member access or call on `parent`. */
function isChainObjectKey(
  parent: { "@class": string } | null,
  key: PropertyKey | null,
): boolean {
  if (!isChainNode(parent)) {
    return false;
  }
  return parent?.["@class"] === APEX_TYPES.ARRAY_EXPRESSION
    ? key === "expr"
    : key === "dottedExpr";
}

/**
 * Port of `shouldExtraIndentForConditionalExpression`: a ternary heading a
 * chain that is the value of an assignment, return, etc. goes on its own
 * lines inside the parentheses:
 * ```
 * x = (
 *   valid
 *     ? a
 *     : b
 * ).prop;
 * ```
 * https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/src/language-js/print/ternary-old.js#L138
 */
function shouldExtraIndentTernary(path: AstPath): boolean {
  let enclosing = getEnclosing(path);
  let isChainHead = false;
  while (isChainObjectKey(enclosing.parent, enclosing.key)) {
    isChainHead = true;
    enclosing = getEnclosing(path, true, enclosing.depth);
  }
  if (!isChainHead) {
    return false;
  }
  const { parent, key } = enclosing;
  switch (parent?.["@class"]) {
    case APEX_TYPES.ASSIGNMENT_EXPRESSION:
      return key === "right";
    case APEX_TYPES.VARIABLE_DECLARATION:
      return key === "assignment";
    case APEX_TYPES.RETURN_STATEMENT:
    case APEX_TYPES.THROW_STATEMENT:
    case APEX_TYPES.PREFIX_EXPRESSION:
      return key === "expr";
    default:
      return false;
  }
}

function handleTernaryExpression(
  path: AstPath<Enriched<jorje.TernaryExpr>>,
  print: PrintFn,
  options: ApexParserOptions,
): Doc {
  const { parent, key } = getEnclosing(path);
  const isParentTest = isTernary(parent) && key === "condition";
  const isNestedBranch = isTernary(parent) && !isParentTest;

  // Align branches with the first character after `? ` and `: `, so that
  // what they contain lines up with them.
  const printBranch = (branchKey: "trueExpr" | "falseExpr"): Doc =>
    options.useTabs
      ? indent(path.call(print, branchKey))
      : align(2, path.call(print, branchKey));
  const part: Doc[] = [
    line,
    "? ",
    printBranch("trueExpr"),
    line,
    ": ",
    printBranch("falseExpr"),
  ];
  // A ternary in the true branch of another one is indented a little less,
  // so its branches don't line up with the outer ones.
  const parts: Doc =
    !isNestedBranch || key === "falseExpr"
      ? part
      : options.useTabs
        ? dedent(indent(part))
        : align(Math.max(0, options.tabWidth - 2), part);

  const conditionDoc: Doc = path.call(print, "condition");
  const shouldExtraIndent = shouldExtraIndentTernary(path);
  // `(a ? b : c).foo()`: break before the closing paren so `.foo()` follows
  // it directly.
  const breakClosingParen =
    key === "dottedExpr" && isChainNode(parent) && !shouldExtraIndent;
  const contents: Doc = [
    isTernary(parent) && key === "falseExpr"
      ? align(2, conditionDoc)
      : conditionDoc,
    isNestedBranch ? parts : indent(parts),
    breakClosingParen ? softline : "",
  ];
  // The outermost ternary of a chain of them owns the group.
  const result = isNestedBranch ? contents : group(contents);
  return isParentTest || shouldExtraIndent
    ? group([indent([softline, result]), softline])
    : result;
}

function handleInstanceOfExpression(
  path: AstPath<Enriched<jorje.InstanceOf>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push(path.call(print, "expr"));
  parts.push(" ");
  parts.push("instanceof");
  parts.push(" ");
  parts.push(path.call(print, "type"));
  return parts;
}

function handlePackageVersionExpression(
  path: AstPath<Enriched<jorje.PackageVersionExpr>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push("Package.Version.");
  parts.push(path.call(print, "version"));
  return parts;
}

function handleStructuredVersion(
  path: AstPath<Enriched<jorje.StructuredVersion>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push(path.call(print, "major"));
  parts.push(".");
  parts.push(path.call(print, "minor"));
  return parts;
}

function handleCastExpression(
  path: AstPath<Enriched<jorje.CastExpr>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push("(");
  parts.push(path.call(print, "type"));
  parts.push(")");
  parts.push(" ");
  parts.push(path.call(print, "expr"));
  return parts;
}

function handleExpressionStatement(
  path: AstPath<Enriched<jorje.ExpressionStmnt>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push(path.call(print, "expr"));
  parts.push(";");
  return parts;
}

// SOSL
function handleSoslExpression(
  path: AstPath<Enriched<jorje.SoslExpr>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push("[");
  parts.push(softline);
  parts.push(path.call(print, "search"));
  parts.push(dedent(softline));
  parts.push("]");
  return label(QUERY_LABEL, groupIndentConcat(parts));
}

function handleFindClause(
  path: AstPath<Enriched<jorje.FindClause>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push(indentConcat(["FIND", line, path.call(print, "search")]));
  return groupConcat(parts);
}

function handleFindValue(
  childClass: string,
  path: AstPath,
  print: PrintFn,
): Doc {
  let doc: Doc;
  const cls = childClass as jorje.FindValue["@class"];
  switch (cls) {
    case APEX_TYPES.FIND_VALUE_STRING:
      doc = ["'", path.call(print, "value"), "'"];
      break;
    case APEX_TYPES.FIND_VALUE_EXPRESSION:
      doc = path.call(print, "expr");
      break;
    default:
      return assertNever(cls);
  }
  return doc;
}

function handleInClause(
  path: AstPath<Enriched<jorje.InClause>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push("IN");
  parts.push(" ");
  parts.push((path.call(print, "scope") as string).toUpperCase());
  parts.push(" ");
  parts.push("FIELDS");
  return parts;
}

function handleDivisionClause(
  path: AstPath<Enriched<jorje.WithDivisionClause>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push("WITH DIVISION = ");
  parts.push(path.call(print, "value"));
  return parts;
}

function handleDivisionValue(
  childClass: string,
  path: AstPath,
  print: PrintFn,
): Doc {
  let doc: Doc;
  const cls = childClass as jorje.DivisionValue["@class"];
  switch (cls) {
    case APEX_TYPES.DIVISION_VALUE_LITERAL:
      doc = ["'", path.call(print, "literal"), "'"];
      break;
    case APEX_TYPES.DIVISION_VALUE_EXPRESSION:
      doc = path.call(print, "expr");
      break;
    default:
      return assertNever(cls);
  }
  return doc;
}

function handleSearchWithClause(
  path: AstPath<Enriched<jorje.SearchWithClause>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push("WITH");
  parts.push(" ");
  parts.push(path.call(print, "name"));
  parts.push(path.call(print, "value", "value"));
  return parts;
}

function handleSearchWithClauseValue(
  childClass: string,
  path: AstPath,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  let valueDocs: Doc[];
  const cls = childClass as jorje.SearchWithClauseValue["@class"];
  switch (cls) {
    case APEX_TYPES.SEARCH_WITH_CLAUSE_VALUE_STRING:
      valueDocs = path.map(print, "values");
      if (valueDocs.length === 1 && valueDocs[0] !== undefined) {
        parts.push(" = ");
        parts.push(valueDocs[0]);
      } else {
        parts.push(" IN ");
        parts.push("(");
        parts.push(softline);
        parts.push(join([",", line], valueDocs));
        parts.push(dedent(softline));
        parts.push(")");
      }
      break;
    case APEX_TYPES.SEARCH_WITH_CLAUSE_VALUE_TARGET:
      parts.push("(");
      parts.push(path.call(print, "target"));
      parts.push(" = ");
      parts.push(path.call(print, "value"));
      parts.push(")");
      break;
    case APEX_TYPES.SEARCH_WITH_CLAUSE_VALUE_TRUE:
      parts.push(" = ");
      parts.push("true");
      break;
    case APEX_TYPES.SEARCH_WITH_CLAUSE_VALUE_FALSE:
      parts.push(" = ");
      parts.push("false");
      break;
    default:
      return assertNever(cls);
  }
  return groupIndentConcat(parts);
}

function handleReturningClause(
  path: AstPath<Enriched<jorje.ReturningClause>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push(
    indentConcat([
      "RETURNING",
      line,
      join([",", line], path.map(print, "exprs")),
    ]),
  );
  return groupConcat(parts);
}

function handleReturningExpression(
  path: AstPath<Enriched<jorje.ReturningExpr>>,
  print: PrintFn,
): Doc {
  const selectDoc: Doc = path.call(print, "select", "value");

  const parts: Doc[] = [];
  parts.push(path.call(print, "name"));
  if (selectDoc) {
    parts.push("(");
    parts.push(path.call(print, "select", "value"));
    parts.push(softline);
    parts.push(")");
  }
  return groupConcat(parts);
}

function handleReturningSelectExpression(
  path: AstPath<Enriched<jorje.ReturningSelectExpr>>,
  print: PrintFn,
): Doc {
  const fieldDocs: Doc[] = path.map(print, "fields");

  const parts: Doc[] = [];
  parts.push(join([",", line], fieldDocs));

  pushIfExist(parts, path.call(print, "where", "value"));
  pushIfExist(parts, path.call(print, "using", "value"));
  pushIfExist(parts, path.call(print, "orderBy", "value"));
  pushIfExist(parts, path.call(print, "limit", "value"));
  pushIfExist(parts, path.call(print, "offset", "value"));
  pushIfExist(parts, path.call(print, "bind", "value"));
  return groupIndentConcat([softline, join(line, parts)]);
}

function handleSearch(
  path: AstPath<Enriched<jorje.Search>>,
  print: PrintFn,
): Doc {
  const node = path.node;
  const withDocs: Doc[] = path.map(print, "withs");

  const parts: Doc[] = [];
  parts.push(path.call(print, "find"));
  pushIfExist(parts, path.call(print, "in", "value"));
  pushIfExist(parts, path.call(print, "returning", "value"));
  pushIfExist(parts, path.call(print, "division", "value"));
  pushIfExist(parts, path.call(print, "dataCategory", "value"));
  pushIfExist(parts, path.call(print, "limit", "value"));
  pushIfExist(parts, path.call(print, "updateStats", "value"));
  pushIfExist(parts, path.call(print, "using", "value"));
  if (withDocs.length > 0) {
    parts.push(join(line, withDocs));
  }

  return join(node.forcedHardline ? hardline : line, parts);
}

// SOQL
function handleSoqlExpression(
  path: AstPath<Enriched<jorje.SoqlExpr>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push("[");
  parts.push(softline);
  parts.push(path.call(print, "query"));
  parts.push(dedent(softline));
  parts.push("]");
  return label(QUERY_LABEL, groupIndentConcat(parts));
}

function handleSelectInnerQuery(
  path: AstPath<Enriched<jorje.SelectInnerQuery>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push("(");
  parts.push(softline);
  parts.push(path.call(print, "query"));
  parts.push(dedent(softline));
  parts.push(")");
  const aliasDoc: Doc = path.call(print, "alias", "value");
  pushIfExist(parts, aliasDoc, null, [" "]);

  return groupIndentConcat(parts);
}

function handleWhereInnerExpression(
  path: AstPath<Enriched<jorje.WhereInnerExpr>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push(path.call(print, "field"));
  parts.push(" ");
  parts.push(path.call(print, "op"));
  parts.push(" ");
  parts.push("(");
  parts.push(softline);
  parts.push(path.call(print, "inner"));
  parts.push(dedent(softline));
  parts.push(")");
  return groupIndentConcat(parts);
}

function handleQuery(
  path: AstPath<Enriched<jorje.Query>>,
  print: PrintFn,
): Doc {
  const node = path.node;
  const withIdentifierDocs: Doc[] = path.map(print, "withIdentifiers");
  const parts: Doc[] = [];
  parts.push(path.call(print, "select"));
  parts.push(path.call(print, "from"));
  pushIfExist(parts, path.call(print, "where", "value"));
  pushIfExist(parts, path.call(print, "with", "value"));
  if (withIdentifierDocs.length > 0) {
    parts.push(join(" ", withIdentifierDocs));
  }
  pushIfExist(parts, path.call(print, "groupBy", "value"));
  pushIfExist(parts, path.call(print, "orderBy", "value"));
  pushIfExist(parts, path.call(print, "limit", "value"));
  pushIfExist(parts, path.call(print, "offset", "value"));
  pushIfExist(parts, path.call(print, "bind", "value"));
  pushIfExist(parts, path.call(print, "tracking", "value"));
  pushIfExist(parts, path.call(print, "updateStats", "value"));
  pushIfExist(parts, path.call(print, "setOptions", "value"));
  pushIfExist(parts, path.call(print, "options", "value"));
  return join(node.forcedHardline ? hardline : line, parts);
}

function handleBindClause(
  path: AstPath<Enriched<jorje.BindClause>>,
  print: PrintFn,
): Doc {
  const expressionDocs: Doc[] = path.map(print, "exprs");
  const parts: Doc[] = [];
  parts.push("BIND");
  parts.push(" ");
  parts.push(join(", ", expressionDocs));
  return parts;
}

function handleBindExpression(
  path: AstPath<Enriched<jorje.BindExpr>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push(path.call(print, "field"));
  parts.push(" ");
  parts.push("=");
  parts.push(" ");
  parts.push(path.call(print, "value"));
  return parts;
}

function handleCaseExpression(
  path: AstPath<Enriched<jorje.CaseExpr>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  const whenBranchDocs: Doc[] = path.map(print, "whenBranches");
  const elseBranchDoc: Doc = path.call(print, "elseBranch", "value");
  parts.push("TYPEOF");
  parts.push(" ");
  parts.push(path.call(print, "op"));
  parts.push(hardline);
  parts.push(join(line, whenBranchDocs));
  if (elseBranchDoc) {
    parts.push(line);
    parts.push(elseBranchDoc);
  }
  parts.push(dedent(softline));
  parts.push("END");
  return groupIndentConcat(parts);
}

function handleWhenExpression(
  path: AstPath<Enriched<jorje.WhenExpr>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push("WHEN");
  parts.push(" ");
  parts.push(path.call(print, "op"));
  parts.push(" ");
  parts.push("THEN");
  parts.push(line);
  const identifierDocs: Doc[] = path.map(print, "identifiers");
  parts.push(join([",", line], identifierDocs));
  parts.push(dedent(softline));
  return groupIndentConcat(parts);
}

function handleElseExpression(
  path: AstPath<Enriched<jorje.ElseExpr>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push("ELSE");
  parts.push(" ");
  const identifierDocs: Doc[] = path.map(print, "identifiers");
  parts.push(join([",", line], identifierDocs));
  parts.push(dedent(softline));
  return groupIndentConcat(parts);
}

function handleColumnClause(
  path: AstPath<Enriched<jorje.SelectColumnClause>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push(
    indentConcat(["SELECT", line, join([",", line], path.map(print, "exprs"))]),
  );
  return groupConcat(parts);
}

function handleColumnExpression(
  path: AstPath<Enriched<jorje.SelectColumnExpr>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push(path.call(print, "field"));
  pushIfExist(parts, path.call(print, "alias", "value"), null, [" "]);
  return groupConcat(parts);
}

function handleFieldIdentifier(
  path: AstPath<Enriched<jorje.FieldIdentifier>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  const entity: Doc = path.call(print, "entity", "value");
  if (entity) {
    parts.push(entity);
    parts.push(".");
  }
  parts.push(path.call(print, "field"));
  return parts;
}

function handleField(
  path: AstPath<Enriched<jorje.Field>>,
  print: PrintFn,
): Doc {
  const functionOneDoc: Doc = path.call(print, "function1", "value");
  const functionTwoDoc: Doc = path.call(print, "function2", "value");
  const fieldDoc = path.call(print, "field");

  if (functionOneDoc && functionTwoDoc) {
    return [
      functionOneDoc,
      "(",
      groupIndentConcat([
        softline,
        functionTwoDoc,
        "(",
        groupIndentConcat([softline, fieldDoc, dedent(softline)]),
        ")",
        dedent(softline),
      ]),
      ")",
    ];
  }
  if (functionOneDoc && !functionTwoDoc) {
    return [
      functionOneDoc,
      "(",
      groupIndentConcat([softline, fieldDoc, dedent(softline)]),
      ")",
    ];
  }
  return fieldDoc;
}

function handleFromClause(
  path: AstPath<Enriched<jorje.FromClause>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push(
    indentConcat(["FROM", line, join(", ", path.map(print, "exprs"))]),
  );
  return groupConcat(parts);
}

function handleFromExpression(
  path: AstPath<Enriched<jorje.FromExpr>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push(path.call(print, "table"));
  pushIfExist(parts, path.call(print, "alias", "value"), null, [" "]);
  pushIfExist(
    parts,
    path.call(print, "using", "value"),
    [dedent(softline)],
    [line],
  );
  return groupIndentConcat(parts);
}

function handleWhereClause(
  path: AstPath<Enriched<jorje.WhereClause>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push(indentConcat(["WHERE", line, path.call(print, "expr")]));
  return groupConcat(parts);
}

function handleSelectDistanceExpression(
  path: AstPath<Enriched<jorje.SelectDistanceExpr>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push(path.call(print, "expr"));
  parts.push(" ");
  parts.push(path.call(print, "alias", "value"));
  return groupConcat(parts);
}

function handleWhereDistanceExpression(
  path: AstPath<Enriched<jorje.WhereDistanceExpr>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push(path.call(print, "distance"));
  parts.push(" ");
  parts.push(path.call(print, "op"));
  parts.push(" ");
  parts.push(path.call(print, "expr"));
  return groupConcat(parts);
}

function handleDistanceFunctionExpression(
  path: AstPath<Enriched<jorje.DistanceFunctionExpr>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  const distanceDocs: Doc[] = [];
  parts.push("DISTANCE");
  parts.push("(");
  parts.push(softline);
  distanceDocs.push(path.call(print, "field"));
  distanceDocs.push(path.call(print, "location"));
  distanceDocs.push(`'${path.call(print, "unit")}'`);
  parts.push(join([",", line], distanceDocs));
  parts.push(dedent(softline));
  parts.push(")");
  return groupIndentConcat(parts);
}

function handleWhereFormulaExpression(
  path: AstPath<Enriched<jorje.WhereFormulaExpr>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push(path.call(print, "formula"));
  parts.push(" ");
  parts.push(path.call(print, "op"));
  parts.push(" ");
  parts.push(path.call(print, "expr"));
  return groupConcat(parts);
}

function handleFormulaFunctionExpression(
  path: AstPath<Enriched<jorje.FormulaFunctionExpr>>,
  _print: PrintFn,
  options: prettier.ParserOptions,
): Doc {
  // The formula is an opaque string expression that jorje does not parse, so
  // we print its body verbatim from the source. The node location spans the
  // whole `FORMULA('...')` call. We uppercase the `FORMULA` keyword to stay
  // consistent with the other SOQL functions (e.g. DISTANCE, GEOLOCATION).
  const node = path.node;
  const source = options.originalText.slice(
    node.loc.startIndex,
    node.loc.endIndex,
  );
  return source.replace(/^formula/i, "FORMULA");
}

function handleGeolocationLiteral(
  path: AstPath<Enriched<jorje.GeolocationLiteral>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  const childParts: Doc[] = [];
  parts.push("GEOLOCATION");
  parts.push("(");
  childParts.push(path.call(print, "latitude"));
  childParts.push(path.call(print, "longitude"));
  parts.push(join([",", line], childParts));
  parts.push(dedent(softline));
  parts.push(")");
  return groupIndentConcat(parts);
}

function handleWithValue(
  path: AstPath<Enriched<jorje.WithValue>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push("WITH");
  parts.push(" ");
  parts.push(path.call(print, "name"));
  parts.push(" ");
  parts.push("=");
  parts.push(" ");
  parts.push(path.call(print, "expr"));
  return parts;
}

function handleWithIdentifierTuple(
  path: AstPath<Enriched<jorje.WithIdentifierTuple>>,
  print: PrintFn,
): Doc {
  const keyValueDocs: Doc[] = path.map(print, "keyValues");
  return groupIndentConcat([
    "WITH",
    " ",
    path.call(print, "identifier"),
    "(",
    softline,
    join([",", line], keyValueDocs),
    dedent(softline),
    ")",
  ]);
}

function handleWithKeyValue(
  childClass: string,
  path: AstPath,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push(path.call(print, "identifier"));
  parts.push(" ");
  parts.push("=");
  parts.push(" ");
  const cls = childClass as jorje.WithKeyValue["@class"];
  switch (cls) {
    case APEX_TYPES.WITH_KEY_VALUE_STRING:
      // The string value is stored unquoted, so we re-add the single quotes.
      parts.push("'");
      parts.push(path.call(print, "value"));
      parts.push("'");
      break;
    case APEX_TYPES.WITH_KEY_VALUE_BOOLEAN:
    case APEX_TYPES.WITH_KEY_VALUE_NUMBER:
      // Boolean and number values print themselves verbatim.
      parts.push(path.call(print, "value"));
      break;
    default:
      return assertNever(cls);
  }
  return parts;
}

function handleWithDataCategories(
  path: AstPath<Enriched<jorje.WithDataCategories>>,
  print: PrintFn,
): Doc {
  const categoryDocs: Doc[] = path.map(print, "categories");

  // Only AND logical operator is supported
  // https://developer.salesforce.com/docs/atlas.en-us.soql_sosl.meta/soql_sosl/sforce_api_calls_soql_select_with_datacategory.htm
  return groupIndentConcat([
    "WITH DATA CATEGORY",
    line,
    join([line, "AND", " "], categoryDocs),
  ]);
}

function handleDataCategory(
  path: AstPath<Enriched<jorje.DataCategory>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  let categoryDocs: Doc[] = path.map(print, "categories");
  categoryDocs = categoryDocs.filter((doc: Doc) => doc);
  parts.push(path.call(print, "type"));
  parts.push(" ");
  parts.push(path.call(print, "op"));
  parts.push(" ");
  if (categoryDocs.length > 1) {
    parts.push("(");
  }
  parts.push(softline);
  parts.push(join([",", line], categoryDocs));
  parts.push(dedent(softline));
  if (categoryDocs.length > 1) {
    parts.push(")");
  }
  return groupIndentConcat(parts);
}

function handleDataCategoryOperator(childClass: string): Doc {
  return DATA_CATEGORY[childClass as jorje.DataCategoryOperator["@class"]];
}

function handleWhereCalcExpression(
  path: AstPath<Enriched<jorje.WhereCalcExpr>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push(path.call(print, "field1"));
  parts.push(" ");
  parts.push(path.call(print, "calc"));
  parts.push(" ");
  parts.push(path.call(print, "field2"));
  parts.push(" ");
  parts.push(path.call(print, "op"));
  parts.push(" ");
  parts.push(path.call(print, "expr"));
  return groupConcat(parts);
}

function handleWhereOperationExpression(
  path: AstPath<Enriched<jorje.WhereOpExpr>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push(path.call(print, "field"));
  parts.push(" ");
  parts.push(path.call(print, "op"));
  parts.push(" ");
  parts.push(path.call(print, "expr"));
  return groupConcat(parts);
}

function handleWhereOperationExpressions(
  path: AstPath<Enriched<jorje.WhereOpExprs>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push(path.call(print, "field"));
  parts.push(" ");
  parts.push(path.call(print, "op"));
  parts.push(" ");
  parts.push("(");
  parts.push(
    indentConcat([
      softline,
      join([",", line], path.map(print, "expr")),
      dedent(softline),
    ]),
  );
  parts.push(")");
  return groupConcat(parts);
}

function handleWhereQueryLiteral(
  _childClass: string,
  path: AstPath,
  print: PrintFn,
  options: ApexParserOptions,
): Doc {
  // Switch on the node's own `@class` (identical to `childClass`) so the
  // subtype-specific reads below — `node.literal`, `node.loc` — narrow.
  const node = asConcrete<jorje.QueryLiteral>(path.getNode());

  let doc: Doc;
  switch (node["@class"]) {
    case APEX_TYPES.QUERY_LITERAL_STRING:
      doc = ["'", node.literal, "'"];
      break;
    case APEX_TYPES.QUERY_LITERAL_NULL:
      doc = "NULL";
      break;
    case APEX_TYPES.QUERY_LITERAL_TRUE:
      doc = "TRUE";
      break;
    case APEX_TYPES.QUERY_LITERAL_FALSE:
      doc = "FALSE";
      break;
    case APEX_TYPES.QUERY_LITERAL_NUMBER:
      doc = path.call(print, "literal", "$");
      break;
    case APEX_TYPES.QUERY_LITERAL_DATE_TIME:
    case APEX_TYPES.QUERY_LITERAL_TIME:
      doc = options.originalText.slice(node.loc.startIndex, node.loc.endIndex);
      break;
    case APEX_TYPES.QUERY_LITERAL_DATE_FORMULA:
      doc = path.call(print, "dateFormula");
      break;
    case APEX_TYPES.QUERY_LITERAL_DATE:
    case APEX_TYPES.QUERY_LITERAL_MULTI_CURRENCY:
      doc = path.call(print, "literal");
      break;
    default:
      return assertNever(node["@class"]);
  }
  return doc;
}

function handleWhereCompoundExpression(
  path: AstPath<Enriched<jorje.WhereCompoundExpr>>,
  print: PrintFn,
): Doc {
  const node = path.node;
  const parentNode = getParentNode(path);
  const isNestedExpression =
    parentNode?.["@class"] === APEX_TYPES.WHERE_COMPOUND_EXPRESSION ||
    parentNode?.["@class"] === APEX_TYPES.WHERE_UNARY_EXPRESSION;
  const nodeOp = node.op["@class"];
  const isSamePrecedenceWithParent =
    parentNode != null &&
    "op" in parentNode &&
    parentNode.op &&
    nodeOp === parentNode.op["@class"];

  const operatorDoc: Doc = path.call(print, "op");
  const expressionDocs: Doc[] = path.map(print, "expr");
  if (!isNestedExpression || isSamePrecedenceWithParent) {
    return join([line, operatorDoc, " "], expressionDocs);
  }
  // A parenthesized group breaks on its own and hangs its continuation
  // lines one level deeper, like Prettier's `a && (b ||\n    c)`.
  const [firstDoc, ...restDocs] = expressionDocs;
  // A line comment after the last condition would otherwise be printed after
  // the `)` and attach outside the group on the next format.
  const closingLine = hasTrailingLineComment(node.expr.at(-1))
    ? softline
    : "";
  return group([
    "(",
    firstDoc ?? "",
    indent(restDocs.map((doc) => [line, operatorDoc, " ", doc])),
    closingLine,
    ")",
  ]);
}

function handleWhereUnaryExpression(
  path: AstPath<Enriched<jorje.WhereUnaryExpr>>,
  print: PrintFn,
): Doc {
  const parentNode = getParentNode(path);
  const isNestedExpression =
    parentNode?.["@class"] === APEX_TYPES.WHERE_COMPOUND_EXPRESSION ||
    parentNode?.["@class"] === APEX_TYPES.WHERE_UNARY_EXPRESSION;
  const parts: Doc[] = [];
  if (isNestedExpression) {
    parts.push("(");
  }
  parts.push(path.call(print, "op"));
  parts.push(" ");
  parts.push(path.call(print, "expr"));
  if (isNestedExpression) {
    parts.push(")");
  }
  return parts;
}

function handleColonExpression(
  path: AstPath<Enriched<jorje.ColonExpr>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push(":");
  parts.push(path.call(print, "expr"));
  return parts;
}

function handleOrderByClause(
  path: AstPath<Enriched<jorje.OrderByClause>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push("ORDER BY");
  parts.push(indentConcat([line, join([",", line], path.map(print, "exprs"))]));
  return groupConcat(parts);
}

function handleOrderByExpression(
  childClass: string,
  path: AstPath,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  let expressionField: string;
  const cls = childClass as jorje.OrderByExpr["@class"];
  switch (cls) {
    case APEX_TYPES.ORDER_BY_EXPRESSION_DISTANCE:
      expressionField = "distance";
      break;
    case APEX_TYPES.ORDER_BY_EXPRESSION_VALUE:
      expressionField = "field";
      break;
    default:
      return assertNever(cls);
  }
  parts.push(path.call(print, expressionField));

  const orderDoc: Doc = path.call(print, "order");
  if (orderDoc) {
    parts.push(" ");
    parts.push(orderDoc);
  }
  const nullOrderDoc: Doc = path.call(print, "nullOrder");
  if (nullOrderDoc) {
    parts.push(" ");
    parts.push(nullOrderDoc);
  }
  return parts;
}

function handleOrderOperation(
  childClass: string,
  path: AstPath,
  _print: PrintFn,
  opts: prettier.ParserOptions,
): Doc {
  const loc = opts.locStart(path.getNode());
  if (loc) {
    return ORDER[childClass as jorje.Order["@class"]];
  }
  return "";
}

function handleNullOrderOperation(
  childClass: string,
  path: AstPath,
  _print: PrintFn,
  opts: prettier.ParserOptions,
): Doc {
  const loc = opts.locStart(path.getNode());
  if (loc) {
    return ORDER_NULL[childClass as jorje.OrderNull["@class"]];
  }
  return "";
}

function handleGroupByClause(
  path: AstPath<Enriched<jorje.GroupByClause>>,
  print: PrintFn,
): Doc {
  const expressionDocs: Doc[] = path.map(print, "exprs");
  const typeDoc: Doc = path.call(print, "type", "value");
  const havingDoc: Doc = path.call(print, "having", "value");

  const parts: Doc[] = [];
  parts.push("GROUP BY");
  if (typeDoc) {
    parts.push(" ");
    parts.push(typeDoc);
    parts.push("(");
    parts.push(softline);
  } else {
    parts.push(line);
  }
  parts.push(join([",", line], expressionDocs));
  if (typeDoc) {
    parts.push(dedent(softline));
    parts.push(")");
  }
  // #286 - HAVING is part of the GROUP BY node, however we want them to behave
  // like part a query node, because it makes sense to have it on the same
  // indentation as the GROUP BY node.
  if (havingDoc) {
    return [groupIndentConcat(parts), line, group(havingDoc)];
  }
  return groupIndentConcat(parts);
}

function handleGroupByType(childClass: string): Doc {
  let doc: Doc;
  const cls = childClass as jorje.GroupByType["@class"];
  switch (cls) {
    case APEX_TYPES.GROUP_BY_TYPE_ROLL_UP:
      doc = "ROLLUP";
      break;
    case APEX_TYPES.GROUP_BY_TYPE_CUBE:
      doc = "CUBE";
      break;
    default:
      return assertNever(cls);
  }
  return doc;
}

function handleHavingClause(
  path: AstPath<Enriched<jorje.HavingClause>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push("HAVING");
  parts.push(line);
  parts.push(path.call(print, "expr"));
  return groupIndentConcat(parts);
}

function handleQueryUsingClause(
  path: AstPath<Enriched<jorje.QueryUsingClause>>,
  print: PrintFn,
): Doc {
  const expressionDocs: Doc[] = path.map(print, "exprs");
  const parts: Doc[] = [];
  parts.push("USING");
  parts.push(line);
  parts.push(join([",", line], expressionDocs));
  parts.push(dedent(softline));
  return groupIndentConcat(parts);
}

function handleUsingExpression(
  childClass: string,
  path: AstPath,
  print: PrintFn,
): Doc {
  let doc: Doc;
  const cls = childClass as jorje.UsingExpr["@class"];
  switch (cls) {
    case APEX_TYPES.USING_EXPRESSION_USING:
      doc = [
        path.call(print, "name", "value"),
        " ",
        path.call(print, "field", "value"),
      ];
      break;
    case APEX_TYPES.USING_EXPRESSION_USING_EQUALS:
      doc = [
        path.call(print, "name", "value"),
        " = ",
        path.call(print, "field", "value"),
      ];
      break;
    case APEX_TYPES.USING_EXPRESSION_USING_ID:
      doc = [
        path.call(print, "name"),
        "(",
        path.call(print, "id"),
        " = ",
        path.call(print, "field"),
        ")",
      ];
      break;
    default:
      return assertNever(cls);
  }
  return doc;
}

function handleTrackingType(childClass: string): Doc {
  let doc: Doc;
  const cls = childClass as jorje.TrackingType["@class"];
  switch (cls) {
    case APEX_TYPES.TRACKING_TYPE_FOR_VIEW:
      doc = "FOR VIEW";
      break;
    case APEX_TYPES.TRACKING_TYPE_FOR_REFERENCE:
      doc = "FOR REFERENCE";
      break;
    default:
      return assertNever(cls);
  }
  return doc;
}

function handleQueryOption(childClass: string): Doc {
  let doc: Doc;
  const cls = childClass as jorje.QueryOption["@class"];
  switch (cls) {
    case APEX_TYPES.QUERY_OPTION_LOCK_ROWS:
      doc = "FOR UPDATE";
      break;
    case APEX_TYPES.QUERY_OPTION_INCLUDE_DELETED:
      doc = "ALL ROWS";
      break;
    default:
      return assertNever(cls);
  }
  return doc;
}

function handleUpdateStatsClause(
  path: AstPath<Enriched<jorje.UpdateStatsClause>>,
  print: PrintFn,
): Doc {
  const optionDocs: Doc[] = path.map(print, "options");
  const parts: Doc[] = [];
  parts.push("UPDATE");
  parts.push(line);
  parts.push(join([",", line], optionDocs));
  parts.push(dedent(softline));
  return groupIndentConcat(parts);
}

function handleSetOptionsClause(
  path: AstPath<Enriched<jorje.SetOptionsClause>>,
  print: PrintFn,
): Doc {
  // jorje models the OPTIONS keyword as an identifier, so it keeps its source
  // casing. Uppercase it like other SOQL keywords, unless comments attached to
  // it turned the doc into something other than a plain string.
  const identifierDoc: Doc = path.call(print, "identifier");
  const parts: Doc[] = [];
  parts.push("SET");
  parts.push(" ");
  parts.push(
    typeof identifierDoc === "string"
      ? identifierDoc.toUpperCase()
      : identifierDoc,
  );
  parts.push(" ");
  parts.push(path.call(print, "expr"));
  return parts;
}

function handleUpdateStatsOption(childClass: string): Doc {
  let doc: Doc;
  const cls = childClass as jorje.UpdateStatsOption["@class"];
  switch (cls) {
    case APEX_TYPES.UPDATE_STATS_OPTION_TRACKING:
      doc = "TRACKING";
      break;
    case APEX_TYPES.UPDATE_STATS_OPTION_VIEW_STAT:
      doc = "VIEWSTAT";
      break;
    default:
      return assertNever(cls);
  }
  return doc;
}

function handleUsingType(
  path: AstPath<Enriched<jorje.UsingType>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push(path.call(print, "filter"));
  parts.push(" ");
  parts.push(path.call(print, "value"));
  return parts;
}

function handleModifier(childClass: string): Doc {
  /* v8 ignore start */
  if (!(childClass in MODIFIER)) {
    throw new Error(
      `Modifier ${childClass} is not supported. Please file a bug report.`,
    );
  }
  /* v8 ignore stop */
  const modifierValue = MODIFIER[childClass as jorje.Modifier["@class"]];
  return [modifierValue, " "];
}

function handlePostfixExpression(
  path: AstPath<Enriched<jorje.PostfixExpr>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push(path.call(print, "expr"));
  parts.push(path.call(print, "op"));
  return parts;
}

function handlePrefixExpression(
  path: AstPath<Enriched<jorje.PrefixExpr>>,
  print: PrintFn,
): Doc {
  const parts: Doc[] = [];
  parts.push(path.call(print, "op"));
  parts.push(path.call(print, "expr"));
  return parts;
}

function handlePostfixOperator(
  path: AstPath<Enriched<jorje.PostfixExpr["op"]>>,
): Doc {
  const node = path.node;
  return POSTFIX[node.$];
}

function handlePrefixOperator(
  path: AstPath<Enriched<jorje.PrefixExpr["op"]>>,
): Doc {
  const node = path.node;
  return PREFIX[node.$];
}

function handleWhileLoop(
  path: AstPath<Enriched<jorje.WhileLoop>>,
  print: PrintFn,
): Doc {
  const node = path.node;
  const conditionDoc: Doc = path.call(print, "condition");

  const parts: Doc[] = [];
  parts.push("while");
  parts.push(" ");
  parts.push("(");
  // Condition
  parts.push(groupIndentConcat([softline, conditionDoc, dedent(softline)]));
  parts.push(")");
  if (!node.stmnt.value) {
    parts.push(";");
    return parts;
  }
  // Body
  const statementDoc: Doc = path.call(print, "stmnt", "value");
  const statementType: Doc = path.call(print, "stmnt", "value", "@class");
  if (statementType === APEX_TYPES.BLOCK_STATEMENT) {
    parts.push(" ");
    pushIfExist(parts, statementDoc);
  } else {
    pushIfExist(parts, group(indent([hardline, statementDoc])));
  }
  return parts;
}

function handleDoLoop(
  path: AstPath<Enriched<jorje.DoLoop>>,
  print: PrintFn,
): Doc {
  const statementDoc: Doc = path.call(print, "stmnt");
  const conditionDoc: Doc = path.call(print, "condition");

  const parts: Doc[] = [];
  parts.push("do");
  parts.push(" ");
  // Body
  pushIfExist(parts, statementDoc);
  parts.push(" ");
  parts.push("while");
  parts.push(" ");
  parts.push("(");
  // Condition
  parts.push(groupIndentConcat([softline, conditionDoc, dedent(softline)]));
  parts.push(")");
  parts.push(";");
  return parts;
}

function handleForLoop(
  path: AstPath<Enriched<jorje.ForLoop>>,
  print: PrintFn,
): Doc {
  const node = path.node;
  const forControlDoc: Doc = path.call(print, "forControl");

  const parts: Doc[] = [];
  parts.push("for");
  parts.push(" ");
  parts.push("(");

  // For SOQL/SOSL query, we don't want to add unnecessary newlines before the
  // forControl doc, i.e. we don't want this:
  // ```
  // for (
  //   Contact c: [SELECT Id FROM Contact]
  // ) {
  // }
  // ```
  // Instead, we want this:
  // ```
  // for (Contact c: [SELECT Id FROM Contact]) {
  // }
  // ```
  // `init` only exists on the enhanced-for variant; the C-style variant has no
  // single SOQL/SOSL initializer expression.
  const forControl = asConcrete(node.forControl);
  const initExprValue =
    forControl["@class"] === APEX_TYPES.FOR_ENHANCED_CONTROL
      ? forControl.init.expr.value
      : undefined;
  const initExpr = initExprValue ? asConcrete(initExprValue) : undefined;
  const queryNode =
    initExpr?.["@class"] === APEX_TYPES.SOQL_EXPRESSION
      ? initExpr.query
      : undefined;
  const searchNode =
    initExpr?.["@class"] === APEX_TYPES.SOSL_EXPRESSION
      ? initExpr.search
      : undefined;
  const isQueryOrSearch = queryNode !== undefined || searchNode !== undefined;
  // #511 - For queries that the user opts in to manual breaks, we *don't* want
  // the leading newline either
  const hasForcedHardline =
    isQueryOrSearch &&
    (asEnriched(queryNode)?.forcedHardline ||
      asEnriched(searchNode)?.forcedHardline);

  // If there are own line comments in the forControl, we need to be conservative
  // and group the doc
  const hasOwnLineComments = forControl.comments?.some(
    (comment) => comment.placement === "ownLine",
  );
  if (
    isQueryOrSearch &&
    ((hasForcedHardline && !hasOwnLineComments) || !hasOwnLineComments)
  ) {
    parts.push(forControlDoc);
  } else {
    parts.push(groupIndentConcat([softline, forControlDoc, dedent(softline)]));
  }
  parts.push(")");
  if (!node.stmnt.value) {
    parts.push(";");
    return parts;
  }
  // Body
  const statementType: Doc = path.call(print, "stmnt", "value", "@class");
  const statementDoc: Doc = path.call(print, "stmnt", "value");
  if (statementType === APEX_TYPES.BLOCK_STATEMENT) {
    parts.push(" ");
    pushIfExist(parts, statementDoc);
  } else {
    pushIfExist(parts, group(indent([hardline, statementDoc])));
  }
  return parts;
}

function handleForEnhancedControl(
  path: AstPath<Enriched<jorje.EnhancedForControl>>,
  print: PrintFn,
): Doc {
  // See the note in handleForInit to see why we have to do this
  const initDocParts: Doc = path.call(print, "init");
  const initDoc = join([" ", ":", " "], initDocParts as Doc[]);

  const parts: Doc[] = [];
  parts.push(path.call(print, "type"));
  parts.push(" ");
  parts.push(initDoc);
  return parts;
}

function handleForCStyleControl(
  path: AstPath<Enriched<jorje.CStyleForControl>>,
  print: PrintFn,
): Doc {
  const initsDoc: Doc = path.call(print, "inits", "value");
  const conditionDoc: Doc = path.call(print, "condition", "value");
  const controlDoc: Doc = path.call(print, "control", "value");

  const parts: Doc[] = [];
  pushIfExist(parts, initsDoc);
  parts.push(";");
  pushIfExist(parts, conditionDoc, null, [line]);
  parts.push(";");
  pushIfExist(parts, controlDoc, null, [line]);
  return groupConcat(parts);
}

function handleForInits(
  path: AstPath<Enriched<jorje.ForInits>>,
  print: PrintFn,
): Doc {
  const typeDoc: Doc = path.call(print, "type", "value");
  const initDocsParts = path.map(print, "inits") as [Doc, Doc][];

  // See the note in handleForInit to see why we have to do this
  // In this situation:
  // for (Integer i; i < 4; i++) {}
  // the second element of initDocParts is null, and so we do not want to add the initialization in
  const initDocs = initDocsParts.map((initDocPart: [Doc, Doc]) =>
    initDocPart[1] ? join([" ", "=", " "], initDocPart) : initDocPart[0],
  );

  const parts: Doc[] = [];
  pushIfExist(parts, typeDoc, [" "]);
  parts.push(join([",", line], initDocs));
  return groupIndentConcat(parts);
}

function handleForInit(
  path: AstPath<Enriched<jorje.ForInit>>,
  print: PrintFn,
): Doc[] {
  // This is one of the weird cases that does not really match the way that we print things.
  // ForInit is used by both C style for loop and enhanced for loop, and there's no way to tell
  // which operator we should use for init in this context, for example:
  // for (Integer i = [SELECT COUNT() FROM Contact; i++; i < 10)
  // and
  // for (Contact a: [SELECT Id FROM Contact])
  // have very little differentiation from the POV of the ForInit handler.
  // Therefore, we'll return 2 docs here so the parent can decide what operator to insert between them.
  const nameDocs: Doc[] = path.map(print, "name");

  const parts: Doc[] = [];
  parts.push(join(".", nameDocs));
  parts.push(path.call(print, "expr", "value"));
  return parts;
}

type SingleNodeHandler = (
  path: AstPath,
  print: PrintFn,
  options: ApexParserOptions,
) => Doc;
// Child handlers are dispatched by the runtime `childClass` and switch on it to
// navigate per concrete subtype, so their `path` stays the untyped `AstPath`:
// a single typed generic over the parent's subtype union can't express the
// per-case `path.call(...)` keys (they aren't common across the union). Where a
// child handler reads a node property directly (rather than navigating), it
// narrows a typed node via `asConcrete(path.getNode())` instead.
type ChildNodeHandler = (
  childClass: string,
  path: AstPath,
  print: PrintFn,
  options: ApexParserOptions,
) => Doc;

// Dispatched when a node's exact `@class` matches the key. Declared with
// `satisfies` rather than an index-signature annotation so the literal keys are
// preserved in the type — `keyof typeof singleNodeHandlers` then yields the
// exact set of single-dispatched classes, which `handleStatement` subtracts to
// derive the statements that fall through to it (see `StmntViaChildHandler`).
const singleNodeHandlers = {
  [APEX_TYPES.IF_ELSE_BLOCK]: handleIfElseBlock,
  [APEX_TYPES.IF_BLOCK]: handleIfBlock,
  [APEX_TYPES.ELSE_BLOCK]: handleElseBlock,
  [APEX_TYPES.EXPRESSION_STATEMENT]: handleExpressionStatement,
  [APEX_TYPES.RETURN_STATEMENT]: handleReturnStatement,
  [APEX_TYPES.TRIGGER_USAGE]: handleTriggerUsage,
  [APEX_TYPES.JAVA_TYPE_REF]: handleJavaTypeRef,
  [APEX_TYPES.CLASS_TYPE_REF]: handleClassTypeRef,
  [APEX_TYPES.ARRAY_TYPE_REF]: handleArrayTypeRef,
  [APEX_TYPES.LOCATION_IDENTIFIER]: handleLocationIdentifier,
  [APEX_TYPES.MODIFIER_PARAMETER_REF]: handleModifierParameterRef,
  [APEX_TYPES.EMPTY_MODIFIER_PARAMETER_REF]: handleEmptyModifierParameterRef,
  [APEX_TYPES.BLOCK_STATEMENT]: handleBlockStatement,
  [APEX_TYPES.VARIABLE_DECLARATIONS]: handleVariableDeclarations,
  [APEX_TYPES.NAME_VALUE_PARAMETER]: handleNameValueParameter,
  [APEX_TYPES.ANNOTATION]: handleAnnotation,
  [APEX_TYPES.ANNOTATION_KEY_VALUE]: handleAnnotationKeyValue,
  [APEX_TYPES.ANNOTATION_STRING]: handleAnnotationString,
  [APEX_TYPES.RUN_AS_BLOCK]: handleRunAsBlock,
  [APEX_TYPES.DO_LOOP]: handleDoLoop,
  [APEX_TYPES.WHILE_LOOP]: handleWhileLoop,
  [APEX_TYPES.FOR_LOOP]: handleForLoop,
  [APEX_TYPES.FOR_C_STYLE_CONTROL]: handleForCStyleControl,
  [APEX_TYPES.FOR_ENHANCED_CONTROL]: handleForEnhancedControl,
  [APEX_TYPES.FOR_INITS]: handleForInits,
  [APEX_TYPES.FOR_INIT]: handleForInit,
  [APEX_TYPES.BREAK_STATEMENT]: () => "break;",
  [APEX_TYPES.CONTINUE_STATEMENT]: () => "continue;",
  [APEX_TYPES.THROW_STATEMENT]: (path: AstPath, print: PrintFn) => [
    "throw",
    " ",
    path.call(print, "expr"),
    ";",
  ],
  [APEX_TYPES.TRY_CATCH_FINALLY_BLOCK]: handleTryCatchFinallyBlock,
  [APEX_TYPES.CATCH_BLOCK]: handleCatchBlock,
  [APEX_TYPES.FINALLY_BLOCK]: handleFinallyBlock,
  [APEX_TYPES.DML_MERGE_STATEMENT]: handleDmlMergeStatement,
  [APEX_TYPES.SWITCH_STATEMENT]: handleSwitchStatement,
  [APEX_TYPES.VALUE_WHEN]: handleValueWhen,
  [APEX_TYPES.ELSE_WHEN]: handleElseWhen,
  [APEX_TYPES.TYPE_WHEN]: handleTypeWhen,
  [APEX_TYPES.ENUM_CASE]: handleEnumCase,
  [APEX_TYPES.LITERAL_CASE]: handleLiteralCase,
  [APEX_TYPES.PROPERTY_DECLATION]: handlePropertyDeclaration,
  [APEX_TYPES.PROPERTY_GETTER]: handlePropertyGetterSetter("get"),
  [APEX_TYPES.PROPERTY_SETTER]: handlePropertyGetterSetter("set"),
  [APEX_TYPES.STRUCTURED_VERSION]: handleStructuredVersion,
  [APEX_TYPES.REQUEST_VERSION]: () => "Request",
  int: (path: AstPath, print: PrintFn) => path.call(print, "$"),
  string: (path: AstPath, print: PrintFn) => ["'", path.call(print, "$"), "'"],

  // Operator
  [APEX_TYPES.ASSIGNMENT_OPERATOR]: handleAssignmentOperation,
  [APEX_TYPES.BINARY_OPERATOR]: handleBinaryOperation,
  [APEX_TYPES.BOOLEAN_OPERATOR]: handleBooleanOperation,
  [APEX_TYPES.POSTFIX_OPERATOR]: handlePostfixOperator,
  [APEX_TYPES.PREFIX_OPERATOR]: handlePrefixOperator,

  // Declaration
  [APEX_TYPES.CLASS_DECLARATION]: handleClassDeclaration,
  [APEX_TYPES.INTERFACE_DECLARATION]: handleInterfaceDeclaration,
  [APEX_TYPES.METHOD_DECLARATION]: handleMethodDeclaration,
  [APEX_TYPES.VARIABLE_DECLARATION]: handleVariableDeclaration,
  [APEX_TYPES.ENUM_DECLARATION]: handleEnumDeclaration,

  // Compilation Unit: we're not handling InvalidDeclUnit
  [APEX_TYPES.TRIGGER_DECLARATION_UNIT]: handleTriggerDeclarationUnit,
  [APEX_TYPES.CLASS_DECLARATION_UNIT]: handleClassDeclarationUnit,
  [APEX_TYPES.ENUM_DECLARATION_UNIT]: handleEnumDeclarationUnit,
  [APEX_TYPES.INTERFACE_DECLARATION_UNIT]: handleInterfaceDeclarationUnit,
  [APEX_TYPES.ANONYMOUS_BLOCK_UNIT]: handleAnonymousBlockUnit,

  // Block Member
  [APEX_TYPES.PROPERTY_MEMBER]: handlePropertyMember,
  [APEX_TYPES.FIELD_MEMBER]: handleFieldMember,
  [APEX_TYPES.STATEMENT_BLOCK_MEMBER]: handleStatementBlockMember(),
  [APEX_TYPES.STATIC_STATEMENT_BLOCK_MEMBER]:
    handleStatementBlockMember("static"),
  [APEX_TYPES.METHOD_MEMBER]: handleMethodMember,
  [APEX_TYPES.INNER_CLASS_MEMBER]: handleInnerClassMember,
  [APEX_TYPES.INNER_ENUM_MEMBER]: handleInnerEnumMember,
  [APEX_TYPES.INNER_INTERFACE_MEMBER]: handleInnerInterfaceMember,

  // Expression
  [APEX_TYPES.TERNARY_EXPRESSION]: handleTernaryExpression,
  [APEX_TYPES.BOOLEAN_EXPRESSION]: handleBinaryishExpression,
  [APEX_TYPES.ASSIGNMENT_EXPRESSION]: handleAssignmentExpression,
  [APEX_TYPES.NESTED_EXPRESSION]: handleNestedExpression,
  [APEX_TYPES.VARIABLE_EXPRESSION]: handleChainNode,
  [APEX_TYPES.JAVA_VARIABLE_EXPRESSION]: handleJavaVariableExpression,
  [APEX_TYPES.LITERAL_EXPRESSION]: handleLiteralExpression,
  [APEX_TYPES.BINARY_EXPRESSION]: handleBinaryishExpression,
  [APEX_TYPES.TRIGGER_VARIABLE_EXPRESSION]: (path: AstPath, print: PrintFn) => [
    "Trigger",
    ".",
    path.call(print, "variable"),
  ],
  [APEX_TYPES.NEW_EXPRESSION]: handleNewExpression,
  [APEX_TYPES.METHOD_CALL_EXPRESSION]: handleChainNode,
  [APEX_TYPES.JAVA_METHOD_CALL_EXPRESSION]: handleJavaMethodCallExpression,
  [APEX_TYPES.THIS_VARIABLE_EXPRESSION]: () => "this",
  [APEX_TYPES.SUPER_VARIABLE_EXPRESSION]: () => "super",
  [APEX_TYPES.POSTFIX_EXPRESSION]: handlePostfixExpression,
  [APEX_TYPES.PREFIX_EXPRESSION]: handlePrefixExpression,
  [APEX_TYPES.CAST_EXPRESSION]: handleCastExpression,
  [APEX_TYPES.INSTANCE_OF_EXPRESSION]: handleInstanceOfExpression,
  [APEX_TYPES.PACKAGE_VERSION_EXPRESSION]: handlePackageVersionExpression,
  [APEX_TYPES.ARRAY_EXPRESSION]: handleChainNode,
  [APEX_TYPES.CLASS_REF_EXPRESSION]: (path: AstPath, print: PrintFn) => [
    path.call(print, "type"),
    ".",
    "class",
  ],
  [APEX_TYPES.THIS_METHOD_CALL_EXPRESSION]: handleThisMethodCallExpression,
  [APEX_TYPES.SUPER_METHOD_CALL_EXPRESSION]: handleSuperMethodCallExpression,
  [APEX_TYPES.SOQL_EXPRESSION]: handleSoqlExpression,
  [APEX_TYPES.SOSL_EXPRESSION]: handleSoslExpression,
  [APEX_TYPES.NULL_COALESCING_EXPRESSION]: handleBinaryishExpression,

  // New Object Init
  [APEX_TYPES.NEW_SET_INIT]: handleNewSetInit,
  [APEX_TYPES.NEW_SET_LITERAL]: handleNewSetLiteral,
  [APEX_TYPES.NEW_LIST_INIT]: handleNewListInit,
  [APEX_TYPES.NEW_MAP_INIT]: handleNewMapInit,
  [APEX_TYPES.NEW_MAP_LITERAL]: handleNewMapLiteral,
  [APEX_TYPES.MAP_LITERAL_KEY_VALUE]: handleMapLiteralKeyValue,
  [APEX_TYPES.NEW_LIST_LITERAL]: handleNewListLiteral,
  [APEX_TYPES.NEW_STANDARD]: handleNewStandard,
  [APEX_TYPES.NEW_KEY_VALUE]: handleNewKeyValue,

  // SOSL
  [APEX_TYPES.SEARCH]: handleSearch,
  [APEX_TYPES.FIND_CLAUSE]: handleFindClause,
  [APEX_TYPES.IN_CLAUSE]: handleInClause,
  [APEX_TYPES.WITH_DIVISION_CLAUSE]: handleDivisionClause,
  [APEX_TYPES.WITH_DATA_CATEGORY_CLAUSE]: handleWithDataCategories,
  [APEX_TYPES.SEARCH_WITH_CLAUSE]: handleSearchWithClause,
  [APEX_TYPES.RETURNING_CLAUSE]: handleReturningClause,
  [APEX_TYPES.RETURNING_EXPRESSION]: handleReturningExpression,
  [APEX_TYPES.RETURNING_SELECT_EXPRESSION]: handleReturningSelectExpression,

  // SOQL
  [APEX_TYPES.QUERY]: handleQuery,
  [APEX_TYPES.SELECT_COLUMN_CLAUSE]: handleColumnClause,
  [APEX_TYPES.SELECT_COUNT_CLAUSE]: () => ["SELECT", " ", "COUNT()"],
  [APEX_TYPES.SELECT_COLUMN_EXPRESSION]: handleColumnExpression,
  [APEX_TYPES.SELECT_INNER_QUERY]: handleSelectInnerQuery,
  [APEX_TYPES.SELECT_CASE_EXPRESSION]: handleSelectCaseExpression,
  [APEX_TYPES.CASE_EXPRESSION]: handleCaseExpression,
  [APEX_TYPES.WHEN_OPERATOR]: handleWhenOperator,
  [APEX_TYPES.WHEN_EXPRESSION]: handleWhenExpression,
  [APEX_TYPES.CASE_OPERATOR]: handleCaseOperator,
  [APEX_TYPES.ELSE_EXPRESSION]: handleElseExpression,
  [APEX_TYPES.FIELD]: handleField,
  [APEX_TYPES.FIELD_IDENTIFIER]: handleFieldIdentifier,
  [APEX_TYPES.FROM_CLAUSE]: handleFromClause,
  [APEX_TYPES.FROM_EXPRESSION]: handleFromExpression,
  [APEX_TYPES.GROUP_BY_CLAUSE]: handleGroupByClause,
  [APEX_TYPES.GROUP_BY_EXPRESSION]: handleGroupByExpression,
  [APEX_TYPES.HAVING_CLAUSE]: handleHavingClause,
  [APEX_TYPES.WHERE_CLAUSE]: handleWhereClause,
  [APEX_TYPES.WHERE_INNER_EXPRESSION]: handleWhereInnerExpression,
  [APEX_TYPES.WHERE_OPERATION_EXPRESSION]: handleWhereOperationExpression,
  [APEX_TYPES.WHERE_OPERATION_EXPRESSIONS]: handleWhereOperationExpressions,
  [APEX_TYPES.WHERE_COMPOUND_EXPRESSION]: handleWhereCompoundExpression,
  [APEX_TYPES.WHERE_UNARY_EXPRESSION]: handleWhereUnaryExpression,
  [APEX_TYPES.WHERE_UNARY_OPERATOR]: () => "NOT",
  [APEX_TYPES.SELECT_DISTANCE_EXPRESSION]: handleSelectDistanceExpression,
  [APEX_TYPES.WHERE_DISTANCE_EXPRESSION]: handleWhereDistanceExpression,
  [APEX_TYPES.DISTANCE_FUNCTION_EXPRESSION]: handleDistanceFunctionExpression,
  [APEX_TYPES.WHERE_FORMULA_EXPRESSION]: handleWhereFormulaExpression,
  [APEX_TYPES.FORMULA_FUNCTION_EXPRESSION]: handleFormulaFunctionExpression,
  [APEX_TYPES.GEOLOCATION_LITERAL]: handleGeolocationLiteral,
  [APEX_TYPES.GEOLOCATION_EXPRESSION]: handleGeolocationExpression,
  [APEX_TYPES.NUMBER_LITERAL]: handleNumberLiteral,
  [APEX_TYPES.NUMBER_EXPRESSION]: handleNumberExpression,
  [APEX_TYPES.QUERY_LITERAL_EXPRESSION]: handleQueryLiteralExpression,
  [APEX_TYPES.APEX_EXPRESSION]: handleApexExpression,
  [APEX_TYPES.COLON_EXPRESSION]: handleColonExpression,
  [APEX_TYPES.ORDER_BY_CLAUSE]: handleOrderByClause,
  [APEX_TYPES.WITH_VALUE]: handleWithValue,
  [APEX_TYPES.WITH_DATA_CATEGORIES]: handleWithDataCategories,
  [APEX_TYPES.DATA_CATEGORY]: handleDataCategory,
  [APEX_TYPES.LIMIT_VALUE]: (path: AstPath, print: PrintFn) => [
    "LIMIT",
    " ",
    path.call(print, "i"),
  ],
  [APEX_TYPES.LIMIT_EXPRESSION]: (path: AstPath, print: PrintFn) => [
    "LIMIT",
    " ",
    path.call(print, "expr"),
  ],
  [APEX_TYPES.OFFSET_VALUE]: (path: AstPath, print: PrintFn) => [
    "OFFSET",
    " ",
    path.call(print, "i"),
  ],
  [APEX_TYPES.OFFSET_EXPRESSION]: (path: AstPath, print: PrintFn) => [
    "OFFSET",
    " ",
    path.call(print, "expr"),
  ],
  [APEX_TYPES.QUERY_USING_CLAUSE]: handleQueryUsingClause,
  [APEX_TYPES.UPDATE_STATS_CLAUSE]: handleUpdateStatsClause,
  [APEX_TYPES.SET_OPTIONS_CLAUSE]: handleSetOptionsClause,
  [APEX_TYPES.WHERE_CALC_EXPRESSION]: handleWhereCalcExpression,
  [APEX_TYPES.WHERE_CALC_OPERATOR_PLUS]: () => "+",
  [APEX_TYPES.WHERE_CALC_OPERATOR_MINUS]: () => "-",
  [APEX_TYPES.SEARCH_USING_CLAUSE]: (path: AstPath, print: PrintFn) => [
    "USING",
    " ",
    path.call(print, "type"),
  ],
  [APEX_TYPES.USING_TYPE]: handleUsingType,
  [APEX_TYPES.BIND_CLAUSE]: handleBindClause,
  [APEX_TYPES.BIND_EXPRESSION]: handleBindExpression,
  [APEX_TYPES.WITH_IDENTIFIER]: (path: AstPath, print: PrintFn) => [
    "WITH",
    " ",
    path.call(print, "identifier"),
  ],
  [APEX_TYPES.WITH_IDENTIFIER_TUPLE]: handleWithIdentifierTuple,
} satisfies Record<string, SingleNodeHandler>;

// The `Stmnt` subtypes that reach `handleStatement`: every statement class
// except those claimed by an exact-`@class` single handler above. Deriving this
// (rather than hardcoding it) keeps `handleStatement`'s exhaustiveness check
// honest — adding a single handler for a statement drops it here automatically,
// and a newly-generated `Stmnt` subtype with no handler stays in this set so the
// `cls satisfies never` guard fails to compile.
type StmntViaChildHandler = Exclude<
  jorje.Stmnt["@class"],
  keyof typeof singleNodeHandlers
>;

// Dispatched as a fallback when a node's exact `@class` has no single handler:
// the node's class is an abstract parent (e.g. a `Stmnt` subclass or an enum-like
// operator), so its concrete `@class` is passed to the parent's handler.
const childNodeHandlers: { [key: string]: ChildNodeHandler } = {
  [APEX_TYPES.ANNOTATION_VALUE]: handleAnnotationValue,
  [APEX_TYPES.MODIFIER]: handleModifier,
  [APEX_TYPES.STATEMENT]: handleStatement,
  [APEX_TYPES.FIND_VALUE]: handleFindValue,
  [APEX_TYPES.DIVISION_VALUE]: handleDivisionValue,
  [APEX_TYPES.SEARCH_WITH_CLAUSE_VALUE]: handleSearchWithClauseValue,
  [APEX_TYPES.GROUP_BY_TYPE]: handleGroupByType,
  [APEX_TYPES.QUERY_LITERAL]: handleWhereQueryLiteral,
  [APEX_TYPES.ORDER_BY_EXPRESSION]: handleOrderByExpression,
  [APEX_TYPES.DATA_CATEGORY_OPERATOR]: handleDataCategoryOperator,
  [APEX_TYPES.QUERY_OPERATOR]: (childClass: string) =>
    QUERY[childClass as jorje.QueryOp["@class"]],
  [APEX_TYPES.SOQL_ORDER]: handleOrderOperation,
  [APEX_TYPES.SOQL_ORDER_NULL]: handleNullOrderOperation,
  [APEX_TYPES.TRACKING_TYPE]: handleTrackingType,
  [APEX_TYPES.QUERY_OPTION]: handleQueryOption,
  [APEX_TYPES.USING_EXPRESSION]: handleUsingExpression,
  [APEX_TYPES.UPDATE_STATS_OPTION]: handleUpdateStatsOption,
  [APEX_TYPES.WHERE_COMPOUND_OPERATOR]: (childClass: string) =>
    QUERY_WHERE[childClass as jorje.WhereCompoundOp["@class"]],
  [APEX_TYPES.WITH_KEY_VALUE]: handleWithKeyValue,
};

/**
 * The `@class` strings the printer dispatches on directly (exact match) or as a
 * parent fallback. Exported so the exhaustiveness test can assert every concrete
 * jorje node in the `ApexNode` union is reachable. See
 * `tests/dispatch_exhaustiveness/dispatch.spec.ts`.
 */
export const NODE_HANDLER_CLASSES: ReadonlySet<string> = new Set([
  ...Object.keys(singleNodeHandlers),
  ...Object.keys(childNodeHandlers),
]);

function handleTrailingEmptyLines(
  doc: Doc,
  node: EnrichedApexNode | null,
): Doc {
  // Early return optimization: if node has no trailingEmptyLine, return immediately
  if (!node?.trailingEmptyLine) {
    return doc;
  }
  let insertNewLine = false;
  // If the node has trailing comments, we have to defer the printing of the
  // trailing new line to the last trailing comment, because otherwise
  // there will be a new line before the trailing comments.
  // If the node doesn't have trailing comments, we can safefly print the
  // empty line directly after the node.
  if (node.comments) {
    const trailingComments = getTrailingComments(node);
    if (trailingComments.length === 0) {
      insertNewLine = true;
    } else {
      const lastTrailingCommentForThisNode =
        trailingComments[trailingComments.length - 1];
      if (
        lastTrailingCommentForThisNode &&
        // This trailingEmptyLine could have been explicitly set to false
        // in the parsing phase if this comment is the last one in the document,
        // in which case we'll respect it and not add a trailing empty line.
        lastTrailingCommentForThisNode.trailingEmptyLine !== false
      ) {
        lastTrailingCommentForThisNode.trailingEmptyLine = true;
      }
    }
  } else {
    insertNewLine = true;
  }
  if (insertNewLine) {
    return [doc, hardline];
  }
  return doc;
}

function genericPrint(
  path: AstPath,
  options: ApexParserOptions,
  print: PrintFn,
) {
  const n = path.getNode();
  if (typeof n === "number" || typeof n === "boolean") {
    return n.toString();
  }
  if (typeof n === "string") {
    return escapeString(n);
  }
  if (!n) {
    return "";
  }
  const apexClass = n["@class"];
  if (path.stack.length === 1) {
    // Hard code how to handle the root node here
    const docs: Doc[] = [];
    docs.push(path.call(print, APEX_TYPES.PARSER_OUTPUT, "unit"));
    // Optionally, adding a hardline as the last thing in the document
    if (options.apexInsertFinalNewline) {
      docs.push(hardline);
    }

    return docs;
  }
  if (!apexClass) {
    return "";
  }
  // The indexed value is the union of every handler's precise signature; they
  // all satisfy `SingleNodeHandler` (enforced on the literal above), so view it
  // as that uniform shape to call it.
  const singleHandler = singleNodeHandlers[
    apexClass as keyof typeof singleNodeHandlers
  ] as SingleNodeHandler | undefined;
  if (singleHandler) {
    return singleHandler(path, print, options);
  }
  const parentClass = getParentType(apexClass);
  if (parentClass !== undefined) {
    const childHandler = childNodeHandlers[parentClass];
    if (childHandler) {
      return childHandler(apexClass, path, print, options);
    }
  }
  /* v8 ignore start */
  throw new Error(
    `No handler found for ${apexClass}. Please file a bug report.`,
  );
  /* v8 ignore stop */
}

let options: ApexParserOptions;
export default function printGenerically(
  path: AstPath,
  // Prettier hands us a plain ParserOptions; the apex* options it was configured
  // with are present at runtime (see `options` in index.ts), so we view it as an
  // ApexParserOptions for the rest of the printer.
  opts: prettier.ParserOptions,
  print: PrintFn,
): Doc {
  if (typeof opts === "object") {
    options = opts as ApexParserOptions;
  }
  const node = path.getNode() as EnrichedApexNode | null;
  const doc = genericPrint(path, options, print);
  return handleTrailingEmptyLines(doc, node);
}
