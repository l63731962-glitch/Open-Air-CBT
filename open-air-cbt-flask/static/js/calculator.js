/* =====================================================================
   OPEN AIR CBT: on-screen scientific calculator (used on the exam page)

   OA.openCalculator({ accent, onChange })   show the calculator
   OA.closeCalculator()                       hide it
   OA.toggleCalculator({ accent, onChange })  open or close; returns true when it is now open
   OA.calcEvaluate("sin(30)+2^3", true)       the maths on its own: returns a number or throws

   It never uses eval() or new Function(): the maths is done by a small
   "expression reader" (a recursive-descent parser) written below.
   ===================================================================== */
(function () {
  "use strict";

  /* ---------- Part 1: the maths ---------- */
  const CONSTANTS = { pi: Math.PI, e: Math.E };
  const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

  // Turns the text "2+sin(30)" into a list of small pieces (numbers, names, symbols).
  function tokenize(src) {
    const tokens = [];
    let i = 0;
    while (i < src.length) {
      const ch = src[i];
      if (/\s/.test(ch)) { i++; continue; }
      const rest = src.slice(i);
      let m;
      if ((m = /^(\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/.exec(rest))) { tokens.push({ type: "num", value: parseFloat(m[0]) }); i += m[0].length; }
      else if ((m = /^[a-z]+/.exec(rest))) { tokens.push({ type: "name", value: m[0] }); i += m[0].length; }
      else if ("+-*/^()".indexOf(ch) !== -1) { tokens.push({ type: "op", value: ch }); i++; }
      else throw new Error("bad character");
    }
    return tokens;
  }

  // Reads the pieces in the right order (brackets, then ^, then * /, then + -) and works out the answer.
  function evaluate(source, degrees) {
    const src = String(source).toLowerCase().replace(/×/g, "*").replace(/÷/g, "/").replace(/−/g, "-");
    if (!src.trim() || src.length > 300) throw new Error("empty or too long");
    const tokens = tokenize(src);
    const k = degrees ? Math.PI / 180 : 1;   // degrees to radians (1 when the calculator is in RAD mode)
    const FUNCTIONS = {
      sin: (x) => Math.sin(x * k), cos: (x) => Math.cos(x * k), tan: (x) => Math.tan(x * k),
      asin: (x) => Math.asin(x) / k, acos: (x) => Math.acos(x) / k, atan: (x) => Math.atan(x) / k,
      log: Math.log10, ln: Math.log, sqrt: Math.sqrt, exp: Math.exp, abs: Math.abs,
    };
    let pos = 0;
    const peek = () => tokens[pos];
    const next = () => tokens[pos++];
    const isOp = (v) => !!peek() && peek().type === "op" && peek().value === v;

    function parseExpression() {            // a + b - c
      let value = parseTerm();
      while (isOp("+") || isOp("-")) { const op = next().value; const right = parseTerm(); value = op === "+" ? value + right : value - right; }
      return value;
    }
    function parseTerm() {                  // a * b / c
      let value = parseUnary();
      while (isOp("*") || isOp("/")) { const op = next().value; const right = parseUnary(); value = op === "*" ? value * right : value / right; }
      return value;
    }
    function parseUnary() {                 // -a   +a
      if (isOp("-")) { next(); return -parseUnary(); }
      if (isOp("+")) { next(); return parseUnary(); }
      return parsePower();
    }
    function parsePower() {                 // a ^ b   (2^3^2 means 2^(3^2))
      const base = parseAtom();
      if (isOp("^")) { next(); return Math.pow(base, parseUnary()); }
      return base;
    }
    function parseAtom() {                  // number, pi, e, sin(...), (...)
      const t = next();
      if (!t) throw new Error("unexpected end");
      if (t.type === "num") return t.value;
      if (t.type === "name") {
        if (has(CONSTANTS, t.value)) return CONSTANTS[t.value];
        if (has(FUNCTIONS, t.value)) {
          if (!isOp("(")) throw new Error("function needs brackets");
          next();
          const arg = parseExpression();
          if (!isOp(")")) throw new Error("missing )");
          next();
          return FUNCTIONS[t.value](arg);
        }
        throw new Error("unknown name");
      }
      if (t.value === "(") {
        const inner = parseExpression();
        if (!isOp(")")) throw new Error("missing )");
        next();
        return inner;
      }
      throw new Error("unexpected " + t.value);
    }

    const result = parseExpression();
    if (pos !== tokens.length) throw new Error("extra input");
    if (typeof result !== "number" || !isFinite(result)) throw new Error("not a number");
    return Number(result.toPrecision(12));  // 0.1+0.2 shows as 0.3
  }
  OA.calcEvaluate = evaluate;

  /* ---------- Part 2: the floating panel ---------- */
  // [label shown on the key, text it types]. Same layout as the original calculator.
  const KEYS = [
    ["sin", "sin("], ["cos", "cos("], ["tan", "tan("], ["(", "("], [")", ")"],
    ["log", "log("], ["ln", "ln("], ["√", "sqrt("], ["^", "^"], ["π", "pi"],
    ["7"], ["8"], ["9"], ["÷", "/"], ["C"],
    ["4"], ["5"], ["6"], ["×", "*"], ["⌫"],
    ["1"], ["2"], ["3"], ["−", "-"], ["eˣ", "exp("],
    ["0"], ["."], ["Ans"], ["+"], ["="],
  ];

  let panel = null;          // the calculator element (null while closed)
  let savedPos = null;       // where the student dragged it, kept while the exam page is open
  const calc = { expr: "", res: "", deg: true, ans: 0, accent: OA.JAMB, onChange: null };

  function openCalculator(opts) {
    if (panel) return;
    calc.accent = (opts && opts.accent) || OA.JAMB;
    calc.onChange = (opts && opts.onChange) || null;

    panel = OA.el(`
      <div class="calc glass solid" role="dialog" aria-label="Scientific calculator" style="--accent:${calc.accent}">
        <div class="calc-head">
          <span class="small semibold">Calculator <span class="faint" style="font-weight:400">(drag to move)</span></span>
          <div class="row gap-1">
            <button type="button" class="calc-mode" data-mode style="background:${calc.accent}22;color:${calc.accent}"></button>
            <button type="button" class="calc-close" data-close aria-label="Close calculator">${OA.icon("X", 16)}</button>
          </div>
        </div>
        <input class="calc-input" type="text" inputmode="decimal" aria-label="Expression" placeholder="0" autocomplete="off" spellcheck="false">
        <div class="calc-result" aria-live="polite"></div>
        <div class="calc-keys">
          ${KEYS.map((k, i) => `<button type="button" class="calc-key${k[0] === "=" ? " is-equals" : ""}" data-key="${i}">${OA.esc(k[0])}</button>`).join("")}
        </div>
      </div>`);
    document.body.appendChild(panel);

    const input = OA.$(".calc-input", panel);
    const result = OA.$(".calc-result", panel);
    const mode = OA.$("[data-mode]", panel);
    const paint = () => { input.value = calc.expr; result.textContent = calc.res; mode.textContent = calc.deg ? "DEG" : "RAD"; };

    function doEquals() {
      try { const v = evaluate(calc.expr, calc.deg); calc.res = String(v); calc.ans = v; }
      catch (e) { calc.res = "Error"; }
      paint();
    }
    function press(i) {
      const label = KEYS[i][0], insert = KEYS[i][1];
      if (label === "C") { calc.expr = ""; calc.res = ""; }
      else if (label === "⌫") calc.expr = calc.expr.slice(0, -1);
      else if (label === "=") { doEquals(); return; }
      else if (label === "Ans") calc.expr += String(calc.ans);
      else calc.expr += insert === undefined ? label : insert;
      paint();
    }

    OA.on(panel, "click", "[data-key]", (e, btn) => press(Number(btn.dataset.key)));
    OA.on(panel, "click", "[data-mode]", () => { calc.deg = !calc.deg; paint(); });
    OA.on(panel, "click", "[data-close]", () => closeCalculator());
    input.addEventListener("input", () => { calc.expr = input.value; });
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); doEquals(); } });

    // Dragging: press on the panel (not on a key or the text box) and move.
    panel.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button, input")) return;
      const box = panel.getBoundingClientRect();
      const dx = e.clientX - box.left, dy = e.clientY - box.top;
      panel.style.right = "auto"; panel.style.bottom = "auto";
      panel.classList.add("is-dragging");
      panel.setPointerCapture(e.pointerId);
      const move = (ev) => {
        const x = Math.min(Math.max(0, ev.clientX - dx), window.innerWidth - panel.offsetWidth);
        const y = Math.min(Math.max(0, ev.clientY - dy), window.innerHeight - panel.offsetHeight);
        panel.style.left = x + "px"; panel.style.top = y + "px";
        savedPos = { x, y };
      };
      const stop = () => { panel.classList.remove("is-dragging"); panel.removeEventListener("pointermove", move); panel.removeEventListener("pointerup", stop); panel.removeEventListener("pointercancel", stop); };
      panel.addEventListener("pointermove", move);
      panel.addEventListener("pointerup", stop);
      panel.addEventListener("pointercancel", stop);
    });

    if (savedPos) { panel.style.right = "auto"; panel.style.bottom = "auto"; panel.style.left = savedPos.x + "px"; panel.style.top = savedPos.y + "px"; }
    paint();
    if (calc.onChange) calc.onChange(true);
  }

  function closeCalculator() {
    if (!panel) return;
    panel.remove();
    panel = null;
    if (calc.onChange) calc.onChange(false);
  }

  OA.openCalculator = openCalculator;
  OA.closeCalculator = closeCalculator;
  OA.toggleCalculator = function (opts) {
    if (panel) { closeCalculator(); return false; }
    openCalculator(opts);
    return true;
  };
})();
