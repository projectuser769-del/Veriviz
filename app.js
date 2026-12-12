
const $ = (id) => document.getElementById(id);

const editor = $("editor");
const fileInput = $("fileInput");

let currentFile = "untitled.v";
let modules = [];
let selectedModule = null;

const sample = `module top_module(
    input wire a,
    input wire b,
    output wire y
);
    and u1(y, a, b);
endmodule

module xor_example(
    input wire a,
    input wire b,
    output wire y
);
    assign y = a ^ b;
endmodule`;


// ==========================================
// CONSOLE
// ==========================================

function log(message, type = "normal") {
    const line = document.createElement("div");

    line.textContent =
        `[${new Date().toLocaleTimeString()}] ${message}`;

    if (type === "error") {
        line.className = "log-error";
    }

    if (type === "success") {
        line.className = "log-success";
    }

    $("console").appendChild(line);

    $("console").scrollTop =
        $("console").scrollHeight;
}


// ==========================================
// VERILOG MODULE PARSER
// ==========================================

function parseModules(code) {
    const found = [];

    const re =
        /\bmodule\s+(?:automatic\s+|static\s+)?([A-Za-z_$][\w$]*)\s*(?:#\s*\([\s\S]*?\)\s*)?\(([\s\S]*?)\)\s*;([\s\S]*?)\bendmodule\b/g;

    let match;

    while ((match = re.exec(code))) {
        const header = match[2];
        const body = match[3].trim();

        const ports = [];
        let direction = "";

        header.split(",").forEach(part => {
            const dir = part.match(/\b(input|output|inout)\b/);

            if (dir) {
                direction = dir[1];
            }

            const cleaned = part
                .replace(/\[[^\]]+\]/g, " ")
                .replace(
                    /\b(input|output|inout|wire|reg|logic|signed|unsigned|tri|integer)\b/g,
                    " "
                )
                .trim();

            const names = cleaned.match(/[A-Za-z_$][\w$]*\s*$/);

            if (names && direction) {
                ports.push({
                    name: names[0].trim(),
                    direction
                });
            }
        });

        found.push({
            name: match[1],
            ports,
            body
        });
    }

    return found;
}


// ==========================================
// FILE MANAGEMENT
// ==========================================

function updateFileName(name) {
    currentFile = name;
    $("fileName").textContent = name;
}

function openFile(file) {
    if (!file) return;

    if (!/\.(v|sv)$/i.test(file.name)) {
        log("Please choose a .v or .sv file.", "error");
        return;
    }

    const reader = new FileReader();

    reader.onload = () => {
        editor.value = String(reader.result);

        updateFileName(file.name);

        log(`Opened ${file.name}.`);

        runDesign();
    };

    reader.onerror = () => {
        log(`Could not read ${file.name}.`, "error");
    };

    reader.readAsText(file);
}


// ==========================================
// DESIGN EXECUTION / PARSING
// ==========================================

function runDesign() {
    const code = editor.value;

    modules = parseModules(code);
    selectedModule = null;

    $("editorStatus").textContent = "Updated";

    $("visualizer").replaceChildren();

    if (!modules.length) {
        $("visualizer").innerHTML =
            '<div class="empty">No module declaration found.<br>Check your module ... endmodule syntax.</div>';

        $("diagramStatus").textContent = "Parse failed";

        $("ioPanel").textContent =
            "No module I/O available.";

        log(
            "No Verilog modules detected. Check syntax and module declarations.",
            "error"
        );

        return;
    }

    const list = document.createElement("div");
    list.className = "module-list";

    modules.forEach(module => {
        const card = document.createElement("div");

        card.className = "module-card";
        card.dataset.module = module.name;

        const name = document.createElement("div");

        name.className = "module-name";
        name.textContent = `▣ ${module.name}`;

        const ports = document.createElement("div");

        ports.className = "module-ports";

        const inputs = module.ports.filter(
            p => p.direction !== "output"
        );

        const outputs = module.ports.filter(
            p => p.direction !== "input"
        );

        const inCol = document.createElement("div");
        const outCol = document.createElement("div");

        inputs.forEach(p => {
            const el = document.createElement("span");

            el.className = "port";
            el.textContent = `→ ${p.name}`;

            inCol.appendChild(el);
        });

        outputs.forEach(p => {
            const el = document.createElement("span");

            el.className = "port output";
            el.textContent = `${p.name} →`;

            outCol.appendChild(el);
        });

        ports.append(inCol, outCol);

        card.append(name, ports);

        card.addEventListener("click", () => {
            selectModule(module.name);
        });

        list.appendChild(card);
    });

    $("visualizer").appendChild(list);

    $("diagramStatus").textContent =
        `${modules.length} module(s)`;

    log(
        `Parsed ${modules.length} module(s) and ${modules.reduce(
            (n, m) => n + m.ports.length,
            0
        )} port(s).`,
        "success"
    );

    log(
        "Current view shows module interfaces. Gate-level wiring and HDL simulation are not implemented yet."
    );

    selectModule(modules[0].name);
}


// ==========================================
// MODULE SELECTION
// ==========================================

function selectModule(name) {
    selectedModule = name;

    const module = modules.find(
        m => m.name === name
    );

    if (!module) return;

    $("selectedModule").textContent = name;

    document.querySelectorAll(".module-card").forEach(card => {
        card.classList.toggle(
            "selected",
            card.dataset.module === name
        );
    });

    const panel = $("ioPanel");

    panel.replaceChildren();

    const inputs = module.ports.filter(
        p => p.direction === "input" ||
             p.direction === "inout"
    );

    const outputs = module.ports.filter(
        p => p.direction === "output" ||
             p.direction === "inout"
    );

    if (!inputs.length && !outputs.length) {
        panel.textContent =
            "No ports detected in this module.";

        return;
    }

    const addGroup = (title, ports, isOutput) => {
        const group = document.createElement("div");

        group.className = "io-group";

        const heading = document.createElement("h3");

        heading.textContent = title;

        group.appendChild(heading);

        ports.forEach(port => {
            const row = document.createElement("div");

            row.className = "io-item";

            if (!isOutput) {
                const input = document.createElement("input");

                input.type = "checkbox";
                input.disabled = true;

                input.title =
                    "Interactive simulation will be added in a later step";

                row.appendChild(input);
            }

            const label = document.createElement("label");

            label.textContent = port.name;

            row.appendChild(label);

            group.appendChild(row);
        });

        panel.appendChild(group);
    };

    addGroup("INPUT PORTS", inputs, false);

    addGroup("OUTPUT PORTS", outputs, true);
}


// ==========================================
// BUTTON EVENTS
// ==========================================

$("openBtn").addEventListener("click", () => {
    fileInput.click();
});

fileInput.addEventListener("change", event => {
    openFile(event.target.files[0]);

    fileInput.value = "";
});


$("sampleBtn").addEventListener("click", () => {
    editor.value = sample;

    updateFileName("sample_design.v");

    log("Loaded sample design.");

    runDesign();
});


$("runBtn").addEventListener("click", runDesign);


$("newBtn").addEventListener("click", () => {
    editor.value = "";

    updateFileName("untitled.v");

    modules = [];
    selectedModule = null;

    $("visualizer").innerHTML =
        '<div class="empty">Write Verilog code, then select <b>Run / Update</b>.</div>';

    $("diagramStatus").textContent =
        "No design loaded";

    $("selectedModule").textContent =
        "No module selected";

    $("ioPanel").textContent =
        "Module inputs and outputs will appear here.";

    log("New file.");
});


$("saveBtn").addEventListener("click", () => {
    const blob = new Blob(
        [editor.value],
        { type: "text/plain" }
    );

    const url = URL.createObjectURL(blob);

    const a = document.createElement("a");

    a.href = url;

    a.download = /\.(v|sv)$/i.test(currentFile)
        ? currentFile
        : "design.v";

    a.click();

    URL.revokeObjectURL(url);

    log(`Downloaded ${a.download}.`, "success");
});


$("clearConsoleBtn").addEventListener("click", () => {
    $("console").textContent = "Console cleared.";
});


// ==========================================
// KEYBOARD SHORTCUTS
// ==========================================

editor.addEventListener("keydown", event => {

    // Tab indentation
    if (event.key === "Tab") {
        event.preventDefault();

        const start = editor.selectionStart;
        const end = editor.selectionEnd;

        editor.setRangeText(
            "  ",
            start,
            end,
            "end"
        );
    }

    // Ctrl + Enter = Run
    if (
        (event.ctrlKey || event.metaKey) &&
        event.key === "Enter"
    ) {
        event.preventDefault();

        runDesign();
    }
});


// ==========================================
// INITIALIZATION
// ==========================================

editor.value = sample;

updateFileName("sample_design.v");

runDesign();

log("VeriViz initialized.", "success");
