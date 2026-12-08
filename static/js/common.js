/* =====================================================================
   TOKLAK CBT: shared JavaScript (loaded on every page after icons.js)
   Everything is attached to one global object called OA, for example
   OA.db.get("results"), OA.icon("Crown", 18), OA.gradeSession(session).
   ===================================================================== */
(function () {
  "use strict";
  const OA = (window.OA = {});
  OA.cfg = window.OA_CONFIG || {};          // price, limits... injected by templates/base.html
  OA.JAMB = "#059669";
  OA.WAEC = "#2563EB";
  OA.NECO = "#EA580C";
  /** The three exam bodies: "utme" (JAMB), "waec" and "neco". */
  OA.examColor = (type) => (type === "utme" ? OA.JAMB : type === "neco" ? OA.NECO : OA.WAEC);
  OA.examName = (type) => (type === "utme" ? "JAMB UTME" : type === "neco" ? "NECO" : "WAEC");

  /* ------------------------------ small helpers ------------------------------ */
  OA.esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  OA.$ = (sel, root) => (root || document).querySelector(sel);
  OA.$$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  OA.el = (html) => { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; };
  // Event delegation: OA.on(container, "click", "[data-id]", (event, matchedElement) => { ... })
  OA.on = (root, type, selector, fn) => root.addEventListener(type, (e) => {
    const t = e.target.closest(selector);
    if (t && root.contains(t)) fn(e, t);
  });

  /** Inline SVG icon: OA.icon("Crown", 18, "extra-class") */
  OA.icon = (name, size = 18, cls = "") =>
    `<svg class="icon ${cls}" xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${(window.OA_ICONS || {})[name] || ""}</svg>`;

  /** Moon/sun button. Clicking it is handled for every [data-theme-toggle] button on the page. */
  OA.themeButton = () =>
    `<button type="button" class="btn btn-ghost btn-icon theme-btn" data-theme-toggle aria-label="Switch light/dark mode"><span class="moon">${OA.icon("Moon")}</span><span class="sun">${OA.icon("Sun")}</span></button>`;

  /* ------------------------------ number formatting ------------------------------ */
  OA.fmt = (n) => (Math.abs(n) >= 100 ? Math.round(n) : Math.round(n * 10) / 10).toLocaleString("en-NG");
  OA.naira = (n) => "₦" + Math.round(n).toLocaleString("en-NG");
  OA.nairaK = (kobo) => OA.naira(kobo / 100);
  OA.usd = (n) => "$" + (Math.round(n * 100) / 100).toLocaleString("en-US");
  OA.mb = (bytes) => (bytes / 1e6 >= 1000 ? (bytes / 1e9).toFixed(2) + " GB" : (bytes / 1e6).toFixed(1) + " MB");
  OA.formatTime = (sec) => {
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    const p = (n) => String(n).padStart(2, "0");
    return h > 0 ? `${h}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
  };

  /* ------------------------------ talking to the server ------------------------------ */
  /** OA.api("/api/me") or OA.api("/api/x", {method:"POST", body:{...}}) -> { ok, status, data } (never throws on HTTP errors) */
  OA.api = async (url, opts = {}) => {
    const init = { method: opts.method || "GET", cache: "no-store", headers: {} };
    if (opts.body !== undefined) { init.method = opts.method || "POST"; init.headers["Content-Type"] = "application/json"; init.body = JSON.stringify(opts.body); }
    const r = await fetch(url, init);
    const data = await r.json().catch(() => ({}));
    return { ok: r.ok, status: r.status, data };
  };

  /* ------------------------------ offline storage (IndexedDB) ------------------------------ */
  // A tiny key-value store. Falls back to localStorage if IndexedDB is blocked.
  const DB_NAME = "aloc-cbt", STORE = "kv";
  function openDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function run(mode, fn) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => { db.close(); resolve(req.result); };
      tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
    });
  }
  OA.db = {
    async get(key) {
      try { return await run("readonly", (s) => s.get(key)); }
      catch { try { const v = localStorage.getItem("cbt:" + key); return v ? JSON.parse(v) : undefined; } catch { return undefined; } }
    },
    async set(key, value) {
      try { await run("readwrite", (s) => s.put(value, key)); }
      catch { try { localStorage.setItem("cbt:" + key, JSON.stringify(value)); } catch { /* storage full or blocked */ } }
    },
    async del(key) {
      try { await run("readwrite", (s) => s.delete(key)); } catch { /* ignore */ }
      try { localStorage.removeItem("cbt:" + key); } catch { /* ignore */ }
    },
  };

  /* ------------------------------ who is signed in ------------------------------ */
  // Local data belongs to one student. If a different student signs in on the same device
  // (cyber cafe, shared phone), wipe the previous student's local history first.
  OA.bindOwner = async (id) => {
    const owner = await OA.db.get("owner");
    if (owner && owner !== id) await Promise.all([OA.db.del("results"), OA.db.del("session"), OA.db.del("me"), OA.db.del("license")]);
    if (owner !== id) await OA.db.set("owner", id);
  };

  /* ------------------------------ device id + offline licence ------------------------------ */
  // Every device gets a random id the first time the app opens. The server stamps it into the licence,
  // so a licence copied to a different phone does not work there.
  OA.deviceId = async () => {
    let id = null;
    try { id = localStorage.getItem("oa_device"); } catch { /* blocked */ }
    if (!id) id = await OA.db.get("deviceId");
    if (!id) id = OA.newId();
    try { localStorage.setItem("oa_device", id); } catch { /* blocked */ }
    await OA.db.set("deviceId", id);
    return id;
  };

  function b64urlToBytes(text) {
    let s = text.replace(/-/g, "+").replace(/_/g, "/");
    while (s.length % 4) s += "=";
    const bin = atob(s), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  /**
   * Checks a licence on this device WITHOUT the internet: the signature must be valid (made by our server),
   * and the licence must belong to this student and this device. Returns true or false.
   */
  OA.verifyLicense = async (token, userId) => {
    try {
      const [body, signature] = String(token).split(".");
      const payload = JSON.parse(new TextDecoder().decode(b64urlToBytes(body)));
      if (payload.act !== true || payload.uid !== userId || payload.did !== (await OA.deviceId())) return false;
      if (!(window.crypto && crypto.subtle)) return true;       // very old browser: cannot check the signature, accept the licence
      const jwk = OA.cfg.licenseKey || (await OA.db.get("licenseKey"));
      const key = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
      return await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, b64urlToBytes(signature), new TextEncoder().encode(body));
    } catch { return false; }
  };

  /** Save a licence the server just gave us (after paying or using a key). */
  OA.saveLicense = async (token) => { if (token) await OA.db.set("license", token); };

  /**
   * Current student + activation state.
   * Online: asks the server (and stores the signed licence it sends back).
   * Offline: no network needed. The saved licence is checked right here on the device, so an activated
   * student stays activated forever.
   */
  OA.loadMe = async () => {
    try {
      const r = await fetch("/api/me", { cache: "no-store", headers: { "X-Device-Id": await OA.deviceId() } });
      if (r.status === 401) { await Promise.all([OA.db.del("me"), OA.db.del("license")]); return null; }
      if (!r.ok) throw new Error("me failed");
      const me = await r.json();
      await OA.bindOwner(me.id);
      if (OA.cfg.licenseKey) await OA.db.set("licenseKey", OA.cfg.licenseKey);
      if (me.isActivated && me.license) await OA.db.set("license", me.license);
      else if (!me.isActivated) await OA.db.del("license");
      delete me.license;
      await OA.db.set("me", me);
      return me;
    } catch {
      const me = await OA.db.get("me");
      if (!me) return null;
      const token = await OA.db.get("license");
      me.isActivated = !!token && (await OA.verifyLicense(token, me.id));
      me.offline = true;
      return me;
    }
  };

  /** Pushes results finished offline to the server once the network is back. */
  OA.syncPending = async () => {
    if (!navigator.onLine) return;
    if (!(await OA.loadMe())) return;           // not signed in (or a different student: local data was reset)
    const all = await OA.db.get("results");
    const pending = (all || []).filter((r) => !r.synced);
    if (!all || !pending.length) return;
    try {
      const name = OA.getName();
      const body = pending.map(({ id, mode, examType, finishedAt, durationUsed, subjects, total, max, percent, topics }) => ({ id, mode, examType, finishedAt, durationUsed, subjects, total, max, percent, topics, displayName: name }));
      const res = await OA.api("/api/results", { body });
      if (!res.ok) return;
      const ids = new Set(pending.map((p) => p.id));
      const latest = (await OA.db.get("results")) || all;
      await OA.db.set("results", latest.map((r) => (ids.has(r.id) ? { ...r, synced: true } : r)));
      window.dispatchEvent(new Event("oa-synced"));      // lets the results page change "will sync" to "Synced"
    } catch { /* retry on next reconnect */ }
  };

  /** Sign out. Keeps unsynced results on the device; otherwise cleans up (shared devices). */
  OA.logout = async () => {
    await OA.syncPending();
    const left = ((await OA.db.get("results")) || []).some((r) => !r.synced);
    if (!left) await Promise.all([OA.db.del("results"), OA.db.del("session"), OA.db.del("me"), OA.db.del("owner"), OA.db.del("license")]);
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    window.location.href = "/login";
  };

  /** OA.onOnline(fn): fn(true|false) now and whenever the connection changes. */
  OA.onOnline = (fn) => {
    fn(navigator.onLine);
    window.addEventListener("online", () => fn(true));
    window.addEventListener("offline", () => fn(false));
  };

  /* ------------------------------ exam data and grading ------------------------------ */
  // The subject list, topic names and topic word-patterns come from the server (static/js/syllabus.js, built from services/syllabus.py).
  // The lists below are only a fallback for the rare case that file did not load.
  const CAT = window.OA_CATALOG && window.OA_CATALOG.subjects ? window.OA_CATALOG : null;
  OA.SUBJECTS = CAT ? CAT.subjects.map((s) => ({ slug: s.slug, label: s.label })) : [
    { slug: "english", label: "Use of English" },
    { slug: "mathematics", label: "Mathematics" },
    { slug: "physics", label: "Physics" },
    { slug: "chemistry", label: "Chemistry" },
    { slug: "biology", label: "Biology" },
    { slug: "economics", label: "Economics" },
    { slug: "government", label: "Government" },
    { slug: "literature", label: "Literature in English" },
  ];
  OA.subjectLabel = (s) => (OA.SUBJECTS.find((x) => x.slug === s) || {}).label || s;
  OA.YEARS = Array.from({ length: 2025 - 1988 + 1 }, (_, i) => 2025 - i);
  OA.NECO_YEARS = Array.from({ length: 2025 - 2000 + 1 }, (_, i) => 2025 - i);      // NECO's SSCE started in 2000
  OA.LETTERS = ["A", "B", "C", "D"];
  OA.TOPICS = CAT ? Object.fromEntries(CAT.subjects.map((s) => [s.slug, s.topics])) : {
    english: ["Comprehension", "Lexis and Structure", "Oral English", "Grammar: Concord", "Summary"],
    mathematics: ["Algebra", "Logarithms", "Coordinate Geometry", "Trigonometry", "Statistics", "Mensuration"],
    physics: ["Mechanics", "Kinematics", "Waves and Optics", "Electricity", "Heat"],
    chemistry: ["Atomic Structure", "Acids, Bases and Salts", "Reactions of Metals", "Organic Chemistry"],
    biology: ["Cell Biology", "Human Physiology", "Nutrition in Plants", "Genetics", "Ecology"],
    economics: ["Basic Concepts", "Demand and Supply", "Money and Banking", "Public Finance"],
    government: ["Basic Concepts", "Nigerian Constitutional Development", "Organs of Government"],
    literature: ["Poetry", "Drama", "Prose", "Literary Devices"],
  };
  /* ------------------------------ topic tags ------------------------------ */
  // Questions from ALOC usually have a topic. When one does not, we guess the syllabus topic from its words,
  // so the Smart Weakness Drill still has something to count.
  const TOPIC_RULES = {
    english: [["Oral English", /\b(rhymes?|stress(ed)?|vowel|consonant|pronunciation|phonetic|sounds? (the )?same|emphasi[sz]ed)\b/i],
      ["Comprehension", /\b(passage|according to the (writer|author)|the writer|the author)\b/i],
      ["Grammar: Concord", /\b(neither|either|each of|every|one of|agree|concord)\b|___/i],
      ["Lexis and Structure", /\b(opposite|nearest in meaning|synonym|antonym|meaning|word|phrase|idiom|choose the)\b/i]],
    mathematics: [["Logarithms", /\b(log|logarithm|antilog)\b|\\log/i],
      ["Trigonometry", /\b(sin|cos|tan|bearing|elevation|depression)\b|\\sin|\\cos|\\tan/i],
      ["Coordinate Geometry", /\b(gradient|slope|midpoint|coordinates?|straight line|y\s*=)\b|y\s*=/i],
      ["Statistics", /\b(mean|median|mode|frequency|histogram|probability|standard deviation|range|data)\b/i],
      ["Mensuration", /\b(area|perimeter|volume|circumference|radius|surface|cylinder|cone|sphere)\b/i],
      ["Algebra", /\b(solve|simplify|expand|factori[sz]e|equation|inequalit|quadratic|polynomial|roots?|variation|expression)\b/i]],
    physics: [["Kinematics", /\b(velocity|acceleration|speed|displacement|uniform|projectile|distance-time)\b/i],
      ["Waves and Optics", /\b(wave|wavelength|frequency|lens|mirror|refraction|reflection|light|sound|optic)\b/i],
      ["Electricity", /\b(current|voltage|resistor|resistance|circuit|ohm|charge|capacitor|electric|magnet|ammeter)\b/i],
      ["Heat", /\b(heat|temperature|thermal|specific heat|latent|expansion|thermometer)\b/i],
      ["Mechanics", /\b(force|newton|momentum|friction|work|energy|power|pressure|density|moment|lever)\b/i]],
    chemistry: [["Atomic Structure", /\b(electron|proton|neutron|atomic|isotope|shell|valence|nucleus)\b/i],
      ["Acids, Bases and Salts", /\b(acid|base|ph|salt|alkali|neutrali[sz]ation|indicator|titration)\b/i],
      ["Organic Chemistry", /\b(alkane|alkene|alkyne|alkanol|ethanol|organic|hydrocarbon|polymer|benzene|methane|ester)\b/i],
      ["Reactions of Metals", /\b(metal|zinc|magnesium|iron|copper|sodium|corrosion|oxidation|reactivity|rust|reacts?)\b/i]],
    biology: [["Nutrition in Plants", /\b(photosynthesis|chlorophyll|chloroplast|transpiration|stomata|mineral salts)\b/i],
      ["Genetics", /\b(gene|allele|chromosome|dna|heredity|mendel|dominant|recessive|genotype|phenotype)\b/i],
      ["Ecology", /\b(ecosystem|habitat|food chain|food web|population|predator|environment|biome|pollution|community)\b/i],
      ["Cell Biology", /\b(cell|nucleus|mitochondri|ribosome|membrane|osmosis|diffusion|organelle)\b/i],
      ["Human Physiology", /\b(blood|heart|kidney|digest|respirat|hormone|enzyme|lungs?|brain|nervous|circulat)\b/i]],
    economics: [["Demand and Supply", /\b(demand|supply|equilibrium|elasticity|elastic|price mechanism)\b/i],
      ["Money and Banking", /\b(money|bank|inflation|interest rate|central bank|credit|currency)\b/i],
      ["Public Finance", /\b(tax|budget|revenue|government spending|public debt|expenditure|deficit)\b/i],
      ["Basic Concepts", /\b(opportunity cost|scarcity|choice|wants|economic system|production possibility)\b/i]],
    government: [["Nigerian Constitutional Development", /\b(constitution|independence|colonial|lugard|richards|macpherson|clifford|amalgamation|republic|1960|1963)\b/i],
      ["Organs of Government", /\b(legislature|executive|judiciary|parliament|president|court|senate|cabinet)\b/i],
      ["Basic Concepts", /\b(democracy|sovereignty|state|power|authority|legitimacy|ideology|separation of powers|citizenship)\b/i]],
    literature: [["Literary Devices", /\b(alliteration|assonance|metaphor|simile|irony|personification|hyperbole|imagery|symbolism|onomatopoeia)\b/i],
      ["Poetry", /\b(poem|poet|stanza|sonnet|ode|elegy|ballad|verse|rhyme)\b/i],
      ["Drama", /\b(play|drama|protagonist|act|scene|tragedy|comedy|playwright|dialogue)\b/i],
      ["Prose", /\b(novel|prose|narrator|chapter|short story|character|plot|setting)\b/i]],
  };
  /** The syllabus topic of a question: its own topic (any old spelling is turned into the syllabus name), or our best guess from its words, or "General". */
  const normName = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter(Boolean).join(" ");
  const compiled = {};
  OA.inferTopic = (q) => {
    const subject = q && q.subject;
    if (q && q.topic) return (CAT && CAT.aliases[subject] && CAT.aliases[subject][normName(q.topic)]) || String(q.topic);
    if (CAT && q && q.passage && CAT.passage[subject]) return CAT.passage[subject];       // a question about a reading passage
    const text = String((q && q.question) || "");
    if (CAT && CAT.rules[subject]) {
      const rules = compiled[subject] || (compiled[subject] = CAT.rules[subject].map(([topic, source]) => [topic, new RegExp(source, "i")]));
      for (const [topic, pattern] of rules) if (pattern.test(text)) return topic;
      return "General";
    }
    for (const [topic, pattern] of TOPIC_RULES[subject] || []) if (pattern.test(text)) return topic;
    return "General";
  };

  /* ------------------------------ the name students want to show on battles and the leaderboard ------------------------------ */
  OA.getName = () => { try { return (localStorage.getItem("oa_name") || "").slice(0, 20); } catch { return ""; } };
  OA.setName = (name) => {
    const clean = String(name || "").replace(/[^A-Za-z0-9 ._'-]/g, "").replace(/\s+/g, " ").trim().slice(0, 20);
    try { localStorage.setItem("oa_name", clean); } catch { /* blocked */ }
    return clean;
  };

  OA.newId = () => (window.crypto && crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

  OA.waecGrade = (pct) => {
    const g = [[75, "A1"], [70, "B2"], [65, "B3"], [60, "C4"], [55, "C5"], [50, "C6"], [45, "D7"], [40, "E8"]];
    const hit = g.find(([min]) => pct >= min);
    return hit ? hit[1] : "F9";
  };

  /** Marks a finished session on the device (no network needed). Returns the result object stored in "results". */
  OA.gradeSession = (s) => {
    const subjects = s.subjects.map((subject) => {
      const qs = s.questions.filter((q) => q.subject === subject);
      const correct = qs.filter((q) => s.answers[q.id] === q.answer).length;
      return { subject, correct, total: qs.length, score: qs.length ? (correct / qs.length) * 100 : 0 };
    });
    const topics = {};
    for (const q of s.questions) {
      const guess = OA.inferTopic(q);                       // always use the syllabus name, even for questions saved by an older version
      if (guess !== "General") q.topic = guess;
      const key = `${OA.subjectLabel(q.subject)}::${q.topic || "General"}`;
      const t = (topics[key] = topics[key] || { correct: 0, total: 0 });
      t.total++;
      if (s.answers[q.id] === q.answer) t.correct++;
    }
    const jamb = s.mode === "jamb" || s.mode === "national";      // both are scored out of 400 like the real UTME
    const correct = subjects.reduce((a, x) => a + x.correct, 0);
    const total = subjects.reduce((a, x) => a + x.total, 0);
    const score = jamb ? Math.round(subjects.reduce((a, x) => a + x.score, 0)) : Math.round(total ? (correct / total) * 100 : 0);
    const max = jamb ? subjects.length * 100 : 100;
    return {
      id: s.id, mode: s.mode, examType: s.examType, finishedAt: Date.now(),
      durationUsed: Math.max(0, s.durationSec - s.remaining),
      subjects, total: score, max, percent: max ? (score / max) * 100 : 0, topics,
      questions: s.questions, answers: s.answers, flagged: s.flagged, synced: false,
    };
  };

  /** Number of days in a row (up to today) with at least one finished test. */
  OA.streakOf = (results) => {
    const dayKey = (t) => new Date(t).toLocaleDateString("en-CA");
    const days = new Set(results.map((r) => dayKey(r.finishedAt)));
    const d = new Date();
    if (!days.has(dayKey(d.getTime()))) d.setDate(d.getDate() - 1);
    let n = 0;
    while (days.has(dayKey(d.getTime()))) { n++; d.setDate(d.getDate() - 1); }
    return n;
  };

  /* ------------------------------ question text (maths + x^2 / H_2) ------------------------------ */
  function tex(src) {
    try { return window.katex ? window.katex.renderToString(src, { throwOnError: false }) : OA.esc(src); } catch { return OA.esc(src); }
  }
  function plain(t) {
    const parts = t.replace(/<br\s*\/?>/gi, "\n").split(/(\^\{[^}]+\}|\^-?\w+|_\{[^}]+\}|_\d+)/g);
    return parts.map((p) => {
      if (p.startsWith("^")) return `<sup>${OA.esc(p.slice(1).replace(/[{}]/g, ""))}</sup>`;
      if (p.startsWith("_") && p.length > 1) return `<sub>${OA.esc(p.slice(1).replace(/[{}]/g, ""))}</sub>`;
      return OA.esc(p);
    }).join("");
  }
  /** Returns safe HTML. $latex$ is drawn by KaTeX; x^2 and H_2 become superscript/subscript. Raw HTML from questions is never injected. */
  OA.rich = (text) => {
    const parts = String(text ?? "").split(/(\$[^$]+\$)/g);
    const html = parts.map((p) => (p.length > 2 && p.startsWith("$") && p.endsWith("$") ? tex(p.slice(1, -1)) : plain(p))).join("");
    return `<span class="pre-line">${html}</span>`;
  };

  /* ------------------------------ charts (return HTML strings; CSS animates them) ------------------------------ */
  /** Circular score ring. inner = HTML shown in the middle. */
  OA.ring = ({ value, size = 120, stroke = 10, color = OA.JAMB, inner = "" }) => {
    const r = (size - stroke) / 2, c = 2 * Math.PI * r;
    const v = Math.max(0, Math.min(100, value));
    return `<div class="ring" style="width:${size}px;height:${size}px">
      <svg width="${size}" height="${size}" aria-hidden="true">
        <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="${stroke}" class="ring-track"/>
        <circle class="ring-bar" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="${stroke}" stroke="${color}" stroke-linecap="round"
          stroke-dasharray="${c}" style="--c:${c};--to:${c * (1 - v / 100)}"/>
      </svg><div class="ring-inner">${inner}</div></div>`;
  };

  /** Little line chart. data = array of numbers. */
  OA.sparkline = ({ data, color = OA.JAMB, w = 160, h = 48, max = 100, empty = "Take 2 tests to see a trend" }) => {
    if (data.length < 2) return `<div class="spark-empty xs faint">${OA.esc(empty)}</div>`;
    const pts = data.map((d, i) => [(i / (data.length - 1)) * (w - 8) + 4, h - 6 - (Math.max(0, Math.min(max, d)) / max) * (h - 12)]);
    const path = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
    const last = pts[pts.length - 1];
    return `<svg width="${w}" height="${h}" role="img" aria-label="Recent test scores"><path class="spark-line" d="${path}" pathLength="1" fill="none" stroke="${color}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="${last[0]}" cy="${last[1]}" r="4" fill="${color}"/></svg>`;
  };

  OA.GAUGE_COLOR = { ok: "#059669", watch: "#F59E0B", upgrade: "#DC2626" };
  const gpt = (r, p) => { const a = Math.PI * (1 + p / 100); return [100 + r * Math.cos(a), 100 + r * Math.sin(a)]; };
  const garc = (r, from, to) => { const [x1, y1] = gpt(r, from), [x2, y2] = gpt(r, to); return `M${x1.toFixed(1)} ${y1.toFixed(1)} A${r} ${r} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`; };
  /** Meter with a green/amber/red arc and a needle. status = "ok" | "watch" | "upgrade". */
  OA.gauge = ({ pct, status, title, value, sub }) => {
    const C = OA.GAUGE_COLOR, deg = -90 + Math.max(0, Math.min(100, pct)) * 1.8;
    return `<div class="glass gauge" role="img" aria-label="${OA.esc(`${title}: ${value}, ${Math.round(pct)}% of limit, status ${status}`)}">
      <p class="display bold small">${OA.esc(title)}</p>
      <svg viewBox="0 0 200 118" class="gauge-svg">
        <path d="${garc(80, 0, 100)}" class="gauge-track" stroke-width="16" fill="none" stroke-linecap="round"/>
        <path d="${garc(80, 0, 70)}" stroke="${C.ok}" stroke-width="16" fill="none" stroke-linecap="round" opacity=".9"/>
        <path d="${garc(80, 71, 90)}" stroke="${C.watch}" stroke-width="16" fill="none" opacity=".9"/>
        <path d="${garc(80, 91, 100)}" stroke="${C.upgrade}" stroke-width="16" fill="none" stroke-linecap="round" opacity=".9"/>
        <g class="gauge-needle" style="--deg:${deg}deg"><line x1="100" y1="100" x2="100" y2="34" stroke="${C[status]}" stroke-width="4" stroke-linecap="round"/></g>
        <circle cx="100" cy="100" r="8" fill="${C[status]}"/>
      </svg>
      <p class="display extrabold gauge-value" style="color:${C[status]}">${OA.esc(value)}</p>
      <p class="xs muted">${OA.esc(sub)}</p></div>`;
  };

  /* ------------------------------ confirm dialog ------------------------------ */
  /** const yes = await OA.confirmModal({ title, html, confirmLabel, cancelLabel, accent }) */
  OA.confirmModal = ({ title, html, confirmLabel, cancelLabel = "Keep working", accent = OA.JAMB }) => new Promise((resolve) => {
    const root = OA.el(`<div class="modal-backdrop">
      <div class="glass solid modal" role="dialog" aria-modal="true" aria-label="${OA.esc(title)}">
        <h2 class="h3" style="font-size:1.25rem">${OA.esc(title)}</h2>
        <div class="modal-body">${html}</div>
        <div class="modal-actions"><button type="button" class="btn btn-ghost" data-no>${OA.esc(cancelLabel)}</button>
        <button type="button" class="btn btn-accent" data-yes style="background:${accent}">${OA.esc(confirmLabel)}</button></div>
      </div></div>`);
    const done = (v) => { document.removeEventListener("keydown", onKey, true); root.remove(); resolve(v); };
    const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); done(false); } };
    document.addEventListener("keydown", onKey, true);
    root.addEventListener("click", (e) => { if (e.target === root) done(false); });
    OA.$("[data-no]", root).addEventListener("click", () => done(false));
    OA.$("[data-yes]", root).addEventListener("click", () => done(true));
    document.body.appendChild(root);
    OA.$("[data-yes]", root).focus();
  });

  /* ------------------------------ things every page does ------------------------------ */
  // 1. Light/dark button (any element with data-theme-toggle)
  document.addEventListener("click", (e) => {
    if (!e.target.closest("[data-theme-toggle]")) return;
    const next = !document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", next);
    try { localStorage.setItem("theme", next ? "dark" : "light"); } catch { /* ignore */ }
  });

  // 2. Heartbeat: tells the server "this student is here" every 45 s while the tab is visible (feeds the owner's live counter).
  function startHeartbeat(state) {
    let stopped = false;
    const beat = async (start = false) => {
      if (stopped || document.visibilityState !== "visible" || !navigator.onLine) return;
      try {
        const r = await fetch("/api/presence", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ state, start }) });
        if (r.status === 401) stopped = true;
      } catch { /* offline: try again next tick */ }
    };
    let first = false;
    try { first = !sessionStorage.getItem("oa_open"); sessionStorage.setItem("oa_open", "1"); } catch { /* private mode */ }
    beat(first);
    setInterval(() => beat(), 45000);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") beat(); });
  }

  // 3. Offline support: sync finished results, and register the service worker (/sw.js).
  function startOffline() {
    OA.syncPending();
    window.addEventListener("online", OA.syncPending);
    if (OA.cfg.sw && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js")
        .then(() => navigator.serviceWorker.ready)
        .then((reg) => reg.active && reg.active.postMessage("precache"))   // signed-in pages only get cached once we're signed in
        .catch(() => { /* unsupported or blocked: the app still works online */ });
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    const state = document.body.dataset.presence;          // "browsing" | "exam" | "admin" | "none" (set in each template)
    if (state && state !== "none") { startHeartbeat(state); startOffline(); }
    else if (state === "none") { if (OA.cfg.sw && "serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {}); }
  });
})();
