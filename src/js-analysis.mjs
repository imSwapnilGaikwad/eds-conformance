/**
 * Static analysis of a block's `<name>.js`.
 *
 * The goal is to work out which authored cells the block actually reads, so we
 * can reconcile that against what the model declares. This is deliberately
 * conservative: when the access pattern is dynamic (iteration, querySelectorAll)
 * we record that fact rather than guessing a count, and the rules downstream
 * lower their confidence accordingly.
 */

import { parse } from 'acorn';
import * as walk from 'acorn-walk';

const EMPTY = {
  parsed: false,
  parseError: null,
  hasDecorateExport: false,
  decorateIsDefault: false,
  decorateIsAsync: false,
  rowIndices: [],
  destructuredRowCount: null,
  colIndices: [],
  iteratesRows: false,
  usesQuerySelector: false,
  usesDynamicSelector: false,
  datasetKeys: [],
  bareImports: [],
  relativeImports: [],
  innerHTMLAssignments: 0,
  innerHTMLWithInterpolation: 0,
  usesTextContentOnly: false,
};

function isBlockChildren(node, blockParamNames) {
  // block.children
  return (
    node?.type === 'MemberExpression' &&
    !node.computed &&
    node.property?.name === 'children' &&
    node.object?.type === 'Identifier' &&
    blockParamNames.has(node.object.name)
  );
}

/** Unwrap `[...expr]`, `Array.from(expr)` down to `expr`. */
function unwrapSpread(node) {
  if (!node) return node;
  if (
    node.type === 'ArrayExpression' &&
    node.elements.length === 1 &&
    node.elements[0]?.type === 'SpreadElement'
  ) {
    return unwrapSpread(node.elements[0].argument);
  }
  if (
    node.type === 'CallExpression' &&
    node.callee?.type === 'MemberExpression' &&
    node.callee.object?.name === 'Array' &&
    node.callee.property?.name === 'from' &&
    node.arguments.length >= 1
  ) {
    return unwrapSpread(node.arguments[0]);
  }
  return node;
}

export function analyzeJs(source) {
  const result = { ...EMPTY, rowIndices: [], colIndices: [], datasetKeys: [], bareImports: [], relativeImports: [] };

  let ast;
  try {
    ast = parse(source, {
      ecmaVersion: 'latest',
      sourceType: 'module',
      locations: true,
    });
    result.parsed = true;
  } catch (err) {
    result.parseError = err.message;
    return result;
  }

  // --- imports -------------------------------------------------------------
  for (const node of ast.body) {
    if (node.type !== 'ImportDeclaration') continue;
    const spec = node.source.value;
    if (typeof spec !== 'string') continue;
    if (spec.startsWith('.') || spec.startsWith('/')) result.relativeImports.push(spec);
    else result.bareImports.push(spec);
  }

  // --- locate decorate and its `block` parameter ---------------------------
  const blockParamNames = new Set();
  const registerDecorate = (fn, isDefault) => {
    result.hasDecorateExport = true;
    result.decorateIsDefault = isDefault;
    result.decorateIsAsync = !!fn.async;
    const first = fn.params?.[0];
    if (first?.type === 'Identifier') blockParamNames.add(first.name);
  };

  for (const node of ast.body) {
    if (node.type === 'ExportDefaultDeclaration') {
      const d = node.declaration;
      if (d?.type === 'FunctionDeclaration' || d?.type === 'ArrowFunctionExpression' || d?.type === 'FunctionExpression') {
        registerDecorate(d, true);
      } else if (d?.type === 'Identifier') {
        // export default decorate;  -> find the declaration
        walk.simple(ast, {
          FunctionDeclaration(fn) {
            if (fn.id?.name === d.name) registerDecorate(fn, true);
          },
          VariableDeclarator(v) {
            if (v.id?.name === d.name && v.init?.type?.includes('Function')) {
              registerDecorate(v.init, true);
            }
          },
        });
      }
    }
    if (node.type === 'ExportNamedDeclaration' && node.declaration) {
      const d = node.declaration;
      if (d.type === 'FunctionDeclaration' && d.id?.name === 'decorate') registerDecorate(d, false);
      if (d.type === 'VariableDeclaration') {
        for (const decl of d.declarations) {
          if (decl.id?.name === 'decorate' && decl.init?.type?.includes('Function')) {
            registerDecorate(decl.init, false);
          }
        }
      }
    }
  }

  // Fallback: no export found, but a `decorate(block)` exists.
  if (blockParamNames.size === 0) {
    walk.simple(ast, {
      FunctionDeclaration(fn) {
        if (fn.id?.name === 'decorate' && fn.params?.[0]?.type === 'Identifier') {
          blockParamNames.add(fn.params[0].name);
        }
      },
    });
  }
  if (blockParamNames.size === 0) blockParamNames.add('block');

  // --- track aliases of block.children -------------------------------------
  // Two passes: aliases can be declared before use, but also chained
  // (rows -> items), so we iterate until the alias set stops growing.
  const rowCollections = new Set();
  const rowElementVars = new Set();

  const resolvesToRowCollection = (node) => {
    const inner = unwrapSpread(node);
    if (!inner) return false;
    if (isBlockChildren(inner, blockParamNames)) return true;
    if (inner.type === 'Identifier' && rowCollections.has(inner.name)) return true;
    // rows.filter(...) / rows.slice(...) stay row collections
    if (
      inner.type === 'CallExpression' &&
      inner.callee?.type === 'MemberExpression' &&
      ['filter', 'slice', 'reverse', 'sort'].includes(inner.callee.property?.name) &&
      resolvesToRowCollection(inner.callee.object)
    ) {
      return true;
    }
    return false;
  };

  let grew = true;
  let guard = 0;
  while (grew && guard < 5) {
    grew = false;
    guard += 1;
    const before = rowCollections.size + rowElementVars.size;

    walk.simple(ast, {
      VariableDeclarator(node) {
        if (!node.init) return;
        // const rows = [...block.children]
        if (node.id.type === 'Identifier' && resolvesToRowCollection(node.init)) {
          rowCollections.add(node.id.name);
        }
        // const [a, b] = block.children
        if (node.id.type === 'ArrayPattern' && resolvesToRowCollection(node.init)) {
          const count = node.id.elements.length;
          result.destructuredRowCount = Math.max(result.destructuredRowCount ?? 0, count);
          node.id.elements.forEach((el) => {
            if (el?.type === 'Identifier') rowElementVars.add(el.name);
            if (el?.type === 'RestElement' && el.argument?.type === 'Identifier') {
              rowCollections.add(el.argument.name);
            }
          });
        }
        // const row = rows[0]  /  const row = block.children[2]
        if (
          node.id.type === 'Identifier' &&
          node.init.type === 'MemberExpression' &&
          node.init.computed &&
          resolvesToRowCollection(node.init.object)
        ) {
          rowElementVars.add(node.id.name);
        }
      },
    });

    // forEach / map callbacks and for-of over a row collection
    walk.simple(ast, {
      CallExpression(node) {
        const callee = node.callee;
        if (
          callee?.type === 'MemberExpression' &&
          ['forEach', 'map', 'flatMap', 'filter', 'find', 'some', 'every'].includes(callee.property?.name) &&
          resolvesToRowCollection(callee.object)
        ) {
          result.iteratesRows = true;
          const cb = node.arguments[0];
          const param = cb?.params?.[0];
          if (param?.type === 'Identifier') rowElementVars.add(param.name);
          if (param?.type === 'ArrayPattern') {
            // .forEach(([label, value]) => ...) destructures the row's children
            result.colIndices.push(param.elements.length - 1);
          }
        }
      },
      ForOfStatement(node) {
        if (!resolvesToRowCollection(node.right)) return;
        result.iteratesRows = true;
        const left = node.left.type === 'VariableDeclaration' ? node.left.declarations[0]?.id : node.left;
        if (left?.type === 'Identifier') rowElementVars.add(left.name);
      },
    });

    if (rowCollections.size + rowElementVars.size > before) grew = true;
  }

  // --- indexed access ------------------------------------------------------
  walk.simple(ast, {
    MemberExpression(node) {
      if (!node.computed) return;
      const idx = node.property?.type === 'Literal' && typeof node.property.value === 'number'
        ? node.property.value
        : null;
      if (idx === null) return;

      // block.children[N] or rows[N]
      if (resolvesToRowCollection(node.object)) {
        result.rowIndices.push(idx);
        return;
      }
      // row.children[N]
      const obj = unwrapSpread(node.object);
      if (
        obj?.type === 'MemberExpression' &&
        !obj.computed &&
        obj.property?.name === 'children' &&
        obj.object?.type === 'Identifier' &&
        rowElementVars.has(obj.object.name)
      ) {
        result.colIndices.push(idx);
      }
    },

    VariableDeclarator(node) {
      // const [label, value] = row.children
      if (node.id.type !== 'ArrayPattern' || !node.init) return;
      const inner = unwrapSpread(node.init);
      if (
        inner?.type === 'MemberExpression' &&
        !inner.computed &&
        inner.property?.name === 'children' &&
        inner.object?.type === 'Identifier' &&
        rowElementVars.has(inner.object.name)
      ) {
        result.colIndices.push(node.id.elements.length - 1);
      }
    },

    CallExpression(node) {
      const callee = node.callee;
      if (callee?.type !== 'MemberExpression') return;
      const name = callee.property?.name;
      if (name === 'querySelector' || name === 'querySelectorAll') {
        result.usesQuerySelector = true;
        const arg = node.arguments[0];
        if (arg?.type !== 'Literal') result.usesDynamicSelector = true;
        else if (typeof arg.value === 'string' && /:scope\s*>\s*div/.test(arg.value)) {
          // reading rows generically - treat as iteration
          result.iteratesRows = true;
        }
      }
    },

    AssignmentExpression(node) {
      const left = node.left;
      if (left?.type === 'MemberExpression' && left.property?.name === 'innerHTML') {
        result.innerHTMLAssignments += 1;
        const r = node.right;
        const interpolated =
          r?.type === 'TemplateLiteral'
            ? r.expressions.length > 0
            : r?.type === 'BinaryExpression' && r.operator === '+';
        if (interpolated) result.innerHTMLWithInterpolation += 1;
      }
    },
  });

  // dataset.<key> reads
  walk.simple(ast, {
    MemberExpression(node) {
      if (
        !node.computed &&
        node.object?.type === 'MemberExpression' &&
        node.object.property?.name === 'dataset' &&
        node.property?.type === 'Identifier'
      ) {
        result.datasetKeys.push(node.property.name);
      }
    },
  });

  result.rowIndices = [...new Set(result.rowIndices)].sort((a, b) => a - b);
  result.colIndices = [...new Set(result.colIndices)].sort((a, b) => a - b);
  result.datasetKeys = [...new Set(result.datasetKeys)];

  return result;
}

/**
 * How many authored rows does the block appear to read?
 * Returns null when the access pattern is dynamic and no count can be inferred.
 */
export function inferredRowCount(js) {
  if (js.iteratesRows) return null; // variable by design
  const fromIndex = js.rowIndices.length ? Math.max(...js.rowIndices) + 1 : null;
  const fromDestructure = js.destructuredRowCount;
  if (fromIndex == null && fromDestructure == null) return null;
  return Math.max(fromIndex ?? 0, fromDestructure ?? 0);
}
