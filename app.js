
const $ = id => document.getElementById(id);

const editor = $('editor');

const state = {
  file: 'sample_design.v',
  modules: [],
  active: '',
  values: {},
  zoom: 1,
  dirty: false,
  model: null
};

const examples = {
  'AND gate': `module top_module(input wire a, input wire b, output wire y);
  assign y = a & b;
endmodule`,

  'Half adder': `module half_adder(input wire a, input wire b, output wire sum, output wire carry);
  assign sum = a ^ b;
  assign carry = a & b;
endmodule`,

  'Full adder': `module full_adder(input wire a, input wire b, input wire cin, output wire sum, output wire cout);
  wire p, g, h;
  assign p = a ^ b;
  assign g = a & b;
  assign h = p & cin;
  assign sum = p ^ cin;
  assign cout = g | h;
endmodule`,

  '2:1 multiplexer': `module mux2(input wire a, input wire b, input wire sel, output wire y);
  assign y = sel ? b : a;
endmodule`,

  'XOR gate': `module xor_gate(input wire a, input wire b, output wire y);
  assign y = a ^ b;
endmodule`,

  'Decoder': `module decoder(input wire a, input wire b, output wire y0, output wire y1, output wire y2, output wire y3);
  assign y0 = ~a & ~b;
  assign y1 = ~a & b;
  assign y2 = a & ~b;
  assign y3 = a & b;
endmodule`
};

function log(message, type = 'normal') {
  const line = document.createElement('div');
  line.className = `console-line ${type}`;

  const time = document.createElement('span');
  time.className = 'console-time';
  time.textContent = new Date().toLocaleTimeString();

  const text = document.createElement('span');
  text.textContent = message;

  line.append(time, text);
  $('console').appendChild(line);
  $('console').scrollTop = $('console').scrollHeight;
}

function cleanCode(code) {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ');
}

function splitPorts(header) {
  const ports = [];
  let direction = '';

  header.split(',').forEach(part => {
    const d = part.match(/\b(input|output|inout)\b/);

    if (d) direction = d[1];

    const name = part
      .replace(/\[[^\]]+\]/g, ' ')
      .replace(/\b(input|output|inout|wire|reg|logic|signed|unsigned|tri|integer|var)\b/g, ' ')
      .trim()
      .match(/[A-Za-z_$][\w$]*\s*$/);

    if (name && direction) {
      ports.push({
        name: name[0].trim(),
        direction
      });
    }
  });

  return ports;
}

function parseModules(source) {
  const code = cleanCode(source);
  const result = [];

  const re = /\bmodule\s+(?:automatic\s+|static\s+)?([A-Za-z_$][\w$]*)\s*(?:#\s*\([\s\S]*?\)\s*)?\(([^;]*?)\)\s*;([\s\S]*?)\bendmodule\b/g;

  let match;

  while ((match = re.exec(code))) {
    const ports = splitPorts(match[2]);
    const body = match[3];

    const declarations = /\b(input|output|inout)\s+(?:(?:wire|reg|logic|signed|unsigned)\s+)*(?:\[[^\]]+\]\s*)?([^;]+);/g;

    let decl;

    while ((decl = declarations.exec(body))) {
      decl[2].split(',').forEach(part => {
        const n = part.trim().match(/[A-Za-z_$][\w$]*\s*$/);

        if (n && !ports.some(p => p.name === n[0].trim())) {
          ports.push({
            name: n[0].trim(),
            direction: decl[1]
          });
        }
      });
    }

    const assigns = [];
    const assignRe = /\bassign\s+([A-Za-z_$][\w$]*)\s*=\s*([^;]+);/g;

    let a;

    while ((a = assignRe.exec(body))) {
      assigns.push({
        target: a[1],
        expression: a[2].trim(),
        kind: 'assign'
      });
    }

    const gates = [];

    const gateRe = /\b(and|or|not|nand|nor|xor|xnor|buf)\s*(?:#\s*\([^)]*\)\s*)?([A-Za-z_$][\w$]*)?\s*\(([^;]+)\);/g;

    let g;

    while ((g = gateRe.exec(body))) {
      const args = g[3].split(',').map(x => x.trim());

      if (args.length >= 2) {
        gates.push({
          type: g[1],
          target: args[0],
          inputs: args.slice(1),
          instance: g[2] || g[1]
        });
      }
    }

    result.push({
      name: match[1],
      ports,
      body,
      assigns,
      gates
    });
  }

  return result;
}

function tokenize(expr) {
  return expr.match(
    /(?:\d+'[bBoOdDhH][0-9a-fA-F_xXzZ]+)|(?:\d+)|(?:[A-Za-z_$][\w$]*)|(?:===|!==|==|!=|&&|\|\||\?|:|[()~!&|^+*])/g
  ) || [];
}

function parseExpression(expression) {
  const tokens = tokenize(expression);
  let index = 0;

  const precedence = {
    '?': 1,
    '|': 2,
    '||': 2,
    '^': 3,
    '&': 4,
    '&&': 4,
    '+': 5,
    '*': 6
  };

  function primary() {
    const token = tokens[index++];

    if (token === undefined) {
      return { type: 'const', value: 0 };
    }

    if (token === '(') {
      const node = expressionNode(0);

      if (tokens[index] === ')') index++;

      return node;
    }

    if (token === '~' || token === '!') {
      return {
        type: 'not',
        child: primary()
      };
    }

    if (/^(?:\d+'[bBoOdDhH]|\d)/.test(token)) {
      return {
        type: 'const',
        value: literalValue(token)
      };
    }

    return {
      type: 'signal',
      name: token
    };
  }

  function expressionNode(min) {
    let left = primary();

    while (index < tokens.length) {
      const op = tokens[index];
      const p = precedence[op];

      if (p === undefined || p < min) break;

      index++;

      if (op === '?') {
        const yes = expressionNode(0);

        if (tokens[index] === ':') index++;

        const no = expressionNode(p);

        left = {
          type: 'mux',
          select: left,
          yes,
          no
        };
      } else {
        const right = expressionNode(p + 1);

        left = {
          type: 'gate',
          op,
          left,
          right
        };
      }
    }

    return left;
  }

  return expressionNode(0);
}

function literalValue(token) {
  if (/^\\d+'[bB]/.test(token)) {
    return parseInt(
      token.split(/[bB]/)[1]
        .replace(/_/g, '')
        .replace(/[xXzZ]/g, '0'),
      2
    ) & 1;
  }

  if (/^\\d+'[hH]/.test(token)) {
    return parseInt(
      token.split(/[hH]/)[1]
        .replace(/_/g, '')
        .replace(/[xXzZ]/g, '0'),
      16
    ) & 1;
  }

  if (/^\\d+'[dD]/.test(token)) {
    return parseInt(token.split(/[dD]/)[1], 10) & 1;
  }

  return Number(token) & 1;
}

function evalAst(node, values) {
  if (!node) return 0;

  if (node.type === 'const') {
    return node.value;
  }

  if (node.type === 'signal') {
    return Number(values[node.name] ?? 0) & 1;
  }

  if (node.type === 'not') {
    return evalAst(node.child, values) ? 0 : 1;
  }

  if (node.type === 'mux') {
    return evalAst(node.select, values)
      ? evalAst(node.yes, values)
      : evalAst(node.no, values);
  }

  const a = evalAst(node.left, values);
  const b = evalAst(node.right, values);

  if (node.op === '&' || node.op === '&&') return a & b;
  if (node.op === '|' || node.op === '||') return a | b;
  if (node.op === '^') return a ^ b;
  if (node.op === '+') return (a + b) & 1;
  if (node.op === '*') return a & b;

  return 0;
}

function gateLabel(op) {
  return ({
    '&': 'AND',
    '&&': 'AND',
    '|': 'OR',
    '||': 'OR',
    '^': 'XOR',
    '+': 'ADD',
    '*': 'AND'
  })[op] || op.toUpperCase();
}

function buildModel(module) {
  const inputs = module.ports.filter(
    p => p.direction === 'input' || p.direction === 'inout'
  );

  const outputs = module.ports.filter(
    p => p.direction === 'output' || p.direction === 'inout'
  );

  const asts = module.assigns.map(a => ({
    ...a,
    ast: parseExpression(a.expression)
  }));

  const gates = module.gates.map(g => ({
    ...g,
    label: g.type.toUpperCase()
  }));

  return {
    inputs,
    outputs,
    asts,
    gates,
    module
  };
}

function calculate(model) {
  const values = { ...state.values };

  model.inputs.forEach(p => {
    values[p.name] = Number(values[p.name] || 0) & 1;
  });

  for (let pass = 0; pass < Math.max(2, model.asts.length + 1); pass++) {
    model.asts.forEach(a => {
      values[a.target] = evalAst(a.ast, values);
    });

    model.gates.forEach(g => {
      const args = g.inputs.map(n => Number(values[n] || 0));

      let v = args.reduce((x, y) => x & y, 1);

      if (g.type === 'or' || g.type === 'nor') {
        v = args.reduce((x, y) => x | y, 0);
      }

      if (g.type === 'xor' || g.type === 'xnor') {
        v = args.reduce((x, y) => x ^ y, 0);
      }

      if (g.type === 'not') {
        v = args[0] ? 0 : 1;
      }

      if (g.type === 'nand' || g.type === 'nor' || g.type === 'xnor') {
        v = v ? 0 : 1;
      }

      values[g.target] = v;
    });
  }

  return values;
}

function createSvg(tag, attrs = {}) {
  const node = document.createElementNS(
    'http://www.w3.org/2000/svg',
    tag
  );

  Object.entries(attrs).forEach(([k, v]) => {
    node.setAttribute(k, v);
  });

  return node;
}

function renderCircuit(model) {
  const host = $('visualizer');
  host.replaceChildren();

  const width = Math.max(
    760,
    220 +
    model.inputs.length * 10 +
    (model.asts.length + model.gates.length) * 150 +
    model.outputs.length * 100
  );

  const rows = Math.max(
    model.inputs.length,
    model.outputs.length,
    model.asts.length + model.gates.length,
    1
  );

  const height = Math.max(340, 100 + rows * 76);

  const svg = createSvg('svg', {
    class: 'circuit-svg',
    width,
    height,
    viewBox: `0 0 ${width} ${height}`
  });

  const values = calculate(model);

  const inputX = 65;
  const gateX = 350;
  const outputX = width - 95;

  const inputY = {};

  model.inputs.forEach((p, i) => {
    const y = 65 + i * 68;

    inputY[p.name] = y;

    svg.appendChild(createSvg('path', {
      d: `M 108 ${y} H ${gateX - 45}`,
      class: values[p.name] ? 'wire active' : 'wire'
    }));

    svg.appendChild(createSvg('rect', {
      x: 22,
      y: y - 15,
      width: 86,
      height: 30,
      rx: 7,
      class: 'port-node'
    }));

    const label = createSvg('text', {
      x: 34,
      y: y + 4,
      class: 'pin-label'
    });

    label.textContent = p.name;
    svg.appendChild(label);

    const bit = createSvg('text', {
      x: 94,
      y: y + 4,
      class: 'gate-label'
    });

    bit.textContent = values[p.name];
    svg.appendChild(bit);
  });

  const graphItems = [];

  model.asts.forEach(a => {
    collectAstGates(a.ast, a.target, graphItems);
  });

  model.gates.forEach(g => {
    graphItems.push({
      type: 'primitive',
      gate: g
    });
  });

  const uniqueItems = graphItems.slice(0, 12);

  uniqueItems.forEach((item, i) => {
    const y = 65 + i * 68;
    const x = gateX + (i % 2) * 115;

    const key = item.target || item.gate.target;

    const gateType = item.type === 'primitive'
      ? item.gate.label
      : item.type;

    const paths = {
      AND: `M ${x+4} ${y-20} H ${x+31} C ${x+58} ${y-20} ${x+69} ${y-9} ${x+69} ${y} C ${x+69} ${y+9} ${x+58} ${y+20} ${x+31} ${y+20} H ${x+4} Z`,

      NAND: `M ${x+4} ${y-20} H ${x+27} C ${x+54} ${y-20} ${x+63} ${y-9} ${x+63} ${y} C ${x+63} ${y+9} ${x+54} ${y+20} ${x+27} ${y+20} H ${x+4} Z`,

      OR: `M ${x+4} ${y-20} Q ${x+27} ${y-20} ${x+43} ${y} Q ${x+27} ${y+20} ${x+4} ${y+20} Q ${x+23} ${y} ${x+4} ${y-20} Z`,

      XOR: `M ${x+10} ${y-20} Q ${x+29} ${y} ${x+10} ${y+20} M ${x+16} ${y-20} Q ${x+39} ${y-20} ${x+61} ${y} Q ${x+39} ${y+20} ${x+16} ${y+20} Q ${x+35} ${y} ${x+16} ${y-20}`,

      XNOR: `M ${x+10} ${y-20} Q ${x+29} ${y} ${x+10} ${y+20} M ${x+16} ${y-20} Q ${x+39} ${y-20} ${x+58} ${y} Q ${x+39} ${y+20} ${x+16} ${y+20} Q ${x+35} ${y} ${x+16} ${y-20}`,

      NOT: `M ${x+12} ${y-20} L ${x+56} ${y} L ${x+12} ${y+20} Z`,

      NOR: `M ${x+4} ${y-20} Q ${x+27} ${y-20} ${x+43} ${y} Q ${x+27} ${y+20} ${x+4} ${y+20} Q ${x+23} ${y} ${x+4} ${y-20} Z`,

      MUX: `M ${x+10} ${y-22} L ${x+58} ${y-14} L ${x+58} ${y+14} L ${x+10} ${y+22} Z`,

      ADD: `M ${x+5} ${y-20} H ${x+65} V ${y+20} H ${x+5} Z`
    };

    const group = createSvg('g', {
      class: 'gate-node',
      tabindex: 0,
      role: 'button'
    });

    group.appendChild(createSvg('path', {
      d: paths[gateType] || paths.AND,
      class: 'gate-shape'
    }));

    if (
      gateType === 'NAND' ||
      gateType === 'NOR' ||
      gateType === 'XNOR' ||
      gateType === 'NOT'
    ) {
      group.appendChild(createSvg('circle', {
        cx: x + (gateType === 'NOT' ? 61 : 70),
        cy: y,
        r: 4,
        class: 'gate-shape'
      }));
    }

    const label = createSvg('text', {
      x: x + 37,
      y: y + 4,
      class: 'gate-label'
    });

    label.textContent = gateType;
    group.appendChild(label);

    const target = createSvg('text', {
      x: x + 38,
      y: y + 34,
      class: 'pin-label',
      'text-anchor': 'middle'
    });

    target.textContent = key || 'logic';
    group.appendChild(target);

    group.addEventListener('click', () => {
      document.querySelectorAll('.gate-node').forEach(n => {
        n.classList.remove('selected');
      });

      group.classList.add('selected');

      log(
        `Selected ${label.textContent} gate${key ? ` driving ${key}` : ''}.`,
        'success'
      );
    });

    svg.appendChild(group);

    if (i === 0) {
      svg.appendChild(createSvg('path', {
        d: `M ${inputX + 86} ${inputY[model.inputs[0]?.name] || y} H ${x}`,
        class: 'wire'
      }));
    }
  });

  model.outputs.forEach((p, i) => {
    const y = 65 + i * 68;
    const value = Number(values[p.name] || 0);

    svg.appendChild(createSvg('path', {
      d: `M ${gateX + 76} ${y} H ${outputX}`,
      class: value ? 'wire active' : 'wire'
    }));

    svg.appendChild(createSvg('rect', {
      x: outputX,
      y: y - 15,
      width: 78,
      height: 30,
      rx: 7,
      class: 'output-node'
    }));

    const label = createSvg('text', {
      x: outputX + 9,
      y: y + 4,
      class: 'pin-label'
    });

    label.textContent = p.name;
    svg.appendChild(label);

    const bit = createSvg('text', {
      x: outputX + 65,
      y: y + 4,
      class: 'gate-label'
    });

    bit.textContent = value;
    svg.appendChild(bit);
  });

  if (!uniqueItems.length && model.outputs.length) {
    const hint = createSvg('text', {
      x: width / 2,
      y: height - 25,
      class: 'canvas-hint',
      'text-anchor': 'middle'
    });

    hint.textContent = 'Direct signal assignment · no logic gate required';
    svg.appendChild(hint);
  }

  host.appendChild(svg);

  host.style.width = `${width}px`;
  host.style.height = `${height}px`;

  $('canvasSummary').textContent =
    `${model.inputs.length} inputs · ${uniqueItems.length} logic elements · ${model.outputs.length} outputs`;
}

function collectAstGates(ast, target, list) {
  if (!ast) return;

  if (ast.type === 'gate') {
    collectAstGates(ast.left, '', list);
    collectAstGates(ast.right, '', list);

    list.push({
      type: gateLabel(ast.op),
      target,
      ast
    });

  } else if (ast.type === 'not') {
    collectAstGates(ast.child, '', list);

    list.push({
      type: 'NOT',
      target,
      ast
    });

  } else if (ast.type === 'mux') {
    collectAstGates(ast.select, '', list);
    collectAstGates(ast.yes, '', list);
    collectAstGates(ast.no, '', list);

    list.push({
      type: 'MUX',
      target,
      ast
    });
  }
}

function renderIO(model) {
  const inputs = $('inputControls');
  const outputs = $('outputValues');

  inputs.replaceChildren();
  outputs.replaceChildren();

  $('inputCount').textContent = model.inputs.length;
  $('outputCount').textContent = model.outputs.length;

  model.inputs.forEach(port => {
    if (!(port.name in state.values)) {
      state.values[port.name] = 0;
    }

    const row = document.createElement('div');
    row.className = 'signal-row';

    const name = document.createElement('span');
    name.className = 'signal-name';
    name.textContent = port.name;

    const control = document.createElement('div');
    control.className = 'signal-control';

    const bit = document.createElement('span');
    bit.className = 'bit-value';
    bit.textContent = state.values[port.name];

    const toggle = document.createElement('button');

    toggle.className =
      `toggle ${state.values[port.name] ? 'on' : ''}`;

    toggle.setAttribute('aria-label', `Toggle ${port.name}`);

    toggle.setAttribute(
      'aria-pressed',
      String(Boolean(state.values[port.name]))
    );

    toggle.addEventListener('click', () => {
      state.values[port.name] = state.values[port.name] ? 0 : 1;
      updateSimulation();
    });

    control.append(bit, toggle);
    row.append(name, control);
    inputs.appendChild(row);
  });

  model.outputs.forEach(port => {
    const row = document.createElement('div');
    row.className = 'signal-row';

    const name = document.createElement('span');
    name.className = 'signal-name';
    name.textContent = port.name;

    const value = document.createElement('span');
    value.className = 'output-bit';
    value.id = `out-${port.name}`;
    value.textContent = '0';

    row.append(name, value);
    outputs.appendChild(row);
  });

  if (!model.inputs.length) {
    inputs.innerHTML =
      '<div class="muted-empty">This module has no input ports.</div>';
  }

  if (!model.outputs.length) {
    outputs.innerHTML =
      '<div class="muted-empty">This module has no output ports.</div>';
  }
}

function updateSimulation() {
  if (!state.model) return;

  const values = calculate(state.model);

  state.model.outputs.forEach(p => {
    const el = $(`out-${p.name}`);

    if (el) {
      el.textContent = values[p.name] ?? 0;
      el.classList.toggle('low', !values[p.name]);
    }
  });

  state.model.inputs.forEach(p => {
    const row = [...$('inputControls').children].find(
      n => n.querySelector('.signal-name')?.textContent === p.name
    );

    if (!row) return;

    row.querySelector('.bit-value').textContent =
      state.values[p.name];

    const toggle = row.querySelector('.toggle');

    toggle.classList.toggle(
      'on',
      Boolean(state.values[p.name])
    );

    toggle.setAttribute(
      'aria-pressed',
      String(Boolean(state.values[p.name]))
    );
  });

  renderCircuit(state.model);
}

function selectModule(name) {
  const module = state.modules.find(m => m.name === name);

  if (!module) return;

  state.active = name;
  state.model = buildModel(module);

  $('moduleSelect').value = name;

  state.model.inputs.forEach(p => {
    if (!(p.name in state.values)) {
      state.values[p.name] = 0;
    }
  });

  $('selectedModule').textContent = name;

  renderIO(state.model);
  updateSimulation();

  log(`Active module: ${name}`, 'success');
}

function runDesign() {
  const source = editor.value;
  const parsed = parseModules(source);

  state.modules = parsed;
  state.dirty = false;

  $('editorStatus').textContent = 'Compiled locally';

  $('diagramStatus').textContent = parsed.length
    ? `${parsed.length} module${parsed.length === 1 ? '' : 's'}`
    : 'No modules';

  const select = $('moduleSelect');
  select.replaceChildren();

  parsed.forEach(m => {
    const option = document.createElement('option');
    option.value = m.name;
    option.textContent = m.name;
    select.appendChild(option);
  });

  if (!parsed.length) {
    state.model = null;

    $('visualizer').innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">!</div>
        <strong>No module found</strong>
        <span>Check module declarations and endmodule keywords.</span>
      </div>
    `;

    $('inputControls').innerHTML =
      '<div class="muted-empty">No inputs available.</div>';

    $('outputValues').innerHTML =
      '<div class="muted-empty">No outputs available.</div>';

    $('selectedModule').textContent = 'No module selected';

    $('canvasSummary').textContent = 'No design parsed';

    log(
      'No modules detected. Expected module ... endmodule.',
      'error'
    );

    return;
  }

  const preferred = parsed.some(m => m.name === state.active)
    ? state.active
    : parsed[0].name;

  log(
    `Parsed ${parsed.length} module${parsed.length === 1 ? '' : 's'} successfully.`,
    'success'
  );

  selectModule(preferred);

  log('Combinational simulation ready. Toggle inputs to evaluate outputs.');

  const unsupported =
    /\balways(_comb|_ @\s*\*)?|\bposedge\b|\bnegedge\b|\bcase\b|\bfunction\b/.test(
      cleanCode(source)
    );

  if (unsupported) {
    log(
      'Sequential/procedural constructs were detected. This preview currently evaluates supported continuous assignments and gate primitives only.',
      'error'
    );
  }
}

function setFileName(name) {
  state.file = name;
  $('fileName').textContent = name;
}

function openFile(file) {
  if (!file) return;

  if (!/\.(v|sv)$/i.test(file.name)) {
    log('Choose a .v or .sv Verilog source file.', 'error');
    return;
  }

  const reader = new FileReader();

  reader.onload = () => {
    editor.value = String(reader.result);

    setFileName(file.name);
    syncEditor();

    log(`Opened ${file.name}.`, 'success');

    runDesign();
  };

  reader.onerror = () => {
    log(`Could not read ${file.name}.`, 'error');
  };

  reader.readAsText(file);
}

function syncEditor() {
  const count = editor.value.split('\n').length;

  $('lineNumbers').textContent = Array.from(
    { length: count },
    (_, i) => i + 1
  ).join('\n');

  $('lineNumbers').scrollTop = editor.scrollTop;

  const before = editor.value
    .slice(0, editor.selectionStart)
    .split('\n');

  $('cursorInfo').textContent =
    `Ln ${before.length}, Col ${before[before.length - 1].length + 1}`;
}

$('openBtn').addEventListener('click', () => {
  $('fileInput').click();
});

$('fileInput').addEventListener('change', e => {
  openFile(e.target.files[0]);
  e.target.value = '';
});

$('sampleBtn').addEventListener('click', () => {
  const menu = document.createElement('div');
  menu.className = 'example-menu';

  Object.entries(examples).forEach(([name, code]) => {
    const button = document.createElement('button');
    button.textContent = name;

    button.addEventListener('click', () => {
      editor.value = code;

      setFileName(
        `${name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.v`
      );

      menu.remove();
      syncEditor();
      runDesign();
    });

    menu.appendChild(button);
  });

  const old = document.querySelector('.example-menu');

  if (old) old.remove();

  $('sampleBtn').appendChild(menu);

  document.addEventListener('click', function closeMenu(event) {
    if (
      !menu.contains(event.target) &&
      event.target !== $('sampleBtn')
    ) {
      menu.remove();
      document.removeEventListener('click', closeMenu);
    }
  }, { once: true });
});

$('runBtn').addEventListener('click', runDesign);

$('newBtn').addEventListener('click', () => {
  editor.value = '';

  setFileName('untitled.v');

  state.values = {};
  state.modules = [];
  state.active = '';
  state.model = null;

  syncEditor();

  $('visualizer').innerHTML = `
    <div class="empty-state">
      <div class="empty-icon">⌁</div>
      <strong>Start with a blank design</strong>
      <span>Write a module, then run the design.</span>
    </div>
  `;

  $('moduleSelect').innerHTML =
    '<option value="">No module</option>';

  $('selectedModule').textContent = 'No module selected';

  $('inputControls').innerHTML =
    '<div class="muted-empty">Input switches appear here.</div>';

  $('outputValues').innerHTML =
    '<div class="muted-empty">Calculated outputs appear here.</div>';

  $('canvasSummary').textContent = 'Waiting for a design';
  $('diagramStatus').textContent = 'Ready';
  $('editorStatus').textContent = 'New file';

  log('Created a new file.');
});

$('saveBtn').addEventListener('click', () => {
  const blob = new Blob(
    [editor.value],
    { type: 'text/plain' }
  );

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');

  a.href = url;

  a.download = /\.(v|sv)$/i.test(state.file)
    ? state.file
    : 'design.v';

  a.click();

  URL.revokeObjectURL(url);

  log(`Exported ${a.download}.`, 'success');
});

$('clearConsoleBtn').addEventListener('click', () => {
  $('console').replaceChildren();
  log('Terminal cleared.');
});

$('moduleSelect').addEventListener('change', e => {
  selectModule(e.target.value);
});

editor.addEventListener('input', () => {
  state.dirty = true;
  $('editorStatus').textContent = 'Unsaved changes';
  syncEditor();
});

editor.addEventListener('scroll', () => {
  $('lineNumbers').scrollTop = editor.scrollTop;
});

editor.addEventListener('click', syncEditor);
editor.addEventListener('keyup', syncEditor);

editor.addEventListener('keydown', e => {
  if (e.key === 'Tab') {
    e.preventDefault();

    editor.setRangeText(
      '  ',
      editor.selectionStart,
      editor.selectionEnd,
      'end'
    );

    syncEditor();
  }

  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    e.preventDefault();
    runDesign();
  }
});

$('zoomIn').addEventListener('click', () => {
  state.zoom = Math.min(1.6, state.zoom + .1);

  $('visualizer').style.transform =
    `scale(${state.zoom})`;
});

$('zoomOut').addEventListener('click', () => {
  state.zoom = Math.max(.55, state.zoom - .1);

  $('visualizer').style.transform =
    `scale(${state.zoom})`;
});

$('fitBtn').addEventListener('click', () => {
  state.zoom = 1;

  $('visualizer').style.transform = 'scale(1)';

  $('canvasWrap').scrollTo({
    left: 0,
    top: 0,
    behavior: 'smooth'
  });
});

editor.value = examples['Full adder'];

setFileName('full_adder.v');
syncEditor();
runDesign();

log(
  'VeriViz ready. Supported preview: bitwise continuous assignments and common gate primitives.',
  'success'
);
