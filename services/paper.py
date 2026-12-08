"""
Builds a practice paper that follows the real exam instead of whatever the question bank happens to send.

The problem this fixes: asking ALOC for "40 English questions" can return mostly reading-passage questions,
so a student never sees an antonym, an idiom, a vowel-sound or a concord question. A real JAMB English paper has all of them.

How a full paper is built (build() below):
  1. syllabus.blueprint() says how many questions each syllabus topic gets (from the weights in services/syllabus.py).
  2. The real questions from ALOC are sorted into those topics (aloc topic name first, then the words in the question).
  3. For each topic we keep up to its share of real questions. Reading passages stay together with their questions.
  4. A topic that is short is filled by aibank.py (saved bank first, then new questions written and double-checked by the AI).
  5. If it is still short (AI off, daily limit reached, or a topic that must stay real), spare real questions fill the gap,
     so the student always gets a full paper.
  6. English is laid out in exam order (passage, vocabulary, grammar, oral). Other subjects are shuffled.

A past paper (the student chose a year) is never changed: it is exactly what ALOC has for that year.
Without an ALOC key (local preview) the built-in sample questions are used, as before.
"""
import random
import time

from . import aibank, aloc, mock_data, syllabus


def _tag(slug, questions):
    """Give every question its syllabus topic name. A topic we cannot place is dropped (the exam screen then shows no topic)."""
    if not syllabus.get(slug):
        return list(questions)
    tagged = []
    for q in questions:
        q = dict(q)
        label = syllabus.classify(slug, q)
        if label:
            q["topic"] = label
        else:
            q.pop("topic", None)
        tagged.append(q)
    return tagged


def _unique(questions):
    seen, out = set(), []
    for q in questions:
        key = (q.get("passage", "")[:60] + "|" + q["question"]).lower()
        if q["id"] not in seen and key not in seen:
            seen.add(q["id"])
            seen.add(key)
            out.append(q)
    return out


def _assemble(slug, plan, real, exam_type, seconds=40, calls_per_topic=2, allow_ai=True):
    """
    plan = {topic label: how many}. real = tagged real questions. Returns (questions, how_many_were_missing).
    Questions come back grouped by topic, in syllabus order; the caller decides the final layout.
    """
    deadline = time.time() + seconds                             # the whole paper must be ready in time (Render stops a request at 60 s)
    chosen, need = {}, {}
    for label, want in plan.items():
        if want <= 0:
            continue
        chosen[label] = aibank.take_blocks([q for q in real if q.get("topic") == label], want)
        if len(chosen[label]) < want:
            need[label] = want - len(chosen[label])

    def used():
        return {q["id"] for qs in chosen.values() for q in qs}

    def ask(needs):
        left = deadline - time.time()
        if allow_ai and needs and left > 6:
            for label, extra in aibank.supply_many(slug, needs, exam_type, left, calls_per_topic, exclude=used()).items():
                chosen[label] = chosen.get(label, []) + extra

    def shortfall():
        return {label: want - len(chosen.get(label, [])) for label, want in plan.items() if want - len(chosen.get(label, [])) > 0}

    ask(need)
    spare = [q for q in real if q["id"] not in used()]
    if not spare:
        ask({label: gap for label, gap in shortfall().items() if (syllabus.topic_spec(slug, label) or {}).get("ai")})   # the AI check can reject a few: one more try
    missing = sum(plan.values()) - sum(len(qs) for qs in chosen.values())
    if missing > 0 and spare:                                    # last resort: real questions from any topic, so the paper is full
        for q in aibank.take_blocks(spare, missing):
            chosen.setdefault(q.get("topic") or "", []).append(q)
        missing = sum(plan.values()) - sum(len(qs) for qs in chosen.values())
    if missing > 0:                                              # still short (no real questions): top up from the biggest AI topic
        biggest = max((t for t in syllabus.get(slug)["topics"] if t["ai"] and not t["passage"]), key=lambda t: t["weight"], default=None)
        if biggest:
            before = len(chosen.get(biggest["label"], []))
            ask({biggest["label"]: missing})
            missing -= len(chosen.get(biggest["label"], [])) - before
    order = [t["label"] for t in syllabus.get(slug)["topics"]] + [""]
    flat = []
    for label in order + [k for k in chosen if k not in order]:
        flat.extend(chosen.get(label, []))
    return _unique(flat), max(0, missing)                        # (a last safety net: the same question never appears twice in a paper)


def _layout(slug, questions):
    """English follows the exam order. Everything else is shuffled. A passage and its questions always stay together."""
    spec = syllabus.get(slug)
    blocks = aibank.blocks_of(questions)
    if spec and spec["ordered"]:
        rank = {t["label"]: i for i, t in enumerate(spec["topics"])}
        random.shuffle(blocks)
        blocks.sort(key=lambda block: rank.get(block[0].get("topic"), 99))   # stable: topic order, random inside a topic
    else:
        random.shuffle(blocks)
    return [q for block in blocks for q in block]


def _source(questions):
    ai_count = sum(1 for q in questions if q.get("source") == "ai")
    if not ai_count:
        return "aloc"
    return "ai" if ai_count == len(questions) else "mixed"


def build(exam_type, subject, year, topic, limit):
    """
    The questions for one subject. Returns (questions, source) where source is "aloc", "mixed", "ai" or "mock".
    Raises aloc.AlocError when the real questions cannot be fetched and the AI cannot cover the paper alone.
    """
    spec = syllabus.get(subject)
    label = syllabus.canonical_topic(subject, topic) if (spec and topic) else None

    if not aloc.has_key():                                       # local preview: the built-in samples
        found = _tag(subject, mock_data.mock_questions(subject, None, year, 100))
        if label:
            found = [q for q in found if q.get("topic") == label] or found
        random.shuffle(found)
        return found[:limit], "mock"

    real_bank = bool(spec and spec["aloc"]) and aloc.has_subject(subject)
    neco = exam_type == "neco"                                   # NECO is REAL past questions only: no AI practice questions, ever
    if spec and not real_bank and (neco or year or (topic and not label)):
        return [], ("aloc" if neco else "ai")                     # no real past papers for this subject
    if year or not spec or (topic and not label):                # a real past paper, an unknown subject or a topic we do not know by name
        return _tag(subject, aloc.fetch_questions(exam_type, subject, year, topic, limit)), "aloc"

    plan = {label: limit} if label else syllabus.blueprint(subject, limit)
    real, failure = [], None
    if real_bank:
        try:
            pool = 40 if label else max(limit, 10)                # a topic drill needs a bigger pool: only some of it will match
            if neco:
                pool = min(60, max(limit + 10, 40))               # no AI to fill gaps, so ask for more real questions to balance topics
            real = _unique(_tag(subject, aloc.fetch_questions(exam_type, subject, None, None, pool)))
        except aloc.AlocError as error:
            failure = error
    questions, missing = _assemble(subject, plan, real, exam_type, allow_ai=not neco)
    if failure and (neco or len(questions) < max(1, int(limit * 0.8))):
        raise failure                                             # ALOC is down and the AI could not cover the paper: say so honestly
    if not questions:
        return [], "aloc"
    return _layout(subject, questions)[:limit], _source(questions)


def pack(subject, target):
    """
    The questions for an offline pack, shaped like the exam: real questions in the blueprint proportions, gaps filled by the
    AI bank. Falls back to plain real questions for a subject that is not in the registry.
    """
    spec = syllabus.get(subject)
    if spec and not (spec["aloc"] and aloc.has_subject(subject)):
        real = []                                                 # an AI-practice-only subject: the whole pack comes from the AI bank
    else:
        real = aloc.fetch_pack(subject, target)
    if not spec:
        return real
    real = _unique(_tag(subject, real))
    questions, _ = _assemble(subject, syllabus.blueprint(subject, target), real, "utme", seconds=30, calls_per_topic=4)
    return questions
