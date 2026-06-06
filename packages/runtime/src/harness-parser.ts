import { parse, type Node } from "acorn";
import type { WorkflowMeta } from "@zvadaadam/agent-workflow-core";

type AnyNode = Node & {
  [key: string]: unknown;
  start: number;
  end: number;
};

interface SourceEdit {
  start: number;
  end: number;
  text: string;
}

interface ParsedHarnessSource {
  meta: WorkflowMeta;
  transformed: string;
}

const FORBIDDEN_META_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export function parseHarnessSource(source: string): ParsedHarnessSource {
  const ast = parseSource(source);
  const body = readProgramBody(ast);
  const firstStatement = body[0];
  if (!firstStatement || !isMetaExport(firstStatement)) {
    throw new Error("`export const meta = { name, description }` must be the first statement in the harness");
  }

  const metaDeclaration = readOnlyDeclaration(firstStatement, "meta export");
  const metaDeclarator = readOnlyDeclarator(metaDeclaration, "meta export");
  const metaValueNode = metaDeclarator.init as AnyNode | null | undefined;
  if (!metaValueNode) {
    throw new Error("meta must have a literal value");
  }

  const meta = evaluateLiteral(metaValueNode, "meta");
  validateWorkflowMeta(meta);

  const edits: SourceEdit[] = [
    {
      start: firstStatement.start,
      end: firstStatement.end,
      text: `const meta = ${source.slice(metaValueNode.start, metaValueNode.end)};`,
    },
  ];

  let defaultExportCount = 0;
  for (const statement of body) {
    if (statement === firstStatement) {
      continue;
    }

    if (statement.type === "ImportDeclaration") {
      throw new Error("Harness imports are disabled. Use the injected workflow context.");
    }

    if (statement.type === "ExportAllDeclaration" || statement.type === "ExportNamedDeclaration") {
      throw new Error("Only the first `export const meta = ...` and one default run export are allowed in a harness");
    }

    if (statement.type === "ExportDefaultDeclaration") {
      defaultExportCount += 1;
      edits.push(createDefaultRunEdit(statement, source));
    }
  }

  if (defaultExportCount !== 1) {
    throw new Error("Harness must export exactly one default run function");
  }

  assertSafeRuntimeAst(ast);

  return {
    meta,
    transformed: applyEdits(source, edits),
  };
}

function parseSource(source: string): AnyNode {
  try {
    return parse(source, {
      ecmaVersion: "latest",
      sourceType: "module",
      allowAwaitOutsideFunction: true,
    }) as unknown as AnyNode;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to parse harness JavaScript: ${message}`);
  }
}

function readProgramBody(ast: AnyNode): AnyNode[] {
  if (ast.type !== "Program" || !Array.isArray(ast.body)) {
    throw new Error("Harness parser expected a JavaScript module program");
  }
  return ast.body as AnyNode[];
}

function isMetaExport(node: AnyNode): boolean {
  if (node.type !== "ExportNamedDeclaration") {
    return false;
  }
  const declaration = node.declaration as AnyNode | null | undefined;
  if (!declaration || declaration.type !== "VariableDeclaration" || declaration.kind !== "const") {
    return false;
  }
  const declarations = declaration.declarations as AnyNode[] | undefined;
  const declarator = declarations?.[0];
  const identifier = declarator?.id as AnyNode | undefined;
  return declarations?.length === 1 && identifier?.type === "Identifier" && identifier.name === "meta";
}

function readOnlyDeclaration(node: AnyNode, label: string): AnyNode {
  const declaration = node.declaration as AnyNode | null | undefined;
  if (!declaration || declaration.type !== "VariableDeclaration" || declaration.kind !== "const") {
    throw new Error(`${label} must be \`export const meta = ...\``);
  }
  return declaration;
}

function readOnlyDeclarator(declaration: AnyNode, label: string): AnyNode {
  const declarations = declaration.declarations as AnyNode[] | undefined;
  if (!declarations || declarations.length !== 1) {
    throw new Error(`${label} must declare only one value`);
  }
  const declarator = declarations[0];
  const identifier = declarator?.id as AnyNode | undefined;
  if (!declarator || identifier?.type !== "Identifier" || identifier.name !== "meta") {
    throw new Error(`${label} must declare \`meta\``);
  }
  return declarator;
}

function createDefaultRunEdit(node: AnyNode, source: string): SourceEdit {
  const declaration = node.declaration as AnyNode | undefined;
  if (!declaration) {
    throw new Error("Harness default export must be a run function");
  }

  if (
    declaration.type !== "FunctionDeclaration" &&
    declaration.type !== "FunctionExpression" &&
    declaration.type !== "ArrowFunctionExpression"
  ) {
    throw new Error("Harness default export must be a run function");
  }

  if (declaration.generator === true) {
    throw new Error("Harness default run function cannot be a generator");
  }

  return {
    start: node.start,
    end: node.end,
    text: `const run = ${source.slice(declaration.start, declaration.end)};`,
  };
}

function applyEdits(source: string, edits: SourceEdit[]): string {
  const ordered = [...edits].sort((left, right) => right.start - left.start);
  let result = source;
  for (const edit of ordered) {
    result = `${result.slice(0, edit.start)}${edit.text}${result.slice(edit.end)}`;
  }
  return result;
}

export function validateWorkflowMeta(value: unknown): asserts value is WorkflowMeta {
  if (!isPlainObject(value)) {
    throw new Error("Harness meta must be an object");
  }

  if (typeof value.name !== "string" || value.name.trim().length === 0) {
    throw new Error("Harness meta.name must be a non-empty string");
  }

  if (typeof value.description !== "string" || value.description.trim().length === 0) {
    throw new Error("Harness meta.description must be a non-empty string");
  }

  if (value.inputs !== undefined) {
    if (!isPlainObject(value.inputs)) {
      throw new Error("Harness meta.inputs must be an object of string descriptions");
    }
    for (const [key, description] of Object.entries(value.inputs)) {
      if (typeof description !== "string") {
        throw new Error(`Harness meta.inputs.${key} must be a string`);
      }
    }
  }

  if (value.phases !== undefined) {
    if (!Array.isArray(value.phases)) {
      throw new Error("Harness meta.phases must be an array of strings");
    }
    for (const phase of value.phases) {
      if (typeof phase !== "string" || phase.trim().length === 0) {
        throw new Error("Harness meta.phases must contain only non-empty strings");
      }
    }
  }
}

function evaluateLiteral(node: AnyNode, pathLabel: string): unknown {
  if (node.type === "Literal") {
    return (node as { value?: unknown }).value;
  }

  if (node.type === "ObjectExpression") {
    return evaluateObjectLiteral(node, pathLabel);
  }

  if (node.type === "ArrayExpression") {
    return evaluateArrayLiteral(node, pathLabel);
  }

  if (node.type === "TemplateLiteral") {
    const expressions = node.expressions as AnyNode[] | undefined;
    const quasis = node.quasis as AnyNode[] | undefined;
    if ((expressions?.length ?? 0) > 0 || !quasis || quasis.length !== 1) {
      throw new Error(`${pathLabel} must be literal; template interpolation is not allowed`);
    }
    const cooked = (quasis[0]?.value as { cooked?: string } | undefined)?.cooked;
    return cooked ?? "";
  }

  if (node.type === "UnaryExpression" && (node.operator === "-" || node.operator === "+")) {
    const argument = node.argument as AnyNode | undefined;
    const value = argument ? evaluateLiteral(argument, pathLabel) : undefined;
    if (typeof value !== "number") {
      throw new Error(`${pathLabel} unary values must be numeric literals`);
    }
    return node.operator === "-" ? -value : value;
  }

  throw new Error(`${pathLabel} must be made from JSON-like literals only`);
}

function evaluateObjectLiteral(node: AnyNode, pathLabel: string): Record<string, unknown> {
  const object = Object.create(null) as Record<string, unknown>;
  const properties = node.properties as AnyNode[] | undefined;
  for (const property of properties ?? []) {
    if (property.type === "SpreadElement") {
      throw new Error(`${pathLabel} cannot use object spread`);
    }
    if (property.type !== "Property") {
      throw new Error(`${pathLabel} contains an unsupported object property`);
    }
    if (property.method === true || property.kind === "get" || property.kind === "set") {
      throw new Error(`${pathLabel} object properties must be plain key/value pairs`);
    }
    if (property.computed === true) {
      throw new Error(`${pathLabel} cannot use computed property keys`);
    }

    const key = readPropertyKey(property.key as AnyNode | undefined, pathLabel);
    if (FORBIDDEN_META_KEYS.has(key)) {
      throw new Error(`${pathLabel} cannot contain reserved key '${key}'`);
    }
    object[key] = evaluateLiteral(property.value as AnyNode, `${pathLabel}.${key}`);
  }
  return object;
}

function evaluateArrayLiteral(node: AnyNode, pathLabel: string): unknown[] {
  const elements = node.elements as Array<AnyNode | null> | undefined;
  const values: unknown[] = [];
  for (const [index, element] of (elements ?? []).entries()) {
    if (!element) {
      throw new Error(`${pathLabel} arrays cannot contain empty slots`);
    }
    if (element.type === "SpreadElement") {
      throw new Error(`${pathLabel} arrays cannot contain spreads`);
    }
    values.push(evaluateLiteral(element, `${pathLabel}[${index}]`));
  }
  return values;
}

function readPropertyKey(node: AnyNode | undefined, pathLabel: string): string {
  if (!node) {
    throw new Error(`${pathLabel} contains a property without a key`);
  }

  if (node.type === "Identifier") {
    return String(node.name);
  }

  if (node.type === "Literal" && (typeof node.value === "string" || typeof node.value === "number")) {
    return String(node.value);
  }

  throw new Error(`${pathLabel} object keys must be identifiers or literal strings`);
}

function assertSafeRuntimeAst(node: AnyNode): void {
  if (node.type === "ImportDeclaration" || node.type === "ImportExpression") {
    throw new Error("Harness imports are disabled. Use the injected workflow context.");
  }

  if (node.type === "MetaProperty" && isImportMeta(node)) {
    throw new Error("Harness import.meta is disabled. Use the injected workflow context.");
  }

  if (node.type === "CallExpression") {
    if (isRequireCall(node)) {
      throw new Error("Harness require() calls are disabled. Use the injected workflow context.");
    }
    if (isForbiddenMemberCall(node, "Date", "now")) {
      throw new Error("Date.now() is disabled in workflow harnesses. Pass timestamps through args.");
    }
    if (isForbiddenMemberCall(node, "Math", "random")) {
      throw new Error("Math.random() is disabled in workflow harnesses. Pass randomness through args.");
    }
  }

  if (node.type === "NewExpression" && isIdentifier(node.callee as AnyNode | undefined, "Date")) {
    throw new Error("new Date() is disabled in workflow harnesses. Pass timestamps through args.");
  }

  for (const child of childNodes(node)) {
    assertSafeRuntimeAst(child);
  }
}

function isRequireCall(node: AnyNode): boolean {
  return isIdentifier(unwrapChain(node.callee as AnyNode | undefined), "require");
}

function isImportMeta(node: AnyNode): boolean {
  const meta = node.meta as AnyNode | undefined;
  const property = node.property as AnyNode | undefined;
  return isIdentifier(meta, "import") && isIdentifier(property, "meta");
}

function isForbiddenMemberCall(node: AnyNode, objectName: string, propertyName: string): boolean {
  const callee = unwrapChain(node.callee as AnyNode | undefined);
  if (!callee || callee.type !== "MemberExpression") {
    return false;
  }

  const object = unwrapChain(callee.object as AnyNode | undefined);
  if (!isIdentifier(object, objectName)) {
    return false;
  }

  return readStaticMemberName(callee) === propertyName;
}

function readStaticMemberName(node: AnyNode): string | undefined {
  if (node.type !== "MemberExpression") {
    return undefined;
  }

  if (node.computed !== true) {
    const property = node.property as AnyNode | undefined;
    return property?.type === "Identifier" ? String(property.name) : undefined;
  }

  return evaluateStaticString(node.property as AnyNode | undefined);
}

function evaluateStaticString(node: AnyNode | undefined): string | undefined {
  if (!node) {
    return undefined;
  }

  if (node.type === "Literal" && typeof node.value === "string") {
    return node.value;
  }

  if (node.type === "TemplateLiteral") {
    const expressions = node.expressions as AnyNode[] | undefined;
    const quasis = node.quasis as AnyNode[] | undefined;
    if ((expressions?.length ?? 0) === 0 && quasis?.length === 1) {
      return (quasis[0]?.value as { cooked?: string } | undefined)?.cooked;
    }
  }

  if (node.type === "BinaryExpression" && node.operator === "+") {
    const left = evaluateStaticString(node.left as AnyNode | undefined);
    const right = evaluateStaticString(node.right as AnyNode | undefined);
    if (left !== undefined && right !== undefined) {
      return left + right;
    }
  }

  return undefined;
}

function childNodes(node: AnyNode): AnyNode[] {
  const children: AnyNode[] = [];
  for (const [key, value] of Object.entries(node)) {
    if (
      key === "parent" ||
      key === "start" ||
      key === "end" ||
      key === "loc" ||
      key === "range" ||
      key === "raw" ||
      key === "value"
    ) {
      continue;
    }

    if (Array.isArray(value)) {
      for (const item of value) {
        if (isNode(item)) {
          children.push(item);
        }
      }
      continue;
    }

    if (isNode(value)) {
      children.push(value);
    }
  }
  return children;
}

function unwrapChain(node: AnyNode | undefined): AnyNode | undefined {
  return node?.type === "ChainExpression" ? (node.expression as AnyNode | undefined) : node;
}

function isIdentifier(node: AnyNode | undefined, name: string): boolean {
  return node?.type === "Identifier" && node.name === name;
}

function isNode(value: unknown): value is AnyNode {
  return value !== null && typeof value === "object" && typeof (value as AnyNode).type === "string";
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  return Object.prototype.toString.call(value) === "[object Object]";
}
