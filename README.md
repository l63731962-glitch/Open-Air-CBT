# TOKLAK CBT (Flask version)

JAMB UTME and WAEC practice tests that keep working when the network drops.

**One simple price: ₦5,000 One-Time Payment. Pay Once, Use Forever (No Monthly Fees).**
Every new student gets a free demo (10 free questions in every subject) before paying.

This folder is plain **Python (Flask) + HTML + CSS + JavaScript**. There is no Next.js, no TypeScript, no React and no build step.

---

## 1. What is in this folder

| Path | What it is |
|---|---|
| `app.py` | The whole website server: every page and every `/api/...` address. Start reading here. |
| `services/syllabus.py` | **The subject list and exam syllabus.** Every subject, its topics, how many questions each topic gets in a paper, and the words that identify each topic. To add or change a subject, edit only this file. |
| `services/paper.py` | Builds a practice paper that follows the real exam mix (see section 13). |
| `services/aibank.py` | Writes and double-checks AI practice questions to fill gaps, and keeps them in the `ai_questions` table. |
| `services/pro.py`, `target.py`, `national.py` | TOKLAK Pro (section 14): the guarantee, reminders and parent report; the score target, predictor and daily plan; the Saturday National Mock. |
| `services/config.py` | **Settings.** The price (`PRICE_NGN`), free questions per subject, and every environment variable the app reads. |
| `services/paystack.py` | Takes the ₦5,000 payment and activates the student for life. |
| `services/license.py` | Makes the signed "activated" licence that lets a phone work offline forever. |
| `services/keys.py` | Activation keys for students who pay you directly (bank transfer or agents). |
| `services/supa.py` | Talks to Supabase (database + sign-in codes). |
| `services/mailer.py` | Sends emails through Resend. |
| `services/pricing.py`, `stats.py`, `usage.py` | The owner's running-cost meter. |
| `templates/*.html` | The pages (login, dashboard, exam, results, billing, owner dashboard). |
| `static/css/*.css` | The styling. Colours are at the top of `style.css`. |
| `static/js/*.js` | The page behaviour (plain JavaScript, comments in plain English). |
| `static/sw.js` | The offline helper (service worker). |
| `supabase/schema.sql` | The database tables. You run this once. |
| `requirements.txt` | The Python packages the server needs. |
| `.env.example` | The list of secret settings (copy the names, never the real values, into GitHub). |

---

## 2. Try it on your own computer first (optional, takes 5 minutes)

You need Python 3.11 or newer from python.org.

**Windows (PowerShell), inside this folder:**

```
python -m venv venv
venv\Scripts\activate
pip install -r requirements.txt
$env:DEMO_MODE="true"
python app.py
```

**Mac / Linux:**

```
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
DEMO_MODE=true python app.py
```

Open <http://127.0.0.1:5000>. Demo mode needs no keys: you are signed in automatically as the owner and the questions are a small built-in sample. To see what a free student sees, open the browser console (F12) and run `document.cookie="demo_free=1; path=/"; document.cookie="demo_uid=student1; path=/"` and reload.

Never set `DEMO_MODE` on Render.

---

## 3. Put the code on GitHub

Render reads your code from GitHub.

1. Go to <https://github.com/new>, name it `open-air-cbt`, choose **Private**, click **Create repository**.
2. Click **uploading an existing file**, drag in everything inside this folder (`app.py`, `services`, `static`, `templates`, `supabase`, `requirements.txt`, `README.md`, `.gitignore`, `.env.example`), and click **Commit changes**.
   Do **not** upload a file called `.env` (your real secrets) or a `venv` folder.

---

## 4. Set up the four outside services

Keep a notepad open. You will collect these values and paste them into Render in step 5.

### 4a. Supabase (the database)

1. Sign up at <https://supabase.com>, click **New project**, choose a region close to you, set a database password (save it), and wait for it to finish.
2. Left menu, **SQL Editor**, **New query**. Open `supabase/schema.sql` from this folder, copy everything, paste it in, click **Run**. It should say "Success". (It is safe to run again later.)
3. **Project Settings, API**. Copy:
   - **Project URL** → `SUPABASE_URL`
   - **anon / public key** → `SUPABASE_ANON_KEY`
   - **service_role key** → `SUPABASE_SERVICE_ROLE_KEY` (a secret: it can read everything. Never put it in GitHub or share it.)

   Newer projects may show keys that start with `sb_publishable_...` and `sb_secret_...`. Those work the same way: publishable = anon key, secret = service role key.

You do not need to change any Authentication settings. Supabase only creates the 6-digit codes; this app emails them itself.

### 4b. Resend (the emails that carry the sign-in codes)

1. Sign up at <https://resend.com>.
2. **Domains**, **Add domain**, type a domain you own, add the DNS records Resend shows you at your domain provider, and wait until it says **Verified**.
   **This step matters.** Until a domain is verified, Resend only delivers to your own email address, so students would never receive their code.
3. **API Keys**, **Create API key**. Copy it → `RESEND_API_KEY`.
4. Choose the sender → `RESEND_FROM`, for example `TOKLAK CBT <noreply@yourdomain.com>` (the part after `@` must be your verified domain).

### 4c. Paystack (the ₦5,000 payment)

1. Sign up at <https://paystack.com> and open the dashboard.
2. **Settings, API Keys & Webhooks**. Copy the **Secret Key** → `PAYSTACK_SECRET_KEY`.
   Start with the **Test** secret key (`sk_test_...`) and use test cards. Switch to the **Live** key (`sk_live_...`) only after your business is activated and everything works.
3. In your Paystack **Settings** (look for Payment channels), make sure **Card, Bank Transfer and USSD** are switched on. The app asks Paystack for exactly those three.
4. You will paste the webhook address into Paystack after Render gives you your website address (step 6).

### 4d. ALOC Station (the exam questions)

Get your API key from your ALOC dashboard (aloc.com.ng → API keys). It looks like `aloc_live_` followed by letters and numbers. Paste it into `ALOC_API_KEY` exactly as shown. If you leave it out, the app shows a few built-in sample questions (each shown once), which is fine for testing but not for real students. If the key is set and ALOC is down or out of credits, students see "Questions are temporarily unavailable" instead of sample questions; the real reason is written in the Render logs on a line starting with `[aloc]`.

How the app uses ALOC credits (Free plan: 1,000 a month): a JAMB mock is 4 papers, 5 credits each = **20 credits**. A short drill of 10 questions is 1 credit. An offline pack is about 6 papers = **30 credits**, built once a month per subject and saved in Supabase, so a Render restart never rebuilds it.

---

## 5. Create the website on Render (manual Web Service, no Blueprint)

1. Sign in at <https://render.com> with GitHub.
2. Click **New +**, **Web Service**, pick your `open-air-cbt` repository, **Connect**.
3. Fill the form exactly:

| Field | Value |
|---|---|
| Name | `open-air-cbt` (this becomes `open-air-cbt.onrender.com`) |
| Region | The one closest to your students |
| Branch | `main` |
| Runtime / Language | **Python 3** |
| Build Command | `pip install -r requirements.txt` |
| Start Command | `gunicorn app:app --bind 0.0.0.0:$PORT --workers 1 --threads 8 --timeout 60` |
| Instance Type | Free to test. **Starter ($7/month)** once students start paying, so the site never sleeps. |

   Keep `--workers 1`. The sign-in attempt limiter and live-user counter live in memory, so a second worker would give wrong numbers. The 8 threads handle many students at once.

4. Open **Advanced**:
   - **Health Check Path**: `/healthz`
5. **Environment Variables**, add these one by one (**Add Environment Variable**):

| Name | Value |
|---|---|
| `SUPABASE_URL` | from 4a |
| `SUPABASE_ANON_KEY` | from 4a |
| `SUPABASE_SERVICE_ROLE_KEY` | from 4a |
| `PAYSTACK_SECRET_KEY` | from 4c |
| `RESEND_API_KEY` | from 4b |
| `RESEND_FROM` | from 4b |
| `ALOC_API_KEY` | from 4d |
| `APP_URL` | `https://open-air-cbt.onrender.com` (your real Render address, no slash at the end; set after the first deploy if you do not know it yet) |
| `ADMIN_EMAIL` | the email that is the owner (only this account can open `/admin`) |
| `CRON_SECRET` | any long random text, for example 40 random letters and numbers |
| `SECRET_KEY` | another long random text. **Never change it later.** It signs sign-in cookies and the offline licences. Changing it would lock every activated phone out of offline mode until it reconnects. |
| `RENDER_PLAN` | `free` or `starter` (what you chose above; used by the cost meter) |
| `RENDER_WORKSPACE` | `hobby` |
| `RESEND_PLAN` | `free` |
| `SUPABASE_PLAN` | `free` |
| `USD_NGN_RATE` | for example `1500` (update when the rate moves) |

6. Click **Create Web Service**. The first deploy takes a few minutes. When the log says "Your service is live", open your address.
7. If `APP_URL` was a guess, correct it now in **Environment** and let Render redeploy.

---

## 6. Connect Paystack to your live site

1. Paystack dashboard, **Settings, API Keys & Webhooks**.
2. In **Webhook URL** paste: `https://open-air-cbt.onrender.com/api/paystack/webhook` (use your own address) and **Save**.
   Paystack has separate **Test** and **Live** webhook boxes. Fill the one that matches the key you used.
3. (Not needed for this app, but good to know: the **Callback URL** is sent by the app itself, `…/billing/callback`.)

Why a webhook? If a student pays but closes the browser before returning to your site, Paystack still tells your server, and the student is activated anyway.

---

## 7. The daily check-up job (free)

This keeps the free Supabase project awake and emails you cost warnings.

1. Sign up at <https://cron-job.org>, **Create cronjob**.
2. URL: `https://open-air-cbt.onrender.com/api/cron/daily`
3. Schedule: once a day.
4. **Advanced, Headers**: add `Authorization` with the value `Bearer ` followed by your `CRON_SECRET` (for example `Bearer abc123...`).
5. Save. Use **Test run**; the answer should say `"ok": true`.

---

## 8. Test checklist (do these in order, with the Paystack TEST key)

1. Open your site. You should land on the sign-in page.
2. Type your email, **Send my code**, check your inbox, type the 6 digits. You land on the dashboard with the green **Free demo** box.
3. Start a WAEC practice with 5 questions. Finish it and open the results.
4. Click **Activate ₦5,000 once**, **Pay with Paystack**. Pay with a Paystack test card. You return to your site with **You're activated!** and the dashboard now shows **Activated**.
5. Turn on airplane mode, reload the dashboard. It still shows **Activated**, and an exam you already downloaded still runs and marks offline.
6. Sign in with the owner email and open `/admin`. You should see the live counter, the money received, and the **Activation keys** box.
7. In **Activation keys**, make a key. Sign in as a different student, open `/billing`, type the key. That student is activated.
8. In the Paystack dashboard check that the **webhook** shows a successful `charge.success` delivery.

When all eight work, switch `PAYSTACK_SECRET_KEY` to your **Live** key and save the **Live** webhook URL too.

---

## 9. How the one-time activation works

- **Pay once.** Paystack charges exactly **500000 kobo (₦5,000), NGN**, one time, with Card, Bank Transfer and USSD. There is no plan, no subscription and no renewal.
- **Verified by the server.** After payment the server asks Paystack (`/transaction/verify/...`) whether it really succeeded and for the right amount. The `charge.success` webhook does the same check. Only then is `is_activated` turned on, permanently, in the database. The same payment can never be counted twice.
- **Activation keys.** For students who pay you by bank transfer or through an agent: in `/admin`, **Activation keys**, make as many as you need (1 to 50 at a time, with a note like "Agent Chika"). Give a key to the student after you have the money. They type it on the payment page. Each key works once.
- **Offline forever.** When a student is activated, the server gives their device a **signed licence** (an ECDSA signature over their account and device). The phone stores it and checks the signature itself with the browser's built-in crypto, so an activated student can practise with no internet, forever, without checking in again. The licence cannot be edited or copied to another phone.
- **Account and device.** Activation belongs to the student's email account and is stamped with the device it was bought on. Signing in on a new phone gets that phone its own licence (needs a connection once).
- **Free demo.** 10 free questions in every subject, then the app asks the student to activate. The JAMB 4-subject mock and "Explain answer" need activation.

### Changing the price later
Open `services/config.py` and change one number:

```python
PRICE_NGN = 5000
```

The Paystack amount, the page text and the owner dashboard all follow it. Students who already paid stay activated.

---

## 10. Things to know

- **Free Render sleeps** after 15 minutes without visitors. The first student after a quiet period waits about a minute. Starter ($7/month) stays on. The owner dashboard warns you when it is time.
- **Free Supabase pauses** after a week with no activity. The daily check-up job (step 7) counts as activity.
- **Downloading new questions needs internet.** An exam that has already been downloaded, and "Retry my mistakes", work with no connection. Starting a brand-new exam needs a connection once.
- **Sharing.** One email login can be used on several phones. If sharing becomes a problem, a limit on the number of devices per account can be added.
- **Never share** `SUPABASE_SERVICE_ROLE_KEY`, `PAYSTACK_SECRET_KEY`, `RESEND_API_KEY`, `SECRET_KEY`, `CRON_SECRET`.

---

## 11. If something goes wrong

| What you see | What to check |
|---|---|
| "Server setup incomplete: Supabase keys are missing." | `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` in Render, Environment. |
| Sign-in code never arrives | Resend domain not verified, or `RESEND_FROM` does not use that domain. Check Resend, Logs. |
| "Could not create a sign-in code" | `SUPABASE_SERVICE_ROLE_KEY` wrong, or `schema.sql` was not run. |
| Student paid but is not activated | Open Paystack, Transactions, find the payment and its reference, and check the webhook delivery. Common causes: the wrong `PAYSTACK_SECRET_KEY` (test vs live) or a missing webhook URL. To re-check right away, ask the signed-in student to open `https://your-site/billing/callback?reference=THEIR_REFERENCE`. Quick fix while you investigate: make them an activation key in `/admin`. |
| "Payments are not switched on yet." | `PAYSTACK_SECRET_KEY` is empty. |
| `/admin` shows "Page not found" | You are not signed in with `ADMIN_EMAIL`. |
| Everyone is signed out after a deploy | `SECRET_KEY` is missing or changed. Set it once and never change it. |
| Questions are always the same few | `ALOC_API_KEY` is missing, so the built-in sample is used. |
| Build fails on Render | Open the build log; the line above the red error names the package. Make sure the Build Command is exactly `pip install -r requirements.txt`. |

Render logs: Render dashboard, your service, **Logs**. Every error the server meets is printed there.


---

## 12. The JAMB & WAEC upgrade (what was added and how to switch it on)

### Switch it on (3 steps)
1. **Supabase** > SQL Editor > New query > paste the whole of `supabase/schema.sql` > **Run**. It is safe to run again; nothing is deleted. It adds the new tables and also grants the server role access to them.
2. **Render** > your service > Environment > add `OPENAI_API_KEY` (your OpenAI key). Optional: `OPENAI_MODEL` (default `gpt-4o-mini`; any OpenAI chat model that accepts images). `GEMINI_API_KEY` is only used if there is no OpenAI key.
3. Deploy the new code (push to GitHub, Render redeploys). No new Python packages are needed.

### What is new
| Feature | Where | Notes |
|---|---|---|
| JAMB keys + palette | `/exam` | A B C D answer, N next, P previous, F flag, S submit, **R** closes the submit box. Key legend bar at the bottom. Palette: grey = unanswered, green = answered, blue outline = current, amber = flagged. The floating, draggable calculator was already there and is kept. |
| Offline subject packs | Dashboard > Offline packs | Needs activation. `GET /api/offline-pack/<subject>` returns a gzip bundle (200+ questions when `ALOC_API_KEY` is set; sample questions otherwise). Saved in IndexedDB `openAirOfflineDB`. Switch on **Offline Pack Mode** in the exam builder (it switches on by itself with no network). |
| AI tutor | Results page | Three buttons per question: Explain Answer, Explain Like I'm 12, Show Formula/Steps. `POST /api/ai-explain` (activated students). Answers are cached in `ai_explanations_cache`, so each question+mode is paid for once. If the AI is off, "Explain Answer" falls back to the question bank's own explanation. |
| Smart Weakness Drill | Dashboard | Topic results are added to `user_topic_stats` when a finished exam syncs (`POST /api/results`). `GET /api/weak-topics` returns the bottom 3 topics (at least 3 attempts). Questions without a topic get one guessed from their wording. |
| WAEC Theory Grader | `/theory-grader` | Type the answer or photograph the notebook. 1 free marking in total for students who have not activated, 15 a day for activated students. Photos are shrunk in the browser before upload. |
| 1v1 Speed Battle | `/battle` | 10 questions, 3 minutes, 6-character room code, WhatsApp invite. The page checks the server every 3 seconds (no WebSockets). Answers stay on the server and are marked there. Creating a battle needs activation; anyone with a code can join. |
| Weekly JAMB Top 10 | Dashboard | Best JAMB mock score of the week (week starts Monday, Nigerian time). Students set the name shown on the board. |
| Voucher sheet | `/admin` > Keys | **Export Printable Voucher Sheet** next to a new batch, and **Print all unused keys** in Recent keys. Prints 8 to 10 scratch-card style vouchers per A4 page. |
| Parent WhatsApp report | Results page | **Send Score to Parent on WhatsApp** pre-fills name, exam, score, percentage and weakest topic. |

### Good to know
- Everything from before is untouched: ECDSA offline licences, Paystack, Resend sign-in codes, `DEMO_MODE` and `PRICE_NGN = 5000`.
- The only change to an existing limit: requests are still capped at 1 MB, except `/api/grade-theory` (notebook photos) which may be up to 4 MB.
- **ALOC credits:** a JAMB mock = 20 credits, a battle = 1 credit, an offline pack = about 30 credits (built once a month per subject, shared by every student and saved in Supabase). Check your ALOC Usage page after the first week.
- The AI is only called for activated students (and once for a free theory trial), and explanations are cached. Watch your OpenAI usage page in the first week.
- The weekly leaderboard accepts a JAMB score only from an activated student, with a believable time (10 minutes to just over 2 hours). Exams are marked on the phone so the app can work offline, so a determined cheater could still send a fake score; the board is for motivation, not prizes.
- The nightly job (`/api/cron/daily`) now also deletes battles older than 2 days and leaderboard rows older than 60 days.

---

## 13. Real exam syllabus, topic by topic (Phase 1: the 8 current subjects)

**What was wrong:** the app asked ALOC for "40 English questions" and showed whatever came back. For English that could be reading-passage questions only, with no antonyms, idioms, concord or oral forms.

**What happens now (`services/paper.py`):**
1. Each subject has a list of syllabus topics with a weight (`services/syllabus.py`). A 40-question paper is split between the topics in those proportions. English gets Comprehension, Vocabulary and Idioms, Grammar and Structure, Oral Forms, and Summary and Sentence Interpretation. Mathematics gets ten topics from Number and Numeration to Calculus. And so on for the other six subjects.
2. Real ALOC questions are sorted into the topics (by ALOC's own topic name when it has one, otherwise by the words in the question).
3. A topic keeps only its share of real questions. Reading passages always stay together with their questions.
4. If a topic has too few real questions, **AI practice questions** fill the gap. Each is written by the AI and then solved again by a second AI call that is not told the answer. Only questions where both agree are kept, and they are saved in the `ai_questions` table so each one is paid for once.
5. AI questions show a purple **AI practice question** label in the exam and in the review. They are not official JAMB or WAEC questions and the app never says they are.
6. English is laid out in exam order (passage questions first). Other subjects are shuffled. A past paper (a student picks a year) is never changed.
7. Topic drills (Smart Weakness Drill) and the topic box now use the syllabus topic names. Older saved topic names are converted automatically.

### Switch it on (3 steps)
1. **Supabase** > SQL Editor > paste the whole of `supabase/schema.sql` > **Run** (it adds the `ai_questions` table; safe to run again).
2. Make sure `OPENAI_API_KEY` is set on Render. Without it the app still works, but it cannot fix the topic mix (it fills the gaps with spare real questions instead).
3. Deploy. Then open **/admin/question-bank** (also a link on your owner dashboard), choose **Every subject**, 2 rounds, and press **Fill the bank**. This writes practice questions ahead of time so the first students never wait for the AI. It takes a few minutes; the page shows progress.

### Good to know
- **The topic weights are estimates.** JAMB does not publish how many questions each topic gets, so the numbers in `services/syllabus.py` (the `weight` of each topic) are my best estimate from the size of each syllabus area. If you learn the real spread, change the numbers; only the proportions matter.
- **AI questions can be wrong.** The second-AI check removes most mistakes, but nobody has read every question. If you see a wrong one, delete its row in the Supabase table `ai_questions`.
- **Literature drama, prose and poetry stay real-only.** Questions about named texts need facts the AI could get wrong, so those topics are never AI-written.
- **First papers can be slow.** A paper that needs new AI questions takes about 15 to 30 seconds. Once the bank is filled, papers load as fast as before.
- **Cost limit:** `AI_QUESTION_CALLS_PER_DAY` (default 300) stops the AI from ever costing more than you allow. One batch of questions uses 2 calls.
- **ALOC credits are about the same as before.** Papers still use one paper call (5 credits) per subject; a topic drill uses one paper call too.
- **Offline packs:** new packs follow the exam mix. Students who downloaded a pack earlier see "Older pack, tap Update"; the old pack keeps working until they update it.
- **If ALOC is down**, the app serves a paper only when the saved AI bank can cover most of it (every question labelled). Otherwise students see "Questions are temporarily unavailable".
- Battles skip reading-passage questions, because the battle screen has no place to show a passage.

### Coming next (Phase 2)
The remaining subjects (Agricultural Science, Computer Studies, Commerce, Principles of Accounts, Geography, CRS, IRS, History, Civic Education, the languages, Fine Art, Music, Home Economics and more) are added by adding entries to `services/syllabus.py`. Subjects ALOC does not have are set up as AI-practice-only, clearly labelled.

---

## 14. TOKLAK Pro (₦2,000 for 30 days) and 14 more subjects

### New subjects (22 in total)
Principles of Accounts, Commerce, Christian Religious Studies, Islamic Religious Studies, Geography, Agricultural Science, Computer Studies, History,
Civic Education (WAEC only, so it is not offered in the JAMB mock), Physical and Health Education, French, Yoruba, Igbo and Hausa.
- Each one has its syllabus topics in `services/syllabus.py`, like the first 8.
- If ALOC has real past questions for a subject, they are used first. If ALOC has none (French, Yoruba, Igbo, Hausa, and any subject missing from
  ALOC's list), the subject is **AI practice only**: every question is labelled "AI practice question", and choosing a year is switched off.
- **Be careful with Yoruba, Igbo and Hausa.** AI is weaker in these languages than in English, so expect more mistakes. Check a few papers
  yourself (or ask a teacher) and delete bad questions in the `ai_questions` table. Then fill the bank for these subjects on `/admin/question-bank`.

### What Pro gives (on top of the ₦5,000 lifetime activation)
| Feature | Where | How it works |
|---|---|---|
| Score target | `/pro` | The student picks a course and university from **your** list of cut-off marks (`/admin/pro`), or types a target score, and chooses 3 subjects. |
| Predicted JAMB score | `/pro` | English + the 3 subjects: each subject's recent results (newest count most), added up out of 400. Needs one test of 10+ questions in each subject. It is an estimate, and the page says so. |
| Weekly progress line | `/pro` | The predicted score at the end of each of the last 8 weeks. |
| Today's plan | `/pro` | A full mock on Tuesday and Thursday, the National Mock on Saturday, a drill on the weakest topic, and practice in the weakest subject. Items tick themselves when finished. "Start" opens the right test. |
| Improve or next month is free | `/pro` + daily job | When a **paid** Pro month ends, the daily job checks it: at least 3 full JAMB mocks (the 4-subject mock or the National Mock) in **each** of the 4 weeks, and a predicted score that did **not** go up → 30 free days, an email, and one check per paid month. A free month is not itself covered. |
| Weekly parent report | `/pro` + daily job | The student types a parent's email. Every Sunday (Nigerian time) the daily job emails tests finished, time practised, average and best mock, predicted vs target score, and weak topics. Each email has a "Stop these emails" link. No WhatsApp. |
| Saturday National Mock | `/pro` | Pro students can start on Saturday between 10:00 and 20:00, Nigerian time. It is 2 hours, English plus 3 subjects, with one attempt each. Everyone gets the same paper per subject that week. **The answers stay on the server and the server marks it**, so the ranking cannot be faked. Students see this Saturday's Top 20 and the month's Top 3. |
| Prizes | `/admin/pro` | The month's Top 3 (each student's best Saturday, faster time wins a tie) with their emails. **You send the prizes yourself.** |
| No AI limits | AI tutor, theory grader | The theory grader is unlimited for Pro students (a hidden fair-use limit of 100 a day stops abuse). The AI tutor's speed limit is higher. |
| Pro keys | `/admin` > Activation keys > Kind: TOKLAK Pro | `PRO-XXXX-XXXX-XXXX` adds 30 days. It only works on an **activated** account; on a non-activated account the key is refused and NOT used up. Pro keys print as Pro vouchers. |

Paying for Pro: `/billing` (the "TOKLAK Pro" box) or `/pro`. Paystack charges **200000 kobo (₦2,000) once**; it does not renew by itself.
Paying again adds 30 days after the current end. Students get a reminder email 3 days before Pro ends.
The owners always count as Pro.

### Switch it on (3 steps)
1. **Supabase** > SQL Editor > paste the whole of `supabase/schema.sql` > **Run** (adds the Pro columns, `pro_periods`, `course_targets`,
   `national_papers`, `national_attempts` and three functions; safe to run again).
2. Deploy. Keep the **daily job** (section 7) running: it does the guarantee checks, the reminders and the Sunday parent reports.
   Paystack needs no change: the same webhook handles both payments.
3. Open **/admin/pro** and add the course cut-off marks your students care about (current official figures; update them every year).
   Then fill the question bank for the new subjects on **/admin/question-bank**.

### Settings (in `services/config.py`)
`PRO_PRICE_NGN = 2000`, `PRO_DAYS = 30`, `GUARANTEE_WEEKS = 4`, `GUARANTEE_MOCKS_PER_WEEK = 3`, `NATIONAL_OPEN_HOUR = 10`, `NATIONAL_CLOSE_HOUR = 20`,
`PRO_FAIR_USE_PER_DAY = 100`. Students who already paid keep what they paid for if you change these.

### Good to know
- **What the guarantee costs you:** only months where a student did every mock and still did not improve. A student who does 12 full mocks
  in a month usually improves, but some will not. Watch "Free months given" on `/admin/pro`.
- **The prediction uses results that reached the server.** Results finished offline count once the phone reconnects.
- **National Mock papers** are built the first time a student starts on a Saturday (real questions first, AI to fill the topic mix), then
  reused for everyone. Old papers are deleted after 10 weeks by the daily job.
- **Never promise admission or a fixed score.** The app promises a target, a plan, a prediction and the free-month guarantee, nothing more.

---

## 15. NECO (real past questions only)

- The dashboard has a fourth choice, **NECO subject practice**, and NECO is also an exam body in **Topic drill**. Years run from 2000 (when NECO's SSCE began) to 2025.
- **Every NECO question is a real NECO past question from ALOC.** The AI never writes or fills NECO papers. Each question is checked:
  - a question that ALOC marks as another exam (for example WAEC) is thrown out;
  - when a year is chosen, a question from a different year is thrown out.
- Every past question shows where it comes from on the exam screen, for example **"NECO 2014"**, "WAEC 2019" or "JAMB 2006", so students can check it against their own past-question books.
- Because there is no AI filling, a NECO paper follows the topic mix as closely as the real NECO questions allow, and can be a few questions short.
- Subjects with no real past questions (French, Yoruba, Igbo, Hausa) are not offered for NECO. If ALOC has no NECO questions for a subject or year,
  the student sees "No NECO past questions were found…" and is asked to try another year.
- NECO needs an internet connection (offline packs are JAMB/WAEC-shaped).
- **How much NECO ALOC has depends on ALOC.** After deploying, try a few subjects and years yourself. If a subject has few NECO questions, ALOC is the place to ask.
- NECO results get an estimated grade on the same A1–F9 scale as WAEC.

---

## 16. My results (every past test) and finding a student's score

- **Students:** `/my-results` (the "My results" button at the top of the dashboard, and "See all" on Recent performance) lists every finished test,
  newest first, grouped by month: date and time, exam (JAMB, WAEC, NECO, National Mock), subjects with right/total, score (out of 400 for JAMB,
  percent and grade for WAEC/NECO), and the best JAMB score. Filter by exam and by subject.
  - Tests taken **on this phone** (the last 60) open the full review again: every question, the student's answer, the correct answer, and the AI tutor.
  - Tests from **another phone or browser** come from the server and open a summary: score, subjects, weakest topics. (The server keeps scores,
    not the questions, to keep your database small; the full review stays on the phone where the test was taken.)
- **Owner:** `/admin/pro` > **Find a student's results**: type the student's email to see every test that reached the server, with date, score and subjects.
  Use it when a student says "I took a test but never saw my score".
- A test only reaches the server after the student is online once after finishing it. If the owner lookup shows nothing, the test is still on
  the student's phone: they should open TOKLAK CBT on that same phone and browser with the internet on, then open My results.

