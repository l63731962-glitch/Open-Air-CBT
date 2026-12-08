"""
Practice questions written by the AI, used ONLY to fill gaps in the real question bank.

When the real questions (ALOC) do not cover a syllabus topic (for example, a full English paper needs Oral Forms and
Vocabulary questions but ALOC sent mostly comprehension), paper.py asks this module for the missing ones.

How it works:
  1. The saved bank comes first (table ai_questions). A question is only ever paid for once.
  2. If the bank has too few, the AI writes a new batch for that topic, a second AI call solves every question again
     WITHOUT being told the answer, and only the questions where both agree are kept (and saved to the bank).
  3. Every AI question carries source = "ai", and the exam screen labels it "AI practice question".
  4. AI_QUESTION_CALLS_PER_DAY (services/config.py) stops this from ever costing more than you allow.

These are practice questions made to match the syllabus. They are NOT official JAMB or WAEC questions, and the app says so.
If you ever spot a wrong one, delete its row in the Supabase table ai_questions.
"""
import hashlib
import json
import random
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor

from . import ai, supa, syllabus
from .config import AI_QUESTION_CALLS_PER_DAY, demo_mode, utcnow, WAT
from .usage import track

LETTERS = ("A", "B", "C", "D")
BATCH = 8                       # questions written per AI call (more per call = cheaper per question)
GEN_TIMEOUT = 28                # seconds; gunicorn allows 60 and the real-question fetch also takes time
CHECK_TIMEOUT = 20
BANK_READ = 150                 # most bank rows read for one topic

_demo_bank = {}                 # local preview only: id -> row
_lock = threading.Lock()
_spent = {"day": None, "n": 0}

BAD_OPTION = re.compile(r"\b(all|none|both|neither)\s+of\s+(the\s+)?(above|these|options)\b|\b[a-d]\s*(and|&)\s*[a-d]\b|\ball the above\b", re.I)


# ---------------------------------------------------------------------------
# The daily limit
# ---------------------------------------------------------------------------
def _today():
    return utcnow().astimezone(WAT).date().isoformat()


def calls_left():
    with _lock:
        if _spent["day"] != _today():
            _spent.update(day=_today(), n=0)
        return max(0, AI_QUESTION_CALLS_PER_DAY - _spent["n"])


def _spend():
    with _lock:
        if _spent["day"] != _today():
            _spent.update(day=_today(), n=0)
        _spent["n"] += 1
    track("ai_question_calls")


def available():
    """True when an AI key is set and today's limit is not used up."""
    return ai.configured() and calls_left() >= 2


# ---------------------------------------------------------------------------
# Reading and cleaning what the AI sends
# ---------------------------------------------------------------------------
def _text(value, size):
    return re.sub(r"\s+", " ", str(value or "")).replace("**", "").replace("`", "").strip()[:size]


def _json(raw):
    raw = re.sub(r"^```(?:json)?|```$", "", str(raw).strip(), flags=re.M).strip()
    try:
        data = json.loads(raw)
    except ValueError:
        match = re.search(r"\{.*\}", raw, flags=re.S)
        try:
            data = json.loads(match.group(0)) if match else None
        except ValueError:
            data = None
    return data if isinstance(data, dict) else None


def _clean(item):
    """One question from the AI -> {question, options, answer, explanation}, or None when it is not usable."""
    if not isinstance(item, dict):
        return None
    text = _text(item.get("question"), 700)
    raw = item.get("options")
    options = {}
    if isinstance(raw, dict):
        for letter in LETTERS:
            options[letter] = _text(raw.get(letter) or raw.get(letter.lower()), 300)
    elif isinstance(raw, list) and len(raw) >= 4:
        for letter, value in zip(LETTERS, raw[:4]):
            options[letter] = _text(value, 300)
    answer = str(item.get("answer") or "").strip().upper()[:1]
    if len(text) < 8 or len(options) != 4 or not all(options.values()) or answer not in LETTERS:
        return None
    if len({o.lower() for o in options.values()}) < 4:
        return None                                              # two options say the same thing
    if any(BAD_OPTION.search(o) for o in options.values()):
        return None                                              # "all of the above" and "A and B" break when options are shuffled
    return {"question": text, "options": options, "answer": answer, "explanation": _text(item.get("explanation"), 700)}


def _shuffle(question):
    """The AI likes B and C. Mixing the options evenly fixes that, and the right letter moves with its text."""
    right = question["options"][question["answer"]]
    texts = [question["options"][letter] for letter in LETTERS]
    random.shuffle(texts)
    question["options"] = dict(zip(LETTERS, texts))
    question["answer"] = LETTERS[texts.index(right)]


def _make_id(slug, text):
    return "ai-" + hashlib.sha256(f"{slug}|{ai.normalise(text)}".encode("utf-8")).hexdigest()[:16]


# ---------------------------------------------------------------------------
# Writing questions, then checking them
# ---------------------------------------------------------------------------
WRITER_SYSTEM = (
    "You write multiple-choice practice questions for Nigerian secondary-school students preparing for JAMB UTME and WAEC. "
    "Follow the Nigerian exam syllabus for the subject and topic you are given, in the style of past papers. "
    "Every question has exactly four options and exactly one correct option; make the wrong options plausible. "
    "Never use 'all of the above', 'none of the above' or options such as 'A and B'. "
    "Mix easy (30%), medium (50%) and hard (20%) questions, and never repeat a question. "
    "Use only facts you are certain are correct. If you are not sure of a fact, ask a different question. "
    "For calculations, work the answer out carefully so that the marked option is exactly right. "
    "Write plain text only: no markdown. Write maths with single dollar signs, for example $x^2 + 3x - 4 = 0$. "
    "Reply with ONE JSON object and nothing else."
)

CHECKER_SYSTEM = (
    "You are a careful examiner checking multiple-choice questions for mistakes. "
    "For each numbered question, work out the answer yourself using only the question and its four options. "
    "Do not assume any option is correct. If none of the options is correct, or two are correct, or the question is unclear, answer X. "
    'Reply with ONE JSON object and nothing else: {"answers": ["B", "X", ...]} with exactly one entry per question, in order.'
)

QUESTION_SHAPE = '{"question": string, "options": {"A": string, "B": string, "C": string, "D": string}, "answer": "A" or "B" or "C" or "D", "explanation": string (one or two sentences on why the answer is right)}'


def _writer_prompt(label, topic, count, exam_type, passage, lang=None):
    style = "JAMB UTME objective test" if exam_type == "utme" else "WAEC WASSCE objective test (Paper 1)"
    head = f"Subject: {label}\nSyllabus topic: {topic['label']}\nWhat to cover: {topic['hint']}\nExam style: {style}\n"
    if lang:                                                      # language subjects: everything in that language
        head += (f"Language: write the passage, every question, every option and the explanation in {lang}, "
                 "exactly as a Nigerian exam in this subject would. Use only words and forms you are sure are correct.\n")
    head += "\n"
    if passage:
        return (head + f"First write ONE original reading passage of 160 to 230 words on an everyday Nigerian or general-interest subject "
                f"(two or three short paragraphs). Then write {count} questions that can be answered from the passage alone: "
                "the main idea, a detail, an inference, the writer's attitude, and the meaning of a word or phrase as used in the passage. "
                'Reply as {"passage": string, "questions": [' + QUESTION_SHAPE + "]}.")
    return head + f"Write {count} different questions on this topic. " + 'Reply as {"questions": [' + QUESTION_SHAPE + "]}."


def _check(slug_label, topic_label, questions, passage):
    """The second AI call: solves each question without being told the answer. Returns the questions where it agrees."""
    lines = []
    for number, q in enumerate(questions, 1):
        lines.append(f"{number}. {q['question']}\n" + "\n".join(f"{letter}) {q['options'][letter]}" for letter in LETTERS))
    user = (f"Subject: {slug_label}\nTopic: {topic_label}\n"
            + (f"\nPassage:\n{passage}\n" if passage else "")
            + "\n" + "\n\n".join(lines))
    _spend()
    reply = _json(ai._complete(CHECKER_SYSTEM, user, want_json=True, max_tokens=500, timeout=CHECK_TIMEOUT))
    answers = reply.get("answers") if reply else None
    if not isinstance(answers, list) or len(answers) != len(questions):
        return []                                                # the check could not be read: trust nothing from this batch
    return [q for q, a in zip(questions, answers) if str(a).strip().upper()[:1] == q["answer"]]


def generate(slug, label, exam_type="utme"):
    """
    One AI call writes a batch (or one passage with its questions) for a topic; a second call checks it.
    The questions that pass are saved to the bank and returned. Returns [] when anything goes wrong (the caller copes).
    """
    spec = syllabus.get(slug)
    topic = syllabus.topic_spec(slug, label)
    if not spec or not topic or not topic["ai"] or not available():
        return []
    passage_mode = bool(topic["passage"])
    count = syllabus.PASSAGE_QUESTIONS if passage_mode else BATCH
    try:
        _spend()
        data = _json(ai._complete(WRITER_SYSTEM, _writer_prompt(spec["label"], topic, count, exam_type, passage_mode, spec.get("lang")),
                                  want_json=True, max_tokens=3200, timeout=GEN_TIMEOUT))
        if not data:
            return []
        passage = ai._clean_text(str(data.get("passage") or ""))[:2500] if passage_mode else ""
        if passage_mode and len(passage) < 200:
            return []                                            # no usable passage: a comprehension question without one is worthless
        items = [c for c in (_clean(x) for x in (data.get("questions") or [])[:count + 2]) if c]
        seen, unique = set(), []
        for q in items:
            key = ai.normalise(q["question"])
            if key not in seen:
                seen.add(key)
                unique.append(q)
        for q in unique:
            _shuffle(q)
        passed = _check(spec["label"], topic["label"], unique, passage) if unique else []
    except ai.AIError:
        return []
    group = hashlib.sha256(passage.encode("utf-8")).hexdigest()[:12] if passage else None
    rows = []
    for q in passed:
        rows.append({"id": _make_id(slug, (passage[:80] + " " if passage else "") + q["question"]), "subject": slug, "topic": topic["label"],
                     "question": q["question"], "options": q["options"], "answer": q["answer"],
                     "passage": passage or None, "passage_group": group, "explanation": q["explanation"] or None})
    if rows:
        _bank_put(rows)
    return [_to_question(r) for r in rows]


# ---------------------------------------------------------------------------
# The bank (Supabase table ai_questions)
# ---------------------------------------------------------------------------
def _to_question(row):
    q = {"id": row["id"], "subject": row["subject"], "topic": row["topic"], "question": row["question"],
         "options": row["options"], "answer": row["answer"], "source": "ai"}
    if row.get("passage"):
        q["passage"] = row["passage"]
        if row.get("passage_group"):
            q["passageGroup"] = row["passage_group"]
    return q


def _bank_put(rows):
    if demo_mode():
        for row in rows:
            _demo_bank.setdefault(row["id"], row)
        return
    try:
        supa.upsert("ai_questions", rows, "id", ignore_duplicates=True)
    except supa.SupabaseError as error:                          # the table may not exist yet: the paper still works without the bank
        print(f"[ai bank] could not save: {error}", flush=True)


def bank_questions(slug, label):
    if demo_mode():
        return [_to_question(r) for r in _demo_bank.values() if r["subject"] == slug and r["topic"] == label]
    try:
        rows = supa.select("ai_questions", "id,subject,topic,question,options,answer,passage,passage_group",
                           [("subject", "eq." + slug), ("topic", "eq." + label)], limit=BANK_READ)
    except supa.SupabaseError:
        return []
    return [_to_question(r) for r in rows]


def explanation(question_id):
    """The short explanation the AI wrote with the question (used by 'Explain answer' for AI practice questions)."""
    if demo_mode():
        row = _demo_bank.get(question_id)
    else:
        try:
            row = supa.select_one("ai_questions", "explanation,topic", [("id", "eq." + question_id)])
        except supa.SupabaseError:
            row = None
    if not row or not row.get("explanation"):
        return None
    return {"explanation": row["explanation"], "relatedTopics": [row["topic"]]}


# ---------------------------------------------------------------------------
# Picking questions without splitting a passage from its questions
# ---------------------------------------------------------------------------
def block_key(question):
    """Questions about the same passage share a key; every other question is its own block."""
    if question.get("passageGroup"):
        return "g:" + str(question["passageGroup"])
    if question.get("passage"):
        return "p:" + question["passage"][:120]
    return "q:" + str(question.get("id"))


def blocks_of(questions):
    """The questions grouped into blocks (a passage with its questions, or a single question), in first-seen order."""
    blocks = {}
    for q in questions:
        blocks.setdefault(block_key(q), []).append(q)
    return list(blocks.values())


def take_blocks(questions, count):
    """
    `count` questions at random. Questions about the same passage travel together, so a student never gets a
    comprehension question whose siblings are missing unless the very last passage has to be trimmed to fit.
    """
    order = blocks_of(questions)
    random.shuffle(order)
    picked, skipped = [], []
    for block in order:
        room = count - len(picked)
        if room <= 0:
            break
        if len(block) <= room:
            picked.extend(block)
        else:
            skipped.append(block)
    room = count - len(picked)
    if room > 0 and skipped:
        smallest = min(skipped, key=len)
        picked.extend(smallest[:room])
    return picked[:count]


def supply_many(slug, needs, exam_type="utme", seconds=40, calls_per_topic=2, exclude=()):
    """
    AI-written questions for several topics at once. needs = {topic label: how many}.
    Returns {topic label: [questions]}; a topic can come back with fewer than asked (the caller fills the rest).
    The saved bank is used first. Whatever is still missing is written now, all topics at the same time,
    and anything not finished in `seconds` is left to finish in the background (it still lands in the bank for next time).
    """
    out, short = {}, {}
    skip = set(exclude)                                          # questions already in the paper
    for label, need in needs.items():
        topic = syllabus.topic_spec(slug, label)
        if need <= 0 or not topic or not topic["ai"]:
            continue
        out[label] = take_blocks([q for q in bank_questions(slug, label) if q["id"] not in skip], need)
        if len(out[label]) < need:
            short[label] = need - len(out[label])
    if not short or not available():
        return out
    jobs = []
    for label, gap in short.items():
        per_call = syllabus.PASSAGE_QUESTIONS if syllabus.topic_spec(slug, label)["passage"] else BATCH
        jobs += [label] * min(calls_per_topic, -(-gap // per_call))
    pool = ThreadPoolExecutor(max_workers=min(8, len(jobs)))
    started = time.time()
    futures = [(label, pool.submit(generate, slug, label, exam_type)) for label in jobs]
    fresh = {}
    for label, future in futures:
        try:
            fresh.setdefault(label, []).extend(future.result(timeout=max(0.1, seconds - (time.time() - started))))
        except Exception:                                        # a slow or failed call just means fewer AI questions this time
            pass
    pool.shutdown(wait=False)
    for label, extra in fresh.items():
        have = {q["id"] for q in out[label]} | skip
        new = []
        for q in extra:                                          # two calls for the same topic can write the same question twice
            if q["id"] not in have:
                have.add(q["id"])
                new.append(q)
        out[label] = take_blocks(out[label] + new, needs[label])
    return out


# ---------------------------------------------------------------------------
# Owner tools: how big the bank is, and a background job that fills it ahead of time
# ---------------------------------------------------------------------------
_job = {"running": False, "label": "", "done": 0, "total": 0, "added": 0}


def counts():
    """{subject slug: {topic label: number of saved AI questions}}"""
    if demo_mode():
        rows = list(_demo_bank.values())
    else:
        rows = []
        try:
            for page in range(40):                                # Supabase sends at most 1000 rows at a time, so read page by page
                chunk = supa.select("ai_questions", "subject,topic", [("offset", str(page * 1000))], order="id", limit=1000)
                rows += chunk
                if len(chunk) < 1000:
                    break
        except supa.SupabaseError:
            return {}
    table = {}
    for row in rows:
        table.setdefault(row["subject"], {}).setdefault(row["topic"], 0)
        table[row["subject"]][row["topic"]] += 1
    return table


def job():
    return dict(_job)


def _run_fill(slugs, rounds):
    tasks = [(slug, t["label"]) for slug in slugs for t in syllabus.get(slug)["topics"] if t["ai"]] * rounds
    _job.update(running=True, done=0, total=len(tasks), added=0)

    def one(task):
        try:
            return generate(task[0], task[1])
        except Exception as error:                               # one bad batch must not stop the whole fill
            print(f"[ai bank] batch failed: {error}", flush=True)
            return []

    try:
        with ThreadPoolExecutor(max_workers=4) as pool:
            for result in pool.map(one, tasks):
                _job["done"] += 1
                _job["added"] += len(result)
    finally:
        _job["running"] = False


def fill(subject, rounds):
    """
    Starts writing questions for every topic of `subject` ("all" = every subject), `rounds` times each, in the background.
    Returns (started, message). One job at a time; today's AI limit still applies.
    """
    if _job["running"]:
        return False, "A fill is already running. Wait for it to finish."
    if not ai.configured():
        return False, "No AI key is set (OPENAI_API_KEY)."
    slugs = syllabus.SUBJECT_SLUGS if subject == "all" else [subject] if syllabus.get(subject) else []
    if not slugs:
        return False, "Unknown subject."
    rounds = min(max(int(rounds), 1), 6)
    _job.update(label=("every subject" if subject == "all" else syllabus.get(subject)["label"]) + f", {rounds} round{'s' if rounds > 1 else ''}")
    threading.Thread(target=_run_fill, args=(slugs, rounds), daemon=True).start()
    return True, "Started."
