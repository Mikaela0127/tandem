// What a screen reader needs from every control in the app, checked in the source: a new
// control without it fails here. The rules are named in the messages below.
const fs = require('fs');
const path = require('path');
const { parseSync, traverse, types } = require('@babel/core');

const root = path.join(__dirname, '..');
const TOUCHABLES = ['TouchableOpacity', 'TouchableHighlight', 'TouchableWithoutFeedback', 'Pressable'];
const NEED_LABEL = ['Switch', 'TextInput', 'CustomDropdown', 'AccessibleSlider'];
// Children that say nothing by themselves.
const SILENT = ['View', 'Icon', 'MCIcon', 'FilterIcon', 'ClearIcon', 'SortIcon', 'ActivityIndicator', 'Image', 'Animated.View', ...TOUCHABLES];

function sources(folder) {
  return fs.readdirSync(folder, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) return sources(full);
    return entry.name.endsWith('.jsx') ? [full] : [];
  });
}

const nameOf = node => {
  const { name } = node.openingElement;
  return types.isJSXMemberExpression(name) ? `${name.object.name}.${name.property.name}` : name.name;
};

const attribute = (node, name) =>
  node.openingElement.attributes.find(a => types.isJSXAttribute(a) && a.name.name === name);

const isFalse = attr =>
  Boolean(attr) && types.isJSXExpressionContainer(attr.value) && types.isBooleanLiteral(attr.value.expression, { value: false });

function problemsIn(file) {
  const code = fs.readFileSync(file, 'utf8');
  const ast = parseSync(code, {
    filename: file,
    babelrc: false,
    configFile: false,
    parserOpts: { plugins: ['jsx'] },
  });
  const problems = [];
  traverse(ast, {
    JSXElement(element) {
      const { node } = element;
      const name = nameOf(node);
      const report = message =>
        problems.push(`${path.relative(root, file)}:${node.loc.start.line} ${name}: ${message}`);
      const labelled = attribute(node, 'accessibilityLabel');

      if (NEED_LABEL.includes(name)) {
        if (!labelled) report('needs an accessibilityLabel');
        return;
      }
      const state = attribute(node, 'accessibilityState');
      const busy = state && code.slice(state.start, state.end).includes('busy');
      if (name === 'Slider' && !file.endsWith('AccessibleSlider.jsx')) report('use AccessibleSlider');
      if ((busy || attribute(node, 'accessibilityValue')) && !labelled) {
        report('needs an accessibilityLabel: Android reads only the value or "busy" without it');
      }
      if (!TOUCHABLES.includes(name)) return;
      if (name !== 'Pressable' && attribute(node, 'onAccessibilityEscape')) {
        report('drops onAccessibilityEscape: put it on a View or Pressable');
      }
      // It only catches taps, as the page behind a dialog does.
      if (isFalse(attribute(node, 'accessible'))) {
        const hidden =
          attribute(node, 'importantForAccessibility') ||
          node.openingElement.attributes.some(types.isJSXSpreadAttribute);
        if (!hidden) report('is still a stop for TalkBack: add importantForAccessibility="no"');
        return;
      }

      if (!attribute(node, 'accessibilityRole')) report('needs an accessibilityRole');
      let speaks = false;
      let holdsControl = false;
      element.traverse({
        JSXElement(child) {
          const childName = nameOf(child.node);
          if (!SILENT.includes(childName)) speaks = true;
          if ([...TOUCHABLES, ...NEED_LABEL].includes(childName)) holdsControl = true;
        },
      });
      if (!speaks && !labelled) report('shows no text, so it needs an accessibilityLabel');
      if (holdsControl && !attribute(node, 'accessibilityActions')) {
        report('hides the controls inside it: give it accessibilityActions, or accessible={false}');
      }
    },
  });
  return problems;
}

test('every control has a name and a role, and none is hidden inside another', () => {
  expect(sources(path.join(root, 'main')).flatMap(problemsIn)).toEqual([]);
});
