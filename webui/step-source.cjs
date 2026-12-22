const fs = require('node:fs');
const path = require('node:path');

// Keep locator labels for orientation. Do not copy typed values, request bodies,
// callback implementations or arbitrary string literals into the run history.
const locatorMethods = new Set(['getByRole', 'getByLabel', 'getByPlaceholder', 'getByText', 'getByTitle', 'getByAltText', 'getByTestId', 'button', 'link', 'field', 'region', 'step']);
const inputMethods = new Set(['fill', 'type', 'press', 'pressSequentially', 'insertText', 'setInputFiles', 'selectOption']);

function fragment(ts, source, call) {
  const edits = [];
  function hide(node, replacement = '…') {
    edits.push([node.getStart(source), node.end, replacement]);
  }
  function walk(node, label = false) {
    if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) return hide(node, '() => { … }');
    if (ts.isCallExpression(node)) {
      const name = node.expression.name?.text ?? node.expression.text;
      walk(node.expression);
      for (const arg of node.arguments) {
        if (inputMethods.has(name)) hide(arg);
        else if (name === 'goto' && ts.isStringLiteral(arg) && arg.text === '/') continue;
        else if (name === 'toHaveCount' && ts.isNumericLiteral(arg)) continue;
        else walk(arg, locatorMethods.has(name));
      }
      return;
    }
    if (ts.isPropertyAssignment(node)) return walk(node.initializer, label && node.name.getText(source) === 'name');
    if (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node) || ts.isRegularExpressionLiteral(node)) {
      if (!label || !ts.isStringLiteral(node) || /[@?=]|token|secret|bearer/i.test(node.text)) hide(node, "'…'");
      return;
    }
    if (ts.isNumericLiteral(node)) return hide(node);
    ts.forEachChild(node, child => walk(child, label));
  }
  walk(call);
  const start = call.getStart(source);
  let code = call.getText(source);
  for (const [a, b, replacement] of edits.reverse()) {
    code = code.slice(0, a - start) + replacement + code.slice(b - start);
  }
  if (ts.isAwaitExpression(call.parent)) code = 'await ' + code;
  return code.length > 800 ? code.slice(0, 800) + '…' : code;
}

function sourceReader(directory) {
  const files = new Map();
  return (location, category) => {
    if (!location?.file || !directory) return {};
    try {
      const root = fs.realpathSync(directory);
      const absolute = fs.realpathSync(location.file);
      const file = path.relative(root, absolute).split(path.sep).join('/');
      if (path.isAbsolute(file) || file.startsWith('../') || !/\.[cm]?[jt]sx?$/i.test(file)) return {};
      const { line, column } = location;
      const position = { file, line, column };
      const ts = require('typescript');
      if (!files.has(file)) {
        if (fs.statSync(absolute).size > 2_000_000) return position;
        const source = ts.createSourceFile(file, fs.readFileSync(absolute, 'utf8'), ts.ScriptTarget.Latest, true);
        files.set(file, source);
      }
      const source = files.get(file);
      if (!column || !line || source.parseDiagnostics.length) return position;
      const offset = source.getPositionOfLineAndCharacter(line - 1, column - 1);
      let call;
      function locate(node) {
        if (offset < node.getStart(source) || offset >= node.end) return;
        if (ts.isFunctionLike(node)) call = null;
        if (ts.isCallExpression(node)) call = node;
        ts.forEachChild(node, locate);
      }
      locate(source);
      // An expect location can point at the start of expect() or at its matcher.
      if (category === 'expect') {
        while (call && !/^to[A-Z]/.test(call.expression.name?.text ?? '')) {
          let parent = call.parent;
          while (ts.isPropertyAccessExpression(parent)) parent = parent.parent;
          call = ts.isCallExpression(parent) ? parent : null;
        }
      }
      if (!call) return position;
      const method = call.expression.name?.text ?? call.expression.text;
      return { ...position, method, code: fragment(ts, source, call) };
    } catch {
      // Missing or unsupported source must never interrupt an evaluation.
      return {};
    }
  };
}

module.exports = { sourceReader };
