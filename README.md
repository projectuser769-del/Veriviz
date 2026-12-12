
# VeriViz Studio

An interactive Verilog HDL workspace for exploring digital logic circuits, visualizing gate structures, and experimenting with combinational logic.

## Features

- Verilog source editor
- Open and export `.v` and `.sv` files
- Module and port detection
- Digital logic gate visualization
- Interactive binary input switches
- Combinational output evaluation
- Module selection
- Simulation console and diagnostics
- Built-in example circuits
- Circuit zoom controls
- Responsive dark interface

## Supported Preview

The current lightweight engine supports a limited subset of Verilog:

- Continuous `assign` statements
- Single-bit inputs and outputs
- Bitwise AND, OR and XOR
- Logical AND and OR
- Bitwise NOT
- Conditional expressions
- Common gate primitives

## Limitations

VeriViz Studio is an educational prototype, not a complete IEEE Verilog simulator.

The current parser does not support the full Verilog or SystemVerilog language. Sequential logic, clocked processes, full vector arithmetic, timing delays and complete HDL semantics are not implemented.

The circuit canvas currently provides a simplified gate visualization rather than a fully connected, synthesized netlist.

## Getting Started

1. Clone this repository.
2. Open `index.html` in a modern browser.
3. Load an example or write your own Verilog.
4. Select **Run design**.
5. Select a module.
6. Toggle input signals and observe the calculated outputs.

No backend or installation is required.

## Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| Ctrl + Enter | Run design |
| Tab | Insert indentation |

## Project Structure

```text
veriviz/
├── index.html
├── styles.css
├── app.js
├── README.md
└── .gitignore
```

## Technology Stack

- HTML5
- CSS3
- Vanilla JavaScript
- SVG

## License

MIT License
