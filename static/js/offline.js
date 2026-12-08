/* =====================================================================
   TOKLAK CBT: offline subject packs
   A pack is 200+ questions for one subject, downloaded once and kept in the browser's IndexedDB
   (database "openAirOfflineDB"). With a pack on the device the student can build a randomised exam,
   take it and have it marked with no network at all (exam.js already marks on the device).

   OA.offline.list()                  -> [{ subject, count, source, builtAt, savedAt }]
   OA.offline.get(subject)            -> the whole pack, or null
   OA.offline.download(subject)       -> downloads from the server and saves it. Returns the saved summary.
   OA.offline.remove(subject)         -> deletes a pack
   OA.offline.buildQuestions(opts)    -> questions for a session, picked at random from the downloaded packs
   ===================================================================== */
(function () {
  "use strict";

  const DB_NAME = "openAirOfflineDB", STORE = "packs";

  function open() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) { reject(new Error("This browser cannot store offline packs.")); return; }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: "subject" }); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("Could not open the offline store."));
    });
  }

  async function run(mode, fn) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => { db.close(); resolve(req ? req.result : undefined); };
      tx.onerror = tx.onabort = () => { db.close(); reject(tx.error || new Error("Offline store error.")); };
    });
  }

  const summary = (p) => ({ subject: p.subject, count: p.count || (p.questions || []).length, source: p.source, version: p.version, builtAt: p.builtAt, savedAt: p.savedAt });
  const shuffle = (list) => {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  };

  const offline = {
    async list() {
      try {
        const all = await run("readonly", (s) => s.getAll());
        return (all || []).map(summary);
      } catch { return []; }
    },

    async get(subject) {
      try { return (await run("readonly", (s) => s.get(subject))) || null; } catch { return null; }
    },

    async remove(subject) {
      try { await run("readwrite", (s) => s.delete(subject)); } catch { /* nothing to delete */ }
    },

    /** Download a pack from the server (gzip is unpacked by the browser) and save it. Throws an Error with a readable message. */
    async download(subject) {
      if (!navigator.onLine) throw new Error("You're offline. Connect to the internet to download a pack.");
      let res;
      try { res = await fetch("/api/offline-pack/" + encodeURIComponent(subject), { cache: "no-store" }); }
      catch { throw new Error("The download failed. Check your connection and try again."); }
      if (res.status === 401) { window.location.href = "/login"; throw new Error("Please sign in again."); }
      if (res.status === 402) throw new Error("Offline packs come with activation.");
      if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(j.error || "Could not download this pack. Try again."); }
      const pack = await res.json().catch(() => null);
      if (!pack || !Array.isArray(pack.questions) || !pack.questions.length) throw new Error("The pack came back empty. Try again later.");
      pack.savedAt = Date.now();
      try { await run("readwrite", (s) => s.put(pack)); }
      catch { throw new Error("Your phone has no space to store this pack. Free some space and try again."); }
      return summary(pack);
    },

    /**
     * Picks questions at random from the downloaded packs.
     *   subjects: ["english", "physics"],  perSubject: (slug) => 40,  topic: "Algebra" (optional),  year: "2019" (optional)
     * Returns { questions, missing: [slugs that have no pack], short: [slugs with fewer questions than asked] }.
     * A topic or year filter is only used when it leaves at least a few questions, so the exam never ends up empty.
     */
    async buildQuestions({ subjects, perSubject, topic, year }) {
      const questions = [], missing = [], short = [];
      for (const slug of subjects) {
        const pack = await offline.get(slug);
        if (!pack) { missing.push(slug); continue; }
        let pool = pack.questions.filter((q) => q && q.question && q.options && q.answer);
        const want = perSubject(slug);
        if (topic) {
          const t = topic.toLowerCase();
          const byTopic = pool.filter((q) => String(OA.inferTopic(q)).toLowerCase().includes(t));   // inferTopic also turns old topic names into the syllabus names
          if (byTopic.length >= Math.min(5, want)) pool = byTopic;
        }
        if (year) {
          const byYear = pool.filter((q) => String(q.year || "") === String(year));
          if (byYear.length >= Math.min(5, want)) pool = byYear;
        }
        const picked = shuffle(pool).slice(0, want).map((q) => Object.assign({}, q, { subject: slug }));
        if (picked.length < want) short.push(slug);
        questions.push(...picked);
      }
      return { questions, missing, short };
    },
  };

  OA.offline = offline;
})();
