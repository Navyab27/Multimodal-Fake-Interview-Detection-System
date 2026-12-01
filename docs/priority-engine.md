# 🎯 ReqruitIQ Smart Priority Engine

> **Deterministic, Mathematical Priority Ranking & Daily Action Planning System**  
> *Translates chaotic academic and placement deadlines into an optimized, auditable daily study roadmap.*

---

## 1. Overview & Core Philosophy

The **ReqruitIQ Priority Engine** eliminates the cognitive overload students face when juggling concurrent placement drives, company coding assessments, university exams, and daily homework.

### Key Tenets:
* **100% Deterministic & Auditable**: No AI hallucination or black-box randomness in the scoring. Given the same calendar state and student profile, the output is identical every single time.
* **Mathematically Grounded**: Combines event weight, time proximity, student study habits, and target career goals into a unified scalar score.
* **Dynamic Company Intelligence**: Automatically normalizes company names and categorizes hiring organizations into verified tiers (via Groq AI with keyword heuristic fallbacks).
* **Actionable Hourly Planner**: Outputs not just a ranked list, but an hour-by-hour scheduled study block plan for the day, including explicit guidance on what to skip or defer.

---

## 2. The Core Scoring Formula

$$\text{priority\_score} = (\text{weight} \times \text{urgency}) + \text{bonus}$$

Every incoming event is scored individually and ranked against all other competing priorities.

```
┌─────────────────┐       ┌─────────────────┐       ┌─────────────────┐
│   Event Weight  │   ×   │ Urgency Factor  │   +   │ Additive Bonus  │  =  Priority Score
│     (1 – 10)    │       │     (0 – 1.0)   │       │     (0 – 9.0)   │
└─────────────────┘       └─────────────────┘       └─────────────────┘
```

---

## 3. Mathematical Parameters

### A. Event Type Weights (`weight`)
Defined in `ReqruitIQ/backend/config.py`:

| Event Type | Weight | Strategic Priority |
| :--- | :---: | :--- |
| **`placement_drive`** | **10** | High-stakes campus hiring drives (interviews, shortlist tests) |
| **`aptitude_test`** | **8** | First-round filtering tests for corporate hiring |
| **`college_exam`** | **6** | Major academic semester or midterm exams |
| **`internship_deadline`** | **5** | Formal internship application submissions |
| **`college_quiz`** | **3** | Weekly/bi-weekly classroom pop quizzes |
| **`assignment`** | **2** | Standard homework and lab writeups |

---

### B. Urgency Multiplier (`urgency`)

$$\text{urgency} = \frac{1}{\max(\text{days\_until},\, 1)}$$

* **$\le 1$ Day (Today or Tomorrow)**: $\text{urgency} = \frac{1}{1} = \mathbf{1.0}$ (Maximum multiplier)
* **2 Days Away**: $\text{urgency} = \frac{1}{2} = \mathbf{0.5}$
* **3 Days Away**: $\text{urgency} = \frac{1}{3} \approx \mathbf{0.3333}$
* **5 Days Away**: $\text{urgency} = \frac{1}{5} = \mathbf{0.2}$
* **10 Days Away**: $\text{urgency} = \frac{1}{10} = \mathbf{0.1}$
* **Unspecified / unparseable date**: **$0.5$** — treated like an event ~2 days out and flagged `date_unconfirmed`, so it still surfaces but never outranks a confirmed deadline due tomorrow (it used to be clamped to 1.0 and beat real deadlines).
* **Past event** (`days_until < 0`): **not ranked at all** — returned in `past_events` instead. (Previously it was clamped to 1.0 *and* received the imminent bonus, so an expired deadline outranked tomorrow's interview.)

**Dates** are read in the student's local timezone (`APP_TIMEZONE`, default: the server's local zone — UTC put "today" a day behind between 00:00 and 05:30 IST) and accept `YYYY-MM-DD`, ISO date-times, `DD/MM/YYYY`, `20 Nov 2026`, `Nov 20` (next occurrence).

---

### C. Additive Bonus Structure (`bonus`)

All bonuses are purely additive ($\sum \text{bonuses}$):

| Bonus Category | Value | Condition |
| :--- | :---: | :--- |
| **Inactivity Nudge** | **+3.0 × urgency** | Candidate has logged **$0.0$ study hours today**. Scaled by urgency so it pushes what is actually due — a flat +3 on every event never changed the ranking, it only inflated every score |
| **Imminent Deadline** | **+1.5 / +1.0** | due **today** / due **tomorrow** (today and tomorrow previously scored identically) |
| **Tier 1 Company** | **+3.0** | FAANG, top tech, tier-1 quant firms (`placement_drive` only) |
| **Tier 2 Company** | **+2.0** | High-growth unicorns & established tech firms (`placement_drive` only) |
| **Tier 3 Company** | **+1.0** | Enterprise IT service companies (`placement_drive` only) |
| **Target Match** | **+2.0** | Company matches candidate's `student_profile.targetCompanies` |

> **Note**: Company Tier bonuses are applied **exclusively** to `placement_drive` events to avoid artificially inflating academic tasks that happen to mention a corporate sponsor.

---

## 4. Dynamic Company Intelligence

Implemented in `ReqruitIQ/backend/services/company_service.py`:

```mermaid
flowchart LR
    A["Raw Name\ne.g. 'Amazon India Pvt Ltd'"] --> B["Normalizer\nStrip legal/geo suffixes"]
    B --> C["Clean Name\n'Amazon'"]
    C --> D{"Cache Hit?"}
    D -- Yes --> G["CompanyProfile"]
    D -- No --> E["Groq AI Classifier\n(LLM Analysis)"]
    E -- Error / Offline --> F["Heuristic Fallback\n(Keyword matching)"]
    E -- Success --> G
    F --> G
```

### 1. Suffix Normalization
A high-precision regex strips legal entities and geographic designations:
```python
_STRIP_SUFFIXES = re.compile(
    r"\b(india|llc|ltd|limited|inc|gmbh|pvt|private|technologies|"
    r"tech|solutions|software|systems|services|group|global|"
    r"corporation|corp|co\.?)\b",
    re.IGNORECASE,
)
```
- `"Amazon India Pvt Ltd"` $\rightarrow$ `"Amazon"`
- `"Google LLC"` $\rightarrow$ `"Google"`
- `"TCS NQT"` $\rightarrow$ `"TCS NQT"` (known acronyms and short all-caps words keep their casing)

### 2. Tier Classification Heuristics
When Groq AI is offline, the engine falls back to a deterministic keyword index:
- **Tier 1** (`+3.0`): `google`, `alphabet`, `meta`, `apple`, `microsoft`, `amazon`, `netflix`, `openai`, `anthropic`, `deepmind`, `stripe`, `jane street`, `two sigma`, `goldman sachs`.
- **Tier 2** (`+2.0`): `uber`, `atlassian`, `adobe`, `shopify`, `razorpay`, `cred`, `swiggy`, `zomato`, `paytm`, `databricks`, `snowflake`, `rubrik`.
- **Tier 3** (`+1.0`): `tcs`, `infosys`, `wipro`, `capgemini`, `cognizant`, `accenture`, `hcl`, `tech mahindra`, `l&t infotech`.

---

## 5. Duplicate Merging

The same event often arrives in several mails ("Reminder: …", "Re: …", "Updated: …"). Before scoring, events with the same type, the same normalised company (or cleaned title) and the same date are merged into one, keeping the most complete extraction.

## 6. Lexicographical Tie-Breaking

To guarantee mathematical determinism, when two events have near-identical priority scores, ties are resolved using a 5-tier lexicographical comparator:

```python
scored.sort(
    key=lambda s: (
        -s.priority_score,                                 # 1. Highest score first
        s.days_until if s.days_until is not None else 999, # 2. Soonest deadline first
        -_get_weight(s.eventType),                         # 3. Highest event weight
        _time_key(s.time),                                 # 4. Earlier time of day
        s.title,                                           # 5. Alphabetical tie-break
    )
)
```

---

## 7. Daily Action Plan Generation

Ranked events feed directly into `ReqruitIQ/backend/services/planner_service.py` to create an actionable study schedule:

1. **Focus Verdict**: Summarizes the primary mission of the day (e.g., *"Urgent: Google Technical Screen in 24 hours"*).
2. **Hourly Breakdown Blocks**:
   - Allocates **2 to 3 hours** to the #1 priority milestone.
   - Allocates **1 to 2 hours** to foundational problem solving (DSA / LeetCode).
3. **Explicit Skip List (`skip_today`)**:
   - Instructs the candidate which non-urgent assignments or quizzes to intentionally defer so they do not succumb to multitasking fatigue.
4. **Time budget**: the plan fills only the hours still available today — `DAILY_STUDY_BUDGET_HOURS` (default 8) minus hours already logged via `/log-study`.
5. **Guard-rails (LLM and fallback alike)**: an event due today/tomorrow — or a weight ≥ 6 event due within 2 days — is never placed in `skip_today`, and an over-booked LLM plan is scaled down to the available hours.

---

## 8. Concrete Calculation Examples

### Example 1: Google Placement Drive Tomorrow
* **Event Type**: `placement_drive` ($\text{weight} = 10$)
* **Date**: Tomorrow ($\text{days\_until} = 1 \implies \text{urgency} = 1.0$)
* **Candidate Profile**: 0 hours studied today, Google is in `targetCompanies`.
* **Calculation**:
  $$\text{Base Score} = 10 \times 1.0 = 10.0$$
  $$\text{Bonuses} = 3.0 \times 1.0\,(\text{no study}) + 1.0\,(\text{tomorrow}) + 3.0\,(\text{Tier 1}) + 2.0\,(\text{Target match}) = 9.0$$
  $$\mathbf{\text{Final Priority Score}} = 10.0 + 9.0 = \mathbf{19.00}$$
  *Rank: #1 Critical Focus*

---

### Example 2: College Semester Exam in 3 Days
* **Event Type**: `college_exam` ($\text{weight} = 6$)
* **Date**: 3 days away ($\text{urgency} = \frac{1}{3} \approx 0.3333$)
* **Candidate Profile**: 0 hours studied today.
* **Calculation**:
  $$\text{Base Score} = 6 \times 0.3333 = 2.00$$
  $$\text{Bonuses} = 3.0 \times 0.3333\,(\text{no study}) = 1.00$$
  $$\mathbf{\text{Final Priority Score}} = 2.00 + 1.00 = \mathbf{3.00}$$

---

### Example 3: Lab Assignment Due in 5 Days
* **Event Type**: `assignment` ($\text{weight} = 2$)
* **Date**: 5 days away ($\text{urgency} = \frac{1}{5} = 0.2$)
* **Candidate Profile**: 0 hours studied today.
* **Calculation**:
  $$\text{Base Score} = 2 \times 0.2 = 0.40$$
  $$\text{Bonuses} = 3.0 \times 0.2\,(\text{no study}) = 0.60$$
  $$\mathbf{\text{Final Priority Score}} = 0.40 + 0.60 = \mathbf{1.00}$$
  *Rank: Placed on the `skip_today` list to protect time for Google prep.*

---

## 9. Frontend Integration

`PriorityListView.tsx` (Dashboard → **Priority List**) calls `GET /generate-plan` and renders the result in its existing components:
* **Priority Calendar**: indicator dots on every ranked event's date; *Next Milestone* jumps to the #1 priority; header shows when the ranking was computed and re-ranks on click.
* **Milestones for {date}**: that day's events with rank, score, countdown, company tier and the score breakdown; *Launch* opens the matching module. For today, the plan's focus verdict is shown in the header.
* **Upcoming Milestones**: every ranked event in priority order (undated ones marked *Date TBC*), deferred items tagged.
* **Today's Action Plan** (the scrolling card row): each hourly block with hours, the matching event's score and due label; skip list, past deadlines and engine warnings underneath.
