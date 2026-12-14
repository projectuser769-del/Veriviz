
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
endmodule`,

  'NAND gate': `module nand_gate(input wire a, input wire b, output wire y);
  nand g1(y, a, b);
endmodule`,

  'Comparator': `module comparator(input wire a, input wire b, output wire equal, output wire different);
  assign equal = ~(a ^ b);
  assign different = a ^ b;
endmodule`
};

function log(message, type = 'normal') {
  const consoleEl = $('console');

  if (!consoleEl) return;

  const line = document.createElement('div');
  line.className = `console-line ${type}`;

  const time = document.createElement('span');
  time.className = 'console-time';
  time.textContent = new Date().toLocaleTimeString();

  const text = document.createElement('span');
  text.textContent = message;

  line.append(time, text);

  consoleEl.appendChild(line);
  consoleEl.scrollTop = consoleEl.scrollHeight;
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
    const dir = part.match(/\b(input|output|inout)\b/);

    if (dir) direction = dir[1];

    const cleaned = part
      .replace(/\[[^\]]+\]/g, ' ')
      .replace(/\b(input|output|inout|wire|reg|logic|signed|unsigned|tri|integer|var)\b/g, ' ')
      .trim();

    const match = cleaned.match(/[A-Za-z_$][\w$]*\s*$/);

    if (match && direction) {
      const name = match[0].trim();

      if (!ports.some(p => p.name === name)) {
        ports.push({
          name,
          direction
        });
      }
    }
  });

  return ports;
}

function parseModules(source) {
  const code = cleanCode(source);
  const result = [];

  const moduleRegex =
    /\bmodule\s+(?:automatic\s+|static\s+)?([A-Za-z_$][\w$]*)\s*(?:#\s*\([\s\S]*?\)\s*)?\(([^;]*?)\)\s*;([\s\S]*?)\bendmodule\b/g;

  let match;

  while ((match = moduleRegex.exec(code))) {
    const ports = splitPorts(match[2]);
    const body = match[3];

    const declarationRegex =
      /\b(input|output|inout)\s+(?:(?:wire|reg|logic|signed|unsigned)\s+)*(?:\[[^\]]+\]\s*)?([^;]+);/g;

    let declaration;

    while ((declaration = declarationRegex.exec(body))) {
      declaration[2].split(',').forEach(part => {
        const nameMatch = part.trim().match(/[A-Za-z_$][\w$]*\s*$/);

        if (nameMatch) {
          const name = nameMatch[0].trim();

          if (!ports.some(p => p.name === name)) {
            ports.push({
              name,
              direction: declaration[1]
            });
          }
        }
      });
    }

    const assigns = [];

    const assignRegex =
      /\bassign\s+([A-Za-z_$][\w$]*)\s*=\s*([^;]+);/g;

    let assignment;

    while ((assignment = assignRegex.exec(body))) {
      assigns.push({
        target: assignment[1],
        expression: assignment[2].trim(),
        kind: 'assign'
      });
    }

    const gates = [];

    const gateRegex =
      /\b(and|or|not|nand|nor|xor|xnor|buf)\s*(?:#\s*\([^)]*\)\s*)?([A-Za-z_$][\w$]*)?\s*\(([^;]+)\);/g;

    let gate;

    while ((gate = gateRegex.exec(body))) {
      const args = gate[3].split(',').map(x => x.trim());

      if (args.length >= 2) {
        gates.push({
          type: gate[1].toLowerCase(),
          target: args[0],
          inputs: args.slice(1),
          instance: gate[2] || gate[1]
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

function tokenize(expression) {
  return expression.match(
    /(?:\d+'[bBoOdDhH][0-9a-fA-F_xXzZ]+)|(?:\d+)|(?:[A-Za-z_$][\w$]*)|(?:===|!==|==|!=|&&|\|\||\?|:|[()~!&|^+*]) /g
  ) || expression.match(
    /(?:\d+'[bBoOdDhH][0-9a-fA-F_xXzZ]+)|(?:\d+)|(?:[A-Za-z_$][\w$]*)|(?:===|!==|==|!=|&&|\|\||\?|:|[()~!&|^+*])/g
  ) || [];
}

function literalValue(token) {
  if (/^\d+'[bB]/.test(token)) {
    return parseInt(
      token.split(/[bB]/)[1]
        .replace(/_/g, '')
        .replace(/[xXzZ]/g, '0'),
      2
    ) & 1;
  }

  if (/^\d+'[hH]/.test(token)) {
    return parseInt(
      token.split(/[hH]/)[1]
        .replace(/_/g, '')
        .replace(/[xXzZ]/g, '0'),
      16
    ) & 1;
  }

  if (/^\d+'[dD]/.test(token)) {
    return parseInt(token.split(/[dD]/)[1], 10) & 1;
  }

  return Number(token) & 1;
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
      return {
        type: 'const',
        value: 0
      };
    }

    if (token === '(') {
      const node = expressionNode(0);

      if (tokens[index] === ')') {
        index++;
      }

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

  function expressionNode(minimum) {
    let left = primary();

    while (index < tokens.length) {
      const op = tokens[index];
      const level = precedence[op];

      if (level === undefined || level < minimum) {
        break;
      }

      index++;

      if (op === '?') {
        const yes = expressionNode(0);

        if (tokens[index] === ':') {
          index++;
        }

        const no = expressionNode(level);

        left = {
          type: 'mux',
          select: left,
          yes,
          no
        };
      } else {
        const right = expressionNode(level + 1);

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

  switch (node.op) {
    case '&':
    case '&&':
    case '*':
      return a & b;

    case '|':
    case '||':
      return a | b;

    case '^':
      return a ^ b;

    case '+':
      return (a + b) & 1;

    default:
      return 0;
  }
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
  const values = {
    ...state.values
  };

  model.inputs.forEach(port => {
    values[port.name] = Number(values[port.name] || 0) & 1;
  });

  for (
    let pass = 0;
    pass < Math.max(2, model.asts.length + model.gates.length + 1);
    pass++
  ) {
    model.asts.forEach(assignment => {
      values[assignment.target] = evalAst(
        assignment.ast,
        values
      );
    });

    model.gates.forEach(gate => {
      const args = gate.inputs.map(
        name => Number(values[name] || 0)
      );

      let result = args.reduce((a, b) => a & b, 1);

      if (gate.type === 'or' || gate.type === 'nor') {
        result = args.reduce((a, b) => a | b, 0);
      }

      if (gate.type === 'xor' || gate.type === 'xnor') {
        result = args.reduce((a, b) => a ^ b, 0);
      }

      if (gate.type === 'not') {
        result = args[0] ? 0 : 1;
      }

      if (gate.type === 'buf') {
        result = args[0] || 0;
      }

      if (['nand', 'nor', 'xnor'].includes(gate.type)) {
        result = result ? 0 : 1;
      }

      values[gate.target] = result;
    });
  }

  return values;
}

function buildCircuitGraph(model) {
  const assignmentMap = new Map(
    model.asts.map(item => [item.target, item])
  );

  const primitiveMap = new Map(
    model.gates.map(item => [item.target, item])
  );

  const inputNames = new Set(
    model.inputs.map(p => p.name)
  );

  const nodes = [];
  const signalCache = new Map();
  const astCache = new WeakMap();

  let sequence = 0;

  function makeNode(kind, properties = {}) {
    const node = {
      id: `node-${sequence++}`,
      kind,
      depth: 0,
      y: 0,
      x: 0,
      ...properties
    };

    nodes.push(node);

    return node;
  }

  function resolveSignal(name, stack = new Set()) {
    if (inputNames.has(name)) {
      if (!signalCache.has(name)) {
        signalCache.set(
          name,
          makeNode('input', { name })
        );
      }

      return signalCache.get(name);
    }

    if (signalCache.has(name)) {
      return signalCache.get(name);
    }

    if (stack.has(name)) {
      return makeNode('unknown', {
        name,
        cyclic: true
      });
    }

    const nextStack = new Set(stack);
    nextStack.add(name);

    if (assignmentMap.has(name)) {
      const assignment = assignmentMap.get(name);
      const result = resolveAst(assignment.ast, nextStack);

      signalCache.set(name, result);

      return result;
    }

    if (primitiveMap.has(name)) {
      const primitive = primitiveMap.get(name);

      const inputs = primitive.inputs.map(input =>
        resolveSignal(input, nextStack)
      );

      const node = makeNode('gate', {
        gateType: primitive.type.toUpperCase(),
        label: primitive.type.toUpperCase(),
        target: name,
        inputs,
        primitive: true
      });

      signalCache.set(name, node);

      return node;
    }

    if (/^[01]$/.test(name)) {
      return makeNode('constant', {
        name,
        value: Number(name)
      });
    }

    const unknown = makeNode('unknown', { name });

    signalCache.set(name, unknown);

    return unknown;
  }

  function resolveAst(ast, stack = new Set()) {
    if (!ast) {
      return makeNode('constant', {
        value: 0,
        name: '0'
      });
    }

    if (astCache.has(ast)) {
      return astCache.get(ast);
    }

    if (ast.type === 'signal') {
      return resolveSignal(ast.name, stack);
    }

    if (ast.type === 'const') {
      return makeNode('constant', {
        value: ast.value,
        name: String(ast.value)
      });
    }

    if (ast.type === 'not') {
      const input = resolveAst(ast.child, stack);

      const node = makeNode('gate', {
        gateType: 'NOT',
        label: 'NOT',
        inputs: [input],
        target: '',
        primitive: false
      });

      astCache.set(ast, node);

      return node;
    }

    if (ast.type === 'mux') {
      const select = resolveAst(ast.select, stack);
      const yes = resolveAst(ast.yes, stack);
      const no = resolveAst(ast.no, stack);

      const node = makeNode('gate', {
        gateType: 'MUX',
        label: 'MUX',
        inputs: [select, yes, no],
        target: '',
        primitive: false
      });

      astCache.set(ast, node);

      return node;
    }

    if (ast.type === 'gate') {
      const left = resolveAst(ast.left, stack);
      const right = resolveAst(ast.right, stack);

      const node = makeNode('gate', {
        gateType: gateLabel(ast.op),
        label: gateLabel(ast.op),
        inputs: [left, right],
        target: '',
        primitive: false
      });

      astCache.set(ast, node);

      return node;
    }

    return makeNode('unknown', {
      name: '?'
    });
  }

  model.outputs.forEach(port => {
    const source = resolveSignal(port.name);

    nodes.push({
      id: `output-${sequence++}`,
      kind: 'output',
      name: port.name,
      source,
      depth: 0,
      x: 0,
      y: 0
    });
  });

  function getDepth(node, visiting = new Set()) {
    if (!node || node.kind !== 'gate') {
      return 0;
    }

    if (visiting.has(node.id)) {
      return 0;
    }

    const next = new Set(visiting);
    next.add(node.id);

    return 1 + Math.max(
      0,
      ...node.inputs.map(input => getDepth(input, next))
    );
  }

  nodes.forEach(node => {
    if (node.kind === 'gate') {
      node.depth = getDepth(node);
    }
  });

  const gateNodes = nodes.filter(
    node => node.kind === 'gate'
  );

  gateNodes.forEach(node => {
    node.inputs.forEach(input => {
      if (!input) return;

      input.usedBy = input.usedBy || [];
      input.usedBy.push(node);
    });
  });

  const layers = new Map();

  nodes
    .filter(node =>
      ['input', 'constant', 'unknown', 'gate'].includes(node.kind)
    )
    .forEach(node => {
      const depth = node.kind === 'gate'
        ? node.depth
        : 0;

      if (!layers.has(depth)) {
        layers.set(depth, []);
      }

      layers.get(depth).push(node);
    });

  const maxDepth = Math.max(0, ...layers.keys());

  const top = 64;
  const rowGap = 78;

  layers.forEach((layer, depth) => {
    layer.forEach((node, index) => {
      node.x = depth === 0
        ? 35
        : 215 + (depth - 1) * 170;

      node.y = top + index * rowGap;
    });
  });

  const outputNodes = nodes.filter(
    node => node.kind === 'output'
  );

  outputNodes.forEach((node, index) => {
    node.x = 215 + maxDepth * 170;
    node.y = top + index * rowGap;
  });

  const allRows = [
    ...nodes.filter(n => n.kind !== 'output'),
    ...outputNodes
  ];

  const maxY = Math.max(
    250,
    ...allRows.map(node => node.y + 48)
  );

  const width = Math.max(
    760,
    215 + (maxDepth + 1) * 170 + 150
  );

  return {
    nodes,
    outputs: outputNodes,
    width,
    height: maxY + 55,
    maxDepth
  };
}

function gateLabel(op) {
  return {
    '&': 'AND',
    '&&': 'AND',
    '|': 'OR',
    '||': 'OR',
    '^': 'XOR',
    '+': 'ADD',
    '*': 'AND'
  }[op] || String(op).toUpperCase();
}

function createSvg(tag, attrs = {}) {
  const node = document.createElementNS(
    'http://www.w3.org/2000/svg',
    tag
  );

  Object.entries(attrs).forEach(([key, value]) => {
    node.setAttribute(key, value);
  });

  return node;
}

function svgText(parent, text, x, y, className, anchor) {
  const node = createSvg('text', {
    x,
    y,
    class: className,
    ...(anchor ? {
      'text-anchor': anchor
    } : {})
  });

  node.textContent = text;
  parent.appendChild(node);

  return node;
}

function referenceValue(node, values, visited = new Set()) {
  if (!node) return 0;

  if (node.kind === 'input') {
    return Number(values[node.name] || 0) & 1;
  }

  if (node.kind === 'constant') {
    return Number(node.value) & 1;
  }

  if (node.kind === 'unknown') {
    return Number(values[node.name] || 0) & 1;
  }

  if (visited.has(node.id)) {
    return 0;
  }

  const next = new Set(visited);
  next.add(node.id);

  const args = (node.inputs || []).map(input =>
    referenceValue(input, values, next)
  );

  switch (node.gateType) {
    case 'NOT':
      return args[0] ? 0 : 1;

    case 'NAND':
      return args.reduce((a, b) => a & b, 1) ? 0 : 1;

    case 'NOR':
      return args.reduce((a, b) => a | b, 0) ? 0 : 1;

    case 'XOR':
    case 'XNOR': {
      const result = args.reduce((a, b) => a ^ b, 0);

      return node.gateType === 'XNOR'
        ? (result ? 0 : 1)
        : result;
    }

    case 'OR':
      return args.reduce((a, b) => a | b, 0);

    case 'MUX':
      return args[0] ? args[1] : args[2];

    case 'BUF':
      return args[0] || 0;

    default:
      return args.reduce((a, b) => a & b, 1);
  }
}

function gateGeometry(type, x, y) {
  const paths = {
    AND: `M ${x + 12} ${y - 23}
          H ${x + 40}
          C ${x + 70} ${y - 23}, ${x + 70} ${y + 23}, ${x + 40} ${y + 23}
          H ${x + 12} Z`,

    NAND: `M ${x + 12} ${y - 23}
           H ${x + 34}
           C ${x + 62} ${y - 23}, ${x + 62} ${y + 23}, ${x + 34} ${y + 23}
           H ${x + 12} Z`,

    OR: `M ${x + 10} ${y - 23}
         Q ${x + 36} ${y - 23} ${x + 68} ${y}
         Q ${x + 36} ${y + 23} ${x + 10} ${y + 23}
         Q ${x + 28} ${y} ${x + 10} ${y - 23} Z`,

    NOR: `M ${x + 10} ${y - 23}
          Q ${x + 36} ${y - 23} ${x + 62} ${y}
          Q ${x + 36} ${y + 23} ${x + 10} ${y + 23}
          Q ${x + 28} ${y} ${x + 10} ${y - 23} Z`,

    XOR: `M ${x + 4} ${y - 23}
          Q ${x + 25} ${y} ${x + 4} ${y + 23}
          M ${x + 13} ${y - 23}
          Q ${x + 39} ${y - 23} ${x + 68} ${y}
          Q ${x + 39} ${y + 23} ${x + 13} ${y + 23}
          Q ${x + 32} ${y} ${x + 13} ${y - 23}`,

    XNOR: `M ${x + 4} ${y - 23}
           Q ${x + 25} ${y} ${x + 4} ${y + 23}
           M ${x + 13} ${y - 23}
           Q ${x + 39} ${y - 23} ${x + 62} ${y}
           Q ${x + 39} ${y + 23} ${x + 13} ${y + 23}
           Q ${x + 32} ${y} ${x + 13} ${y - 23}`,

    NOT: `M ${x + 12} ${y - 22}
          L ${x + 57} ${y}
          L ${x + 12} ${y + 22} Z`,

    MUX: `M ${x + 12} ${y - 25}
          L ${x + 65} ${y - 17}
          L ${x + 65} ${y + 17}
          L ${x + 12} ${y + 25} Z`,

    ADD: `M ${x + 12} ${y - 22}
          H ${x + 68}
          V ${y + 22}
          H ${x + 12} Z`,

    BUF: `M ${x + 12} ${y - 22}
          L ${x + 57} ${y}
          L ${x + 12} ${y + 22} Z`
  };

  return paths[type] || paths.AND;
}

function gateOutputX(node) {
  return node.x + 88;
}

function gateInputY(node, index) {
  const count = node.inputs.length;

  if (count === 1) {
    return node.y;
  }

  if (count === 2) {
    return node.y + (index === 0 ? -12 : 12);
  }

  if (count === 3) {
    return node.y + (index - 1) * 15;
  }

  return node.y + (index - (count - 1) / 2) * 13;
}

function nodeOutput(node) {
  if (node.kind === 'gate') {
    return gateOutputX(node);
  }

  if (node.kind === 'input') {
    return node.x + 94;
  }

  if (node.kind === 'constant') {
    return node.x + 54;
  }

  return node.x + 90;
}

function nodeOutputY(node) {
  return node.y;
}

function drawWire(svg, source, destinationX, destinationY, active, className = '') {
  const startX = nodeOutput(source);
  const startY = nodeOutputY(source);

  const middleX = startX + Math.max(
    18,
    (destinationX - startX) * 0.5
  );

  const path = createSvg('path', {
    d: `M ${startX} ${startY} H ${middleX} V ${destinationY} H ${destinationX}`,
    class: `wire ${active ? 'active' : ''} ${className}`
  });

  svg.appendChild(path);

  svg.appendChild(createSvg('circle', {
    cx: startX,
    cy: startY,
    r: 2.6,
    class: 'signal-dot'
  }));
}

function drawInputNode(svg, node, values) {
  const value = Number(values[node.name] || 0);

  const group = createSvg('g', {
    class: 'signal-node input-node',
    'data-signal': node.name
  });

  group.appendChild(createSvg('rect', {
    x: node.x,
    y: node.y - 16,
    width: 94,
    height: 32,
    rx: 7,
    class: 'port-node'
  }));

  svgText(
    group,
    node.name,
    node.x + 10,
    node.y + 4,
    'pin-label'
  );

  svgText(
    group,
    String(value),
    node.x + 82,
    node.y + 4,
    'gate-label'
  );

  svg.appendChild(group);
}

function drawConstantNode(svg, node) {
  const group = createSvg('g', {
    class: 'signal-node constant-node'
  });

  group.appendChild(createSvg('rect', {
    x: node.x,
    y: node.y - 13,
    width: 54,
    height: 26,
    rx: 6,
    class: 'constant-shape'
  }));

  svgText(
    group,
    String(node.value),
    node.x + 27,
    node.y + 4,
    'gate-label',
    'middle'
  );

  svg.appendChild(group);
}

function drawUnknownNode(svg, node) {
  const group = createSvg('g', {
    class: 'signal-node unknown-node'
  });

  group.appendChild(createSvg('rect', {
    x: node.x,
    y: node.y - 15,
    width: 90,
    height: 30,
    rx: 6,
    class: 'unknown-shape'
  }));

  svgText(
    group,
    node.name,
    node.x + 8,
    node.y + 4,
    'pin-label'
  );

  svg.appendChild(group);
}

function drawGateNode(svg, node, values) {
  const group = createSvg('g', {
    class: 'gate-node',
    tabindex: 0,
    role: 'button'
  });

  const type = node.gateType;
  const x = node.x;
  const y = node.y;

  group.appendChild(createSvg('path', {
    d: gateGeometry(type, x, y),
    class: 'gate-shape'
  }));

  const bubbleTypes = ['NAND', 'NOR', 'XNOR', 'NOT'];

  if (bubbleTypes.includes(type)) {
    group.appendChild(createSvg('circle', {
      cx: type === 'NOT' ? x + 62 : x + 73,
      cy: y,
      r: 4.5,
      class: 'gate-bubble'
    }));
  }

  const labelX = type === 'XOR' || type === 'XNOR'
    ? x + 43
    : x + 42;

  svgText(
    group,
    type,
    labelX,
    y + 4,
    'gate-label',
    'middle'
  );

  if (node.target) {
    svgText(
      group,
      node.target,
      x + 42,
      y + 43,
      'pin-label',
      'middle'
    );
  }

  group.addEventListener('click', () => {
    document.querySelectorAll('.gate-node').forEach(el => {
      el.classList.remove('selected');
    });

    group.classList.add('selected');

    log(
      `${type} gate${node.target ? ` driving ${node.target}` : ''} selected.`,
      'success'
    );
  });

  group.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      group.click();
    }
  });

  svg.appendChild(group);
}

function drawOutputNode(svg, node, values) {
  const value = Number(values[node.name] || 0);

  const group = createSvg('g', {
    class: 'signal-node output-signal'
  });

  group.appendChild(createSvg('rect', {
    x: node.x,
    y: node.y - 16,
    width: 100,
    height: 32,
    rx: 7,
    class: 'output-node'
  }));

  svgText(
    group,
    node.name,
    node.x + 9,
    node.y + 4,
    'pin-label'
  );

  svgText(
    group,
    String(value),
    node.x + 87,
    node.y + 4,
    'gate-label'
  );

  svg.appendChild(group);
}

function renderCircuit(model) {
  const host = $('visualizer');

  if (!host) return;

  host.replaceChildren();

  const graph = buildCircuitGraph(model);
  const values = calculate(model);

  const svg = createSvg('svg', {
    class: 'circuit-svg',
    width: graph.width,
    height: graph.height,
    viewBox: `0 0 ${graph.width} ${graph.height}`,
    role: 'img',
    'aria-label': 'Generated logic circuit'
  });

  const regularNodes = graph.nodes.filter(node =>
    ['input', 'constant', 'unknown', 'gate'].includes(node.kind)
  );

  regularNodes.forEach(node => {
    if (node.kind !== 'gate') return;

    node.inputs.forEach((source, index) => {
      const active = referenceValue(source, values) === 1;

      drawWire(
        svg,
        source,
        node.x + 8,
        gateInputY(node, index),
        active
      );
    });
  });

  graph.outputs.forEach(output => {
    if (!output.source) return;

    const active = Number(values[output.name] || 0) === 1;

    drawWire(
      svg,
      output.source,
      output.x,
      output.y,
      active
    );
  });

  regularNodes.forEach(node => {
    if (node.kind === 'input') {
      drawInputNode(svg, node, values);
    }

    if (node.kind === 'constant') {
      drawConstantNode(svg, node);
    }

    if (node.kind === 'unknown') {
      drawUnknownNode(svg, node);
    }

    if (node.kind === 'gate') {
      drawGateNode(svg, node, values);
    }
  });

  graph.outputs.forEach(output => {
    drawOutputNode(svg, output, values);
  });

  if (!regularNodes.some(node => node.kind === 'gate')) {
    svgText(
      svg,
      'Direct signal connection · no logic gate required',
      graph.width / 2,
      graph.height - 20,
      'canvas-hint',
      'middle'
    );
  }

  host.appendChild(svg);

  host.style.width = `${graph.width}px`;
  host.style.height = `${graph.height}px`;
  host.style.transform = `scale(${state.zoom})`;

  const gateCount = regularNodes.filter(
    node => node.kind === 'gate'
  ).length;

  $('canvasSummary').textContent =
    `${model.inputs.length} inputs · ${gateCount} gates · ${model.outputs.length} outputs`;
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

    toggle.className = `toggle ${state.values[port.name] ? 'on' : ''}`;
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

  state.model.outputs.forEach(port => {
    const element = $(`out-${port.name}`);

    if (element) {
      element.textContent = values[port.name] ?? 0;
      element.classList.toggle('low', !values[port.name]);
    }
  });

  state.model.inputs.forEach(port => {
    const row = [...$('inputControls').children].find(
      item => item.querySelector('.signal-name')?.textContent === port.name
    );

    if (!row) return;

    row.querySelector('.bit-value').textContent =
      state.values[port.name];

    const toggle = row.querySelector('.toggle');

    toggle.classList.toggle(
      'on',
      Boolean(state.values[port.name])
    );

    toggle.setAttribute(
      'aria-pressed',
      String(Boolean(state.values[port.name]))
    );
  });

  renderCircuit(state.model);
}

function selectModule(name) {
  const module = state.modules.find(
    item => item.name === name
  );

  if (!module) return;

  state.active = name;
  state.model = buildModel(module);

  $('moduleSelect').value = name;

  state.model.inputs.forEach(port => {
    if (!(port.name in state.values)) {
      state.values[port.name] = 0;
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

  parsed.forEach(module => {
    const option = document.createElement('option');

    option.value = module.name;
    option.textContent = module.name;

    select.appendChild(option);
  });

  if (!parsed.length) {
    $('visualizer').innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">!</div>
        <strong>No module found</strong>
        <span>Check module declarations and endmodule keywords.</span>
      </div>`;

    $('inputControls').innerHTML =
      '<div class="muted-empty">No inputs available.</div>';

    $('outputValues').innerHTML =
      '<div class="muted-empty">No outputs available.</div>';

    $('canvasSummary').textContent = 'No design parsed';
    $('selectedModule').textContent = 'No module selected';

    log(
      'No modules detected. Expected module ... endmodule.',
      'error'
    );

    return;
  }

  const preferred = parsed.some(
    module => module.name === state.active
  )
    ? state.active
    : parsed[0].name;

  log(
    `Parsed ${parsed.length} module${parsed.length === 1 ? '' : 's'} successfully.`,
    'success'
  );

  selectModule(preferred);

  log('Combinational simulation ready. Toggle inputs to evaluate outputs.');

  const unsupported =
    /\balways\b|\bposedge\b|\bnegedge\b|\bcase\b|\bfunction\b/.test(
      cleanCode(source)
    );

  if (unsupported) {
    log(
      'Procedural or sequential constructs were detected. This preview currently supports continuous assignments and common gate primitives.',
      'error'
    );
  }
}

function setFileName(name) {
  state.file = name;
  $('fileName').textContent = name;
}

function syncEditor() {
  const count = editor.value.split('\n').length;

  $('lineNumbers').textContent = Array.from(
    { length: count },
    (_, index) => index + 1
  ).join('\n');

  $('lineNumbers').scrollTop = editor.scrollTop;

  const before = editor.value
    .slice(0, editor.selectionStart)
    .split('\n');

  $('cursorInfo').textContent =
    `Ln ${before.length}, Col ${before[before.length - 1].length + 1}`;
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

$('openBtn').addEventListener('click', () => {
  $('fileInput').click();
});

$('fileInput').addEventListener('change', event => {
  openFile(event.target.files[0]);
  event.target.value = '';
});

$('sampleBtn').addEventListener('click', event => {
  event.stopPropagation();

  const oldMenu = document.querySelector('.example-menu');

  if (oldMenu) {
    oldMenu.remove();
    return;
  }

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

  $('sampleBtn').appendChild(menu);

  setTimeout(() => {
    document.addEventListener('click', function closeMenu(clickEvent) {
      if (!menu.contains(clickEvent.target)) {
        menu.remove();
        document.removeEventListener('click', closeMenu);
      }
    });
  }, 0);
});

$('runBtn').addEventListener('click', runDesign);

$('newBtn').addEventListener('click', () => {
  editor.value = '';

  setFileName('untitled.v');

  state.values = {};
  state.modules = [];
  state.active = '';
  state.model = null;
  state.zoom = 1;

  syncEditor();

  $('visualizer').style.transform = 'scale(1)';

  $('visualizer').innerHTML = `
    <div class="empty-state">
      <div class="empty-icon">⌁</div>
      <strong>Start with a blank design</strong>
      <span>Write a module, then run the design.</span>
    </div>`;

  $('moduleSelect').innerHTML =
    '<option value="">No module</option>';

  $('selectedModule').textContent = 'No module selected';

  $('inputControls').innerHTML =
    '<div class="muted-empty">Input switches appear here.</div>';

  $('outputValues').innerHTML =
    '<div class="muted-empty">Calculated outputs appear here.</div>';

  $('inputCount').textContent = '0';
  $('outputCount').textContent = '0';

  $('canvasSummary').textContent = 'Waiting for a design';
  $('diagramStatus').textContent = 'Ready';

  log('Created a new file.');
});

$('saveBtn').addEventListener('click', () => {
  const blob = new Blob([editor.value], {
    type: 'text/plain'
  });

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');

  link.href = url;

  link.download = /\.(v|sv)$/i.test(state.file)
    ? state.file
    : 'design.v';

  link.click();

  URL.revokeObjectURL(url);

  log(`Exported ${link.download}.`, 'success');
});

$('clearConsoleBtn').addEventListener('click', () => {
  $('console').replaceChildren();
  log('Terminal cleared.');
});

$('moduleSelect').addEventListener('change', event => {
  selectModule(event.target.value);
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

editor.addEventListener('keydown', event => {
  if (event.key === 'Tab') {
    event.preventDefault();

    editor.setRangeText(
      '  ',
      editor.selectionStart,
      editor.selectionEnd,
      'end'
    );

    syncEditor();
  }

  if (
    (event.ctrlKey || event.metaKey) &&
    event.key === 'Enter'
  ) {
    event.preventDefault();
    runDesign();
  }
});

function applyZoom() {
  $('visualizer').style.transform =
    `scale(${state.zoom})`;
}

$('zoomIn').addEventListener('click', () => {
  state.zoom = Math.min(1.6, state.zoom + 0.1);
  applyZoom();
});

$('zoomOut').addEventListener('click', () => {
  state.zoom = Math.max(0.45, state.zoom - 0.1);
  applyZoom();
});

$('fitBtn').addEventListener('click', () => {
  const wrap = $('canvasWrap');
  const svg = $('visualizer').querySelector('svg');

  if (!svg) {
    state.zoom = 1;
    applyZoom();

    wrap.scrollTo({
      left: 0,
      top: 0,
      behavior: 'smooth'
    });

    return;
  }

  const availableWidth = Math.max(
    200,
    wrap.clientWidth - 35
  );

  const availableHeight = Math.max(
    180,
    wrap.clientHeight - 35
  );

  const width =
    Number(svg.getAttribute('width')) || svg.clientWidth;

  const height =
    Number(svg.getAttribute('height')) || svg.clientHeight;

  state.zoom = Math.min(
    1,
    availableWidth / width,
    availableHeight / height
  );

  state.zoom = Math.max(0.35, state.zoom);

  applyZoom();

  wrap.scrollTo({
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
  'VeriViz ready. Supported preview: continuous assignments and common gate primitives.',
  'success'
);
