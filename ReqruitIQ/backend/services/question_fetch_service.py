"""
Fetches REAL interview questions from the web for the mock-interview rounds.

Round 2 — Aptitude (MCQs)
    1. Google search for "<company> <role> aptitude / placement questions".
    2. IndiaBix result pages are parsed deterministically (question, options,
       official answer, explanation, per-question permalink).
    3. Other result pages: Groq may only *extract* MCQs whose question text and
       answer appear on that page; each extraction is verified against the
       page text before it is kept (nothing is invented).
    4. Topped up with role-relevant IndiaBix sections (e.g. OS / DBMS /
       Networking for backend roles, AI / probability for ML roles).

Round 3 — DSA (coding)
    1. Google search for "<company> <role> coding interview questions leetcode";
       LeetCode problem links are collected from the results and from the
       pages they point to (GfG / blogs / interview-experience posts).
    2. Topped up with LeetCode problems from role-relevant topic tags.
    3. Every candidate is pulled from LeetCode's public GraphQL API (statement,
       examples, signatures, starter code) and kept only if the sandbox can
       grade it: free problem, function-style signature with supported types,
       a unique answer and parseable example outputs.
    4. Hidden tests: Groq writes a reference solution + extra inputs; the
       reference is executed in the sandbox and only accepted if it reproduces
       every official example output. Its outputs on the extra inputs become
       hidden tests. If that fails, only the official examples are used.

Search backends, in order (first that returns results wins):
    • Google Programmable Search JSON API  — GOOGLE_CSE_API_KEY + GOOGLE_CSE_ID
    • SerpAPI (Google engine)              — SERPAPI_KEY
    • DuckDuckGo / Bing HTML (best effort, may be rate-limited)

Results are cached in data/question_bank/ (7 days) — see scripts/fetch_questions.py.
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import os
import random
import re
import time
from typing import Any, Optional
from urllib.parse import parse_qs, quote_plus, unquote, urlparse

import httpx
from bs4 import BeautifulSoup

from services import function_driver as fd
from services.dsa_problems import BANK_DIR, register_problem

GOOGLE_CSE_API_KEY = os.getenv("GOOGLE_CSE_API_KEY", "")
GOOGLE_CSE_ID = os.getenv("GOOGLE_CSE_ID", "")
SERPAPI_KEY = os.getenv("SERPAPI_KEY", "")

CACHE_TTL_S = 7 * 24 * 3600
LEETCODE_GQL = "https://leetcode.com/graphql"
UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
HEADERS = {"User-Agent": UA, "Accept-Language": "en-US,en;q=0.9",
           "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"}

log = print  # keep consistent with scraper.py style


# ─────────────────────────────────────────────────────────────────────────────
# Role profiles → which topics are relevant
# ─────────────────────────────────────────────────────────────────────────────

IB = "https://www.indiabix.com"
QUANT_TOPICS = [
    ("Quantitative Aptitude · Probability", f"{IB}/aptitude/probability/"),
    ("Quantitative Aptitude · Time & Work", f"{IB}/aptitude/time-and-work/"),
    ("Quantitative Aptitude · Percentage", f"{IB}/aptitude/percentage/"),
    ("Quantitative Aptitude · Permutation & Combination", f"{IB}/aptitude/permutation-and-combination/"),
    ("Quantitative Aptitude · Problems on Trains", f"{IB}/aptitude/problems-on-trains/"),
    ("Quantitative Aptitude · Profit & Loss", f"{IB}/aptitude/profit-and-loss/"),
    ("Logical Reasoning · Number Series", f"{IB}/logical-reasoning/number-series/"),
    ("Data Interpretation · Table Charts", f"{IB}/data-interpretation/table-charts/"),
]
TECH_TOPICS: dict[str, list[tuple[str, str]]] = {
    "os": [("CS Fundamentals · Operating Systems", f"{IB}/computer-science/operating-systems-concepts/")],
    "dbms": [("DBMS · SQL", f"{IB}/database/introduction-to-sql/"),
             ("DBMS · Advanced SQL", f"{IB}/database/advanced-sql/"),
             ("DBMS · Normalization", f"{IB}/database/database-design-using-normalization/"),
             ("DBMS · Distributed Databases", f"{IB}/database/distributed-databases/")],
    "net": [("Networking · TCP/IP", f"{IB}/networking/tcp-ip/"),
            ("Networking · Subnetting", f"{IB}/networking/subnetting/")],
    "oop": [("OOP · Concepts", f"{IB}/cpp-programming/oops-concepts/"),
            ("OOP · Objects & Classes", f"{IB}/cpp-programming/objects-and-classes/")],
    "ai": [("ML / AI · Artificial Intelligence", f"{IB}/computer-science/artificial-intelligence/")],
    "linux": [("Infrastructure · Linux", f"{IB}/computer-science/linux/"),
              ("Infrastructure · UNIX", f"{IB}/computer-science/unix/")],
    "java": [("Java · Threads", f"{IB}/java-programming/threads/"),
             ("Java · Collections", f"{IB}/java-programming/objects-and-collections/"),
             ("Java · Exceptions", f"{IB}/java-programming/exceptions/")],
    "python": [("Python · Data Types", f"{IB}/python-programming/data-types/"),
               ("Python · Dictionaries", f"{IB}/python-programming/dictionaries/"),
               ("Python · Generators", f"{IB}/python-programming/generators/"),
               ("Python · Decorators", f"{IB}/python-programming/decorators/"),
               ("Python · Tricky Questions", f"{IB}/python-programming/tricky-questions/")],
}
LANG_HINTS = {"python": ("python", "django", "flask", "pandas", "pytorch"), "java": (" java ", "spring", "jvm", "kotlin")}

PROFILES = [
    # (keywords, label, tech topics, quant bias, leetcode tags)
    (("machine learning", " ml", "ml ", "ai ", " ai", "data scien", "deep learning", "llm"), "ML / AI",
     ["python", "ai", "dbms"], ["Probability", "Permutation", "Table Charts"],
     ["array", "hash-table", "heap-priority-queue", "matrix", "math", "sorting", "prefix-sum"]),
    (("data engineer", "analyst", "analytics", "sql"), "Data",
     ["dbms", "python", "os"], ["Table Charts", "Percentage", "Probability"],
     ["array", "hash-table", "sorting", "string", "prefix-sum", "heap-priority-queue"]),
    (("frontend", "front-end", "front end", "ui ", "react", "web"), "Frontend",
     ["net", "oop", "dbms"], ["Number Series", "Percentage", "Time & Work"],
     ["string", "stack", "hash-table", "two-pointers", "array", "sliding-window"]),
    (("devops", "sre", "site reliability", "cloud", "infrastructure", "platform"), "Infrastructure",
     ["linux", "net", "os"], ["Probability", "Time & Work", "Table Charts"],
     ["graph", "hash-table", "heap-priority-queue", "sliding-window", "binary-search", "union-find"]),
    (("distributed", "system", "staff", "principal", "backend", "back-end", "architect"), "Backend / Systems",
     ["os", "dbms", "net"], ["Probability", "Time & Work", "Number Series"],
     ["graph", "heap-priority-queue", "hash-table", "sliding-window", "binary-search", "union-find", "dynamic-programming"]),
    (("android", "ios", "mobile"), "Mobile",
     ["oop", "java", "os"], ["Percentage", "Number Series", "Time & Work"],
     ["array", "string", "hash-table", "two-pointers", "stack", "binary-search"]),
]
DEFAULT_PROFILE = ("Software Engineering", ["os", "dbms", "oop", "net"], ["Probability", "Time & Work", "Number Series"],
                   ["array", "hash-table", "two-pointers", "binary-search", "dynamic-programming", "graph", "sliding-window", "string"])


def role_profile(role: str, jd_text: str = "") -> dict:
    text = f" {role.lower()} "
    jd = f" {jd_text.lower()[:6000]} "
    def hits(keys: tuple, hay: str) -> int:
        return sum(len(re.findall(r"\b" + re.escape(k.strip()) + r"\b", hay)) for k in keys)

    match = next((p for p in PROFILES if hits(p[0], text)), None) \
        or next((p for p in PROFILES if hits(p[0], jd) >= 2), None)
    label, tech, quant, tags = match[1:] if match else DEFAULT_PROFILE
    tech = list(tech)
    # Language-specific MCQs when the role / JD names a language.
    for lang, hints in LANG_HINTS.items():
        if lang not in tech and (hits(hints, text) or hits(hints, jd)):
            tech.insert(0, lang)
    return {"label": label, "tech": tech[:4], "quant": quant, "tags": tags}


# ─────────────────────────────────────────────────────────────────────────────
# Web search (Google first)
# ─────────────────────────────────────────────────────────────────────────────

async def _google_cse(client: httpx.AsyncClient, query: str, num: int) -> list[dict]:
    if not (GOOGLE_CSE_API_KEY and GOOGLE_CSE_ID):
        return []
    r = await client.get("https://www.googleapis.com/customsearch/v1",
                         params={"key": GOOGLE_CSE_API_KEY, "cx": GOOGLE_CSE_ID, "q": query, "num": min(num, 10)})
    if r.status_code != 200:
        log(f"[questions] Google CSE {r.status_code}: {r.text[:200]}")
        return []
    return [{"title": i.get("title", ""), "url": i.get("link", ""), "snippet": i.get("snippet", ""), "engine": "google"}
            for i in r.json().get("items", [])]


async def _serpapi(client: httpx.AsyncClient, query: str, num: int) -> list[dict]:
    if not SERPAPI_KEY:
        return []
    r = await client.get("https://serpapi.com/search.json",
                         params={"engine": "google", "q": query, "num": num, "api_key": SERPAPI_KEY, "hl": "en"})
    if r.status_code != 200:
        log(f"[questions] SerpAPI {r.status_code}: {r.text[:200]}")
        return []
    return [{"title": i.get("title", ""), "url": i.get("link", ""), "snippet": i.get("snippet", ""), "engine": "google"}
            for i in r.json().get("organic_results", [])]


def _ddg_url(href: str) -> str:
    if href.startswith("//duckduckgo.com/l/") or "uddg=" in href:
        q = parse_qs(urlparse(href if href.startswith("http") else "https:" + href).query)
        return unquote(q.get("uddg", [href])[0])
    return href


async def _duckduckgo(client: httpx.AsyncClient, query: str, num: int) -> list[dict]:
    r = await client.post("https://html.duckduckgo.com/html/", data={"q": query, "kl": "us-en"}, headers=HEADERS)
    if r.status_code != 200:
        return []
    soup = BeautifulSoup(r.text, "html.parser")
    out = []
    for res in soup.select(".result"):
        a = res.select_one("a.result__a")
        if not a or not a.get("href"):
            continue
        snip = res.select_one(".result__snippet")
        out.append({"title": a.get_text(" ", strip=True), "url": _ddg_url(a["href"]),
                    "snippet": snip.get_text(" ", strip=True) if snip else "", "engine": "duckduckgo"})
    return out[:num]


def _bing_url(href: str) -> str:
    """Bing wraps results as bing.com/ck/a?...&u=a1<base64url(target)>."""
    if "bing.com/ck/a" not in href:
        return href
    import base64
    u = parse_qs(urlparse(href).query).get("u", [""])[0]
    if u.startswith("a1"):
        try:
            b = u[2:]
            return base64.urlsafe_b64decode(b + "=" * (-len(b) % 4)).decode("utf-8", "replace")
        except Exception:  # noqa: BLE001
            return ""
    return ""


async def _bing(client: httpx.AsyncClient, query: str, num: int) -> list[dict]:
    r = await client.get(f"https://www.bing.com/search?q={quote_plus(query)}&count={num}&setlang=en", headers=HEADERS)
    if r.status_code != 200:
        return []
    soup = BeautifulSoup(r.text, "html.parser")
    out = []
    for li in soup.select("li.b_algo"):
        a = li.select_one("h2 a")
        if not a or not a.get("href", "").startswith("http"):
            continue
        p = li.select_one(".b_caption p, p")
        url = _bing_url(a["href"])
        if url.startswith("http"):
            out.append({"title": a.get_text(" ", strip=True), "url": url,
                        "snippet": p.get_text(" ", strip=True) if p else "", "engine": "bing"})
    return out[:num]


def search_backends() -> list[str]:
    names = []
    if GOOGLE_CSE_API_KEY and GOOGLE_CSE_ID:
        names.append("google-cse")
    if SERPAPI_KEY:
        names.append("serpapi-google")
    return names + ["duckduckgo", "bing"]


RELEVANT_RE = re.compile(r"interview|question|leetcode|aptitude|placement|coding|dsa|mcq|assessment|\boa\b", re.I)


async def search_web(client: httpx.AsyncClient, query: str, num: int = 10) -> list[dict]:
    for backend in (_google_cse, _serpapi, _duckduckgo, _bing):
        try:
            results = await backend(client, query, num)
        except Exception as e:  # noqa: BLE001
            log(f"[questions] search via {backend.__name__} failed: {e}")
            results = []
        # Scraped engines sometimes return generic pages (e.g. the company homepage) — drop off-topic hits.
        results = [r for r in results if r.get("url", "").startswith("http")
                   and RELEVANT_RE.search(f"{r['title']} {r.get('snippet', '')} {r['url']}")]
        if results:
            log(f"[questions] {backend.__name__}: {len(results)} results for {query!r}")
            return results
    log(f"[questions] no search results for {query!r}")
    return []


async def fetch_html(client: httpx.AsyncClient, url: str, max_bytes: int = 1_500_000) -> str:
    try:
        r = await client.get(url, headers=HEADERS)
        if r.status_code != 200 or "html" not in r.headers.get("content-type", "html"):
            return ""
        return r.text[:max_bytes]
    except Exception as e:  # noqa: BLE001
        log(f"[questions] fetch failed {url}: {e}")
        return ""


# ─────────────────────────────────────────────────────────────────────────────
# Round 2 — Aptitude
# ─────────────────────────────────────────────────────────────────────────────

def _ib_text(node) -> str:
    """IndiaBix renders fractions as small tables (numerator row / denominator row)."""
    for tbl in node.select("table.ga-tbl-answer"):
        num = [td.get_text(" ", strip=True) for td in tbl.select(".ga-td-divident")]
        den = [td.get_text(" ", strip=True) for td in tbl.select(".ga-td-divisor")]
        if len(num) == 1 and len(den) == 1:
            tbl.replace_with(f"{num[0]}/{den[0]}")
        else:
            tbl.replace_with(tbl.get_text(" ", strip=True))
    for sup in node.select("sup"):
        sup.replace_with("^" + sup.get_text(strip=True))
    for img in node.select("img"):
        img.decompose()
    return re.sub(r"\s+", " ", node.get_text(" ", strip=True)).strip()


def parse_indiabix(html: str, page_url: str, category: str) -> list[dict]:
    soup = BeautifulSoup(html, "html.parser")
    out = []
    for box in soup.select(".bix-div-container"):
        q_el = box.select_one(".bix-td-qtxt")
        ans_el = box.select_one("input.jq-hdnakq")
        if not q_el or not ans_el or not ans_el.get("value"):
            continue
        question = _ib_text(q_el)
        options = []
        for val in box.select(".bix-td-option-val"):
            m = re.search(r"tdOptionDt_([A-E])_", val.get("id", ""))
            if m:
                options.append({"key": m.group(1), "text": _ib_text(val)})
        if len(options) < 2 or len(question) < 25 or any(not o["text"] for o in options):
            continue
        if box.select_one(".bix-td-qtxt img") or "following figure" in question.lower():
            continue  # image-based questions can't be shown faithfully
        correct = ans_el["value"].strip().upper()
        if correct not in {o["key"] for o in options}:
            continue
        expl_el = box.select_one(".bix-ans-description")
        explanation = _ib_text(expl_el) if expl_el else ""
        qid = re.search(r"hdnAnswer_(\d+)", ans_el.get("id", ""))
        permalink = page_url.rstrip("/").rsplit("/", 1)[0] if re.search(r"/\d{6}/?$", page_url) else page_url.rstrip("/")
        permalink = f"{permalink}/discussion-{qid.group(1)}" if qid else page_url
        out.append({
            "id": f"ib-{qid.group(1) if qid else hashlib.md5(question.encode()).hexdigest()[:8]}",
            "category": category,
            "question": question,
            "options": options,
            "correctKey": correct,
            "explanation": explanation or "See the source page for the worked solution.",
            "source": {"site": "IndiaBix", "url": permalink, "title": f"IndiaBix — {category}"},
        })
    return out


def _indiabix_subpages(html: str, topic_url: str) -> list[str]:
    base = topic_url.rstrip("/")
    links = set(re.findall(re.escape(base) + r"/\d{6}/?", html))
    return sorted(links)


async def _indiabix_topic(client: httpx.AsyncClient, category: str, url: str, rng: random.Random) -> list[dict]:
    html = await fetch_html(client, url)
    if not html:
        return []
    pages = _indiabix_subpages(html, url)
    if pages and rng.random() < 0.7:  # vary the page so repeat sessions see different questions
        sub = rng.choice(pages)
        sub_html = await fetch_html(client, sub)
        if sub_html:
            qs = parse_indiabix(sub_html, sub, category)
            if qs:
                return qs
    return parse_indiabix(html, url, category)


def _norm(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", (s or "").lower()).strip()


async def _extract_mcqs_from_page(page: dict, text: str, company: str, role: str) -> list[dict]:
    """Groq is only allowed to COPY MCQs that are on the page; each one is verified against the text."""
    from interviewer import _safe_json_call

    prompt = f"""Below is text scraped from a web page ({page['url']}) about {company} {role} aptitude / placement tests.

Extract up to 4 multiple-choice aptitude or technical questions that appear VERBATIM in the text AND whose correct answer is stated in the text.
Rules:
- Copy the question and options exactly as written (fix only whitespace).
- Do NOT invent, rephrase or solve questions yourself. If none qualify, return an empty list.
- "answer_evidence" must be a short exact quote from the text that states the answer.

Return JSON: {{"questions": [{{"question": "...", "options": ["...", "..."], "correct_index": 0, "answer_evidence": "...", "explanation": "...", "topic": "..."}}]}}

TEXT:
{text[:9000]}"""
    try:
        data = await _safe_json_call([{"role": "system", "content": prompt},
                                      {"role": "user", "content": "Extract now."}], max_tokens=1800, temperature=0.0)
    except Exception as e:  # noqa: BLE001
        log(f"[questions] MCQ extraction failed for {page['url']}: {e}")
        return []
    norm_text = _norm(text)
    out = []
    for i, q in enumerate(data.get("questions") or []):
        try:
            question = str(q["question"]).strip()
            options = [str(o).strip() for o in q["options"]][:5]
            ci = int(q["correct_index"])
        except (KeyError, TypeError, ValueError):
            continue
        if len(options) < 2 or not 0 <= ci < len(options) or len(question) < 15:
            continue
        # Verification: question, every option and the answer evidence must be on the page.
        if _norm(question)[:80] not in norm_text:
            continue
        if any(_norm(o) and _norm(o) not in norm_text for o in options):
            continue
        evidence = _norm(str(q.get("answer_evidence", "")))
        if not evidence or evidence not in norm_text:
            continue
        keys = "ABCDE"
        out.append({
            "id": f"web-{hashlib.md5((page['url'] + question).encode()).hexdigest()[:10]}",
            "category": f"{company} · {str(q.get('topic') or 'Aptitude').strip()[:40]}",
            "question": question,
            "options": [{"key": keys[j], "text": o} for j, o in enumerate(options)],
            "correctKey": keys[ci],
            "explanation": str(q.get("explanation") or f"Answer as given on the source: {q.get('answer_evidence')}")[:600],
            "source": {"site": urlparse(page["url"]).netloc.replace("www.", ""), "url": page["url"], "title": page.get("title") or page["url"]},
        })
    return out


def _page_text(html: str) -> str:
    soup = BeautifulSoup(html, "html.parser")
    for tag in soup(["script", "style", "nav", "header", "footer", "aside", "form", "noscript"]):
        tag.decompose()
    return re.sub(r"\n{2,}", "\n", soup.get_text("\n", strip=True))


async def fetch_aptitude_questions(company: str, role: str, jd_text: str = "", count: int = 12, seed: Optional[int] = None) -> dict:
    rng = random.Random(seed)
    prof = role_profile(role, jd_text)
    queries = [
        f"{company} {role} aptitude test questions with answers",
        f"{company} placement paper aptitude questions indiabix",
    ]
    async with httpx.AsyncClient(timeout=12, follow_redirects=True) as client:
        searches = await asyncio.gather(*(search_web(client, q, 10) for q in queries))
        results = [r for rs in searches for r in rs]
        engine = next((r["engine"] for r in results), "none")

        company_qs: list[dict] = []
        # 1) IndiaBix pages that the search surfaced → deterministic parse.
        ib_hits = [r for r in results if "indiabix.com" in r["url"]][:3]
        for r in ib_hits:
            html = await fetch_html(client, r["url"])
            for q in parse_indiabix(html, r["url"], f"{company} · Placement Aptitude") if html else []:
                q["source"]["found_via"] = engine
                company_qs.append(q)
        # 2) Other result pages → verified extraction.
        others = [r for r in results if "indiabix.com" not in r["url"]
                  and not re.search(r"(youtube|glassdoor|linkedin|quora|facebook|instagram)\.", r["url"])]
        seen_urls: set[str] = set()
        others = [r for r in others if not (r["url"] in seen_urls or seen_urls.add(r["url"]))][:3]
        pages = await asyncio.gather(*(fetch_html(client, r["url"]) for r in others))
        extracted = await asyncio.gather(*(
            _extract_mcqs_from_page(r, _page_text(h), company, role) for r, h in zip(others, pages) if h
        ))
        for qs in extracted:
            for q in qs:
                q["source"]["found_via"] = engine
                company_qs.append(q)

        # 3) Role-relevant topic banks.
        tech = [rng.choice(TECH_TOPICS[t]) for t in prof["tech"] if t in TECH_TOPICS]
        quant = [t for t in QUANT_TOPICS if any(k in t[0] for k in prof["quant"])] or QUANT_TOPICS[:3]
        # Two extra quant/logic sections so a 12-question set never runs short (≈5 questions per section page).
        quant += rng.sample([t for t in QUANT_TOPICS if t not in quant], k=min(2, len(QUANT_TOPICS) - len(quant)))
        topic_lists = await asyncio.gather(*(_indiabix_topic(client, c, u, rng) for c, u in tech + quant))

    tech_pool = [q for lst in topic_lists[: len(tech)] for q in lst]
    quant_pool = [q for lst in topic_lists[len(tech):] for q in lst]
    for pool in (company_qs, tech_pool, quant_pool):
        rng.shuffle(pool)

    picked: list[dict] = []
    seen: set[str] = set()

    def take(pool: list[dict], n: int) -> None:
        for q in pool:
            if len(picked) >= count or n <= 0:
                return
            key = _norm(q["question"])[:120]
            if key in seen:
                continue
            seen.add(key)
            picked.append(q)
            n -= 1

    take(company_qs, max(2, count // 3))
    # Round-robin across topics so a single section can't dominate.
    by_topic: dict[str, list[dict]] = {}
    for q in tech_pool + quant_pool:
        by_topic.setdefault(q["category"], []).append(q)
    while len(picked) < count and any(by_topic.values()):
        for cat in list(by_topic):
            if by_topic[cat]:
                take([by_topic[cat].pop(0)], 1)
    take(company_qs, count)

    return {
        "round": "aptitude",
        "company": company,
        "role": role,
        "profile": prof["label"],
        "search_engine": engine,
        "search_queries": queries,
        "questions": picked,
        "count": len(picked),
        "fetched_at": int(time.time()),
    }


# ─────────────────────────────────────────────────────────────────────────────
# Round 3 — DSA (LeetCode)
# ─────────────────────────────────────────────────────────────────────────────

SLUG_RE = re.compile(r"leetcode\.com/problems/([a-z0-9]+(?:-[a-z0-9]+)*)")
MULTI_ANSWER_RE = re.compile(r"(return any of them|any valid|multiple (valid )?(answers|solutions)|return any one|"
                             r"if there are multiple|any of the possible|any such)", re.I)
ANY_ORDER_RE = re.compile(r"in any order", re.I)
LC_LANGS = {"python3": "python", "javascript": "javascript", "typescript": "typescript", "java": "java", "cpp": "cpp", "golang": "go"}

Q_QUERY = """query q($slug: String!) { question(titleSlug: $slug) {
  questionFrontendId title titleSlug difficulty isPaidOnly content exampleTestcases metaData
  codeSnippets { langSlug code } topicTags { name slug } } }"""
LIST_QUERY = """query l($skip: Int!, $limit: Int!, $filters: QuestionListFilterInput) {
  problemsetQuestionList: questionList(categorySlug: "", limit: $limit, skip: $skip, filters: $filters) {
    total: totalNum questions: data { titleSlug difficulty isPaidOnly } } }"""


async def _lc(client: httpx.AsyncClient, query: str, variables: dict) -> dict:
    r = await client.post(LEETCODE_GQL, json={"query": query, "variables": variables},
                          headers={"Content-Type": "application/json", "Referer": "https://leetcode.com/problemset/", "User-Agent": UA})
    r.raise_for_status()
    return r.json().get("data") or {}


async def _search_slugs(client: httpx.AsyncClient, company: str, role: str) -> tuple[list[tuple[str, dict]], str]:
    """→ [(slug, {"url": page that referenced it, "title": ...})], engine"""
    queries = [f"{company} {role} coding interview questions leetcode",
               f"{company} interview coding question site:leetcode.com/problems",
               f"{company} {role} DSA interview questions asked"]
    searches = await asyncio.gather(*(search_web(client, q, 10) for q in queries))
    results = [r for rs in searches for r in rs]
    engine = next((r["engine"] for r in results), "none")
    found: dict[str, dict] = {}
    for r in results:
        for slug in SLUG_RE.findall(r["url"] + " " + r.get("snippet", "")):
            found.setdefault(slug, {"url": r["url"], "title": r["title"]})
    pages = [r for r in results if "leetcode.com/problems/" not in r["url"]
             and not re.search(r"(youtube|linkedin|facebook|instagram)\.", r["url"])][:4]
    htmls = await asyncio.gather(*(fetch_html(client, r["url"]) for r in pages))
    for r, html in zip(pages, htmls):
        for slug in SLUG_RE.findall(html or ""):
            found.setdefault(slug, {"url": r["url"], "title": r["title"]})
    found.pop("problemset", None)
    return list(found.items()), engine


COMPANY_REPO = "liquidslr/leetcode-company-wise-problems"
COMPANY_FILES = ["3. Six Months.csv", "2. Three Months.csv", "5. All.csv"]


def _canon_tag(t: str) -> str:
    return re.sub(r"[^a-z0-9]", "", t.lower())


async def _company_dirs(client: httpx.AsyncClient) -> list[str]:
    path = os.path.join(BANK_DIR, "company_dirs.json")
    try:
        with open(path) as f:
            cached = json.load(f)
        if time.time() - cached["at"] < 30 * 24 * 3600:
            return cached["dirs"]
    except (OSError, ValueError, KeyError):
        pass
    r = await client.get(f"https://api.github.com/repos/{COMPANY_REPO}/contents/", headers={"User-Agent": UA})
    r.raise_for_status()
    dirs = [e["name"] for e in r.json() if e.get("type") == "dir"]
    os.makedirs(BANK_DIR, exist_ok=True)
    with open(path, "w") as f:
        json.dump({"at": time.time(), "dirs": dirs}, f)
    return dirs


async def _company_slugs(client: httpx.AsyncClient, company: str, tags: list[str], rng: random.Random) -> list[tuple[str, dict]]:
    """Real company-tagged LeetCode problems (frequency-ranked), biased towards the role's topics."""
    import csv
    import io

    try:
        dirs = await _company_dirs(client)
    except Exception as e:  # noqa: BLE001
        log(f"[questions] company list index unavailable: {e}")
        return []
    key = _canon_tag(company)
    folder = next((d for d in dirs if _canon_tag(d) == key), None) \
        or next((d for d in dirs if key and (_canon_tag(d).startswith(key) or key.startswith(_canon_tag(d)))), None)
    if not folder:
        return []
    rows, period = [], ""
    for fname in COMPANY_FILES:
        url = f"https://raw.githubusercontent.com/{COMPANY_REPO}/main/{quote_plus(folder).replace('+', '%20')}/{fname.replace(' ', '%20')}"
        try:
            r = await client.get(url, headers={"User-Agent": UA})
            if r.status_code == 200 and r.text.strip():
                rows = list(csv.DictReader(io.StringIO(r.text)))
                period = fname.split(". ", 1)[1].removesuffix(".csv").lower()
                if len(rows) >= 15:
                    break
        except Exception as e:  # noqa: BLE001
            log(f"[questions] company list {fname} failed: {e}")
    want = {_canon_tag(t) for t in tags}
    scored = []
    for row in rows:
        m = SLUG_RE.search(row.get("Link", ""))
        if not m:
            continue
        try:
            freq = float(row.get("Frequency") or 0)
        except ValueError:
            freq = 0.0
        topics = {_canon_tag(t) for t in (row.get("Topics") or "").split(",")}
        overlap = len(topics & want)
        score = (freq + 5) * (1 + 0.6 * overlap) * rng.uniform(0.6, 1.4)
        scored.append((score, m.group(1), freq))
    scored.sort(reverse=True)
    html_url = f"https://github.com/{COMPANY_REPO}/tree/main/{quote_plus(folder).replace('+', '%20')}"
    return [(slug, {"company_list": True, "url": html_url, "freq": freq, "period": period, "company": folder})
            for _, slug, freq in scored[:40]]


async def _tag_slugs(client: httpx.AsyncClient, tags: list[str], rng: random.Random) -> list[str]:
    async def one(tag: str, diff: str) -> list[str]:
        try:
            data = await _lc(client, LIST_QUERY, {"skip": rng.randrange(0, 60), "limit": 20,
                                                   "filters": {"tags": [tag], "difficulty": diff}})
            return [q["titleSlug"] for q in data["problemsetQuestionList"]["questions"] if not q["isPaidOnly"]]
        except Exception as e:  # noqa: BLE001
            log(f"[questions] LeetCode tag list {tag}/{diff} failed: {e}")
            return []

    chosen = rng.sample(tags, min(3, len(tags)))
    lists = await asyncio.gather(*(one(t, d) for t in chosen for d in ("EASY", "MEDIUM", "MEDIUM", "HARD")))
    slugs = [s for lst in lists for s in lst]
    rng.shuffle(slugs)
    return slugs


def _statement(html: str) -> tuple[str, list[str]]:
    soup = BeautifulSoup(html, "html.parser")
    for sup in soup.select("sup"):
        sup.replace_with("^" + sup.get_text(strip=True))
    for img in soup.select("img"):
        img.replace_with("[figure]")
    for li in soup.select("li"):
        li.insert_before("• ")
    text = soup.get_text("\n")
    text = re.sub(r"[ \t\xa0]+", " ", text)
    text = re.sub(r"\n\s*\n+", "\n\n", text).strip()
    outputs = re.findall(r"Output:\s*(.+)", text)
    return text, [o.strip() for o in outputs]


def _parse_value(s: str) -> tuple[bool, Any]:
    try:
        return True, json.loads(s)
    except (ValueError, TypeError):
        return False, None


def _shape_ok(t: str, v: Any) -> bool:
    base, depth, _ = fd.parse_type(t)

    def ok(x: Any, d: int) -> bool:
        if d:
            return isinstance(x, list) and all(ok(e, d - 1) for e in x)
        if base in ("integer", "long"):
            return isinstance(x, int) and not isinstance(x, bool)
        if base == "double":
            return isinstance(x, (int, float)) and not isinstance(x, bool)
        if base == "boolean":
            return isinstance(x, bool)
        if base == "character":
            return isinstance(x, str) and len(x) == 1
        return isinstance(x, str)

    return ok(v, depth)


async def _load_problem(client: httpx.AsyncClient, slug: str) -> Optional[dict]:
    try:
        q = (await _lc(client, Q_QUERY, {"slug": slug})).get("question")
    except Exception as e:  # noqa: BLE001
        log(f"[questions] LeetCode fetch {slug} failed: {e}")
        return None
    if not q or q.get("isPaidOnly") or not q.get("content") or not q.get("metaData"):
        return None
    try:
        meta = json.loads(q["metaData"])
    except ValueError:
        return None
    if "name" not in meta or "params" not in meta or meta.get("systemdesign") or meta.get("manual"):
        return None
    params = [{"name": p["name"], "type": p["type"]} for p in meta["params"]]
    ret = (meta.get("return") or {}).get("type", "void")
    types = [p["type"] for p in params] + [ret]
    if ret == "void" or not params or not all(fd.is_supported_type(t) for t in types):
        return None
    statement, outputs = _statement(q["content"])
    if MULTI_ANSWER_RE.search(statement):
        return None
    lines = [ln for ln in (q.get("exampleTestcases") or "").split("\n")]
    n = len(params)
    if not lines or len(lines) % n:
        return None
    inputs = [lines[i:i + n] for i in range(0, len(lines), n)]
    if len(outputs) < len(inputs):
        return None
    cases = []
    for i, (inp, out) in enumerate(zip(inputs, outputs), start=1):
        parsed = [_parse_value(s) for s in inp]
        ok_out, expected = _parse_value(out)
        if not ok_out or not all(ok for ok, _ in parsed):
            return None
        args = [v for _, v in parsed]
        if not all(_shape_ok(p["type"], a) for p, a in zip(params, args)) or not _shape_ok(ret, expected):
            return None
        desc = ", ".join(f"{p['name']} = {fd.short(a, 70)}" for p, a in zip(params, args)) + f" → {fd.short(expected, 70)}"
        cases.append({"id": i, "name": f"Example {i}", "visible": True, "description": desc, "args": args, "expected": expected})
    langs = fd.supported_languages(types)
    starter = {LC_LANGS[s["langSlug"]]: s["code"] for s in q.get("codeSnippets") or [] if s["langSlug"] in LC_LANGS}
    langs = [lang for lang in langs if lang in starter]
    if "python" not in langs:
        return None
    url = f"https://leetcode.com/problems/{q['titleSlug']}/"
    return {
        "id": f"lc-{q['titleSlug']}",
        "kind": "function",
        "title": q["title"],
        "tag": f"LeetCode {q['questionFrontendId']} · {q['difficulty']}",
        "difficulty": q["difficulty"],
        "topics": [t["name"] for t in q.get("topicTags") or []],
        "statement": statement,
        "func_name": meta["name"],
        "params": params,
        "return_type": ret,
        "any_order": bool(ANY_ORDER_RE.search(statement)),
        "languages": langs,
        "starter": starter,
        "cases": cases,
        "perf": None,
        "time_target": "",
        "space_target": "",
        "source": {"site": "LeetCode", "url": url, "title": f"LeetCode {q['questionFrontendId']}. {q['title']}"},
    }


async def _add_hidden_tests(problem: dict, n: int = 6) -> None:
    """Groq reference + extra inputs; accepted only if the reference reproduces every official example."""
    from interviewer import _safe_json_call
    from services.code_sandbox_service import run_function_cases

    sig = ", ".join(f"{p['name']}: {p['type']}" for p in problem["params"]) + f" -> {problem['return_type']}"
    examples = [{"args": c["args"], "expected": c["expected"]} for c in problem["cases"]]
    prompt = f"""Problem: {problem['title']}
{problem['statement'][:5000]}

Signature (LeetCode types): {problem['func_name']}({sig})
Official examples: {json.dumps(examples)[:2000]}

1. Write a correct, efficient Python 3 reference: `class Solution` with method `{problem['func_name']}` (typing names are pre-imported).
2. Give {n} NEW test inputs that respect every constraint, covering edge cases (minimum sizes, duplicates, negatives / zeros if allowed, one input of 20-40 elements).
   Keep every input small: the whole "inputs" array must be under 2000 characters.
Each input is a JSON array of the positional arguments.

Return JSON: {{"reference": "<python code>", "inputs": [[arg1, arg2, ...], ...], "time_complexity": "O(...)", "space_complexity": "O(...)"}}"""
    try:
        data = await _safe_json_call([{"role": "system", "content": prompt},
                                      {"role": "user", "content": "Return the JSON now."}], max_tokens=4000, temperature=0.1)
        ref = str(data.get("reference") or "")
        inputs = [a for a in (data.get("inputs") or []) if isinstance(a, list) and len(a) == len(problem["params"])
                  and all(_shape_ok(p["type"], v) for p, v in zip(problem["params"], a))][:n]
        if not ref or not inputs:
            return
        base = len(problem["cases"])
        trial = [{"id": c["id"], "args": c["args"]} for c in problem["cases"]] + \
                [{"id": base + i + 1, "args": a} for i, a in enumerate(inputs)]
        results = await run_function_cases(problem, "python", ref, trial)
        for c in problem["cases"]:
            r = results.get(c["id"])
            if not r or not r["ok"] or not fd.compare_values(c["expected"], r["value"], problem["any_order"]):
                log(f"[questions] reference rejected for {problem['id']} (example {c['id']} mismatch)")
                return
        for i, a in enumerate(inputs):
            r = results.get(base + i + 1)
            if r and r["ok"] and _shape_ok(problem["return_type"], r["value"]):
                problem["cases"].append({"id": base + i + 1, "name": f"Hidden {i + 1}", "visible": False,
                                         "description": "hidden", "args": a, "expected": r["value"]})
        problem["time_target"] = str(data.get("time_complexity") or "")[:40]
        problem["space_target"] = str(data.get("space_complexity") or "")[:40]
    except Exception as e:  # noqa: BLE001
        log(f"[questions] hidden tests skipped for {problem['id']}: {e}")


async def fetch_dsa_problems(company: str, role: str, jd_text: str = "", count: int = 3,
                             seed: Optional[int] = None, hidden_tests: bool = True) -> dict:
    rng = random.Random(seed)
    prof = role_profile(role, jd_text)
    async with httpx.AsyncClient(timeout=15, follow_redirects=True) as client:
        (searched, engine), company_slugs, tag_slugs = await asyncio.gather(
            _search_slugs(client, company, role), _company_slugs(client, company, prof["tags"], rng),
            _tag_slugs(client, prof["tags"], rng))
        rng.shuffle(searched)
        # Priority: problems found via Google → company-tagged list → role topics.
        candidates: list[tuple[str, dict]] = list(searched) + company_slugs + [(s, {"role_topic": True}) for s in tag_slugs]

        want = {"Easy": 1, "Medium": max(1, count - 2), "Hard": 1} if count >= 3 else {"Medium": count}
        valid: list[dict] = []
        seen: set[str] = set()
        sem = asyncio.Semaphore(6)

        async def load(slug: str) -> Optional[dict]:
            async with sem:
                return await _load_problem(client, slug)

        def filled() -> bool:
            return all(sum(p["difficulty"] == d for p in valid) >= n for d, n in want.items())

        batch_size = 8
        for start in range(0, len(candidates), batch_size):
            batch = [(s, v) for s, v in candidates[start:start + batch_size] if s not in seen]
            seen.update(s for s, _ in batch)
            loaded = await asyncio.gather(*(load(s) for s, _ in batch))
            for (_, via), p in zip(batch, loaded):
                if not p:
                    continue
                if via.get("role_topic"):
                    p["source"]["found_via"] = {"kind": "role-topic", "detail": f"{prof['label']} topics: {', '.join(p['topics'][:3])}"}
                elif via.get("company_list"):
                    p["source"]["found_via"] = {"kind": "company-list", "url": via["url"], "period": via["period"],
                                                "frequency": via["freq"],
                                                "detail": f"Tagged {via['company']} on LeetCode ({via['period']}, frequency {via['freq']:.0f})"}
                else:
                    p["source"]["found_via"] = {"kind": "search", "engine": engine, "url": via["url"], "title": via["title"]}
                valid.append(p)
            if filled() and len(valid) >= count:
                break

    # Company-specific problems (search, then company tag list) are preferred within each difficulty bucket.
    rank = {"search": 0, "company-list": 1, "role-topic": 2}
    valid.sort(key=lambda p: rank.get(p["source"]["found_via"]["kind"], 3))
    chosen: list[dict] = []
    for d, n in want.items():
        chosen += [p for p in valid if p["difficulty"] == d][:n]
    chosen += [p for p in valid if p not in chosen][: count - len(chosen)]
    order = {"Easy": 0, "Medium": 1, "Hard": 2}
    chosen.sort(key=lambda p: order.get(p["difficulty"], 1))

    if hidden_tests:
        await asyncio.gather(*(_add_hidden_tests(p) for p in chosen))
    for p in chosen:
        register_problem(p)

    from services.dsa_problems import public_view
    return {
        "round": "dsa",
        "company": company,
        "role": role,
        "profile": prof["label"],
        "search_engine": engine,
        "problems": [public_view(p["id"]) for p in chosen],
        "count": len(chosen),
        "fetched_at": int(time.time()),
    }


# ─────────────────────────────────────────────────────────────────────────────
# Round 5 — Cultural fit (behavioral, STAR)
# ─────────────────────────────────────────────────────────────────────────────

BEHAVIORAL_REPO = "ashishps1/awesome-behavioral-interviews"
BEHAVIORAL_URL = f"https://raw.githubusercontent.com/{BEHAVIORAL_REPO}/main/README.md"
BEHAVIORAL_PAGE = f"https://github.com/{BEHAVIORAL_REPO}"

# Official culture / values pages (fetched live; the values are extracted from the page text).
COMPANY_VALUES_PAGES = {
    "amazon": "https://www.amazon.jobs/content/en/our-workplace/leadership-principles",
    "aws": "https://www.amazon.jobs/content/en/our-workplace/leadership-principles",
    "netflix": "https://jobs.netflix.com/culture",
    "stripe": "https://stripe.com/jobs/culture",
    "atlassian": "https://www.atlassian.com/company/values",
    "google": "https://about.google/philosophy/",
    "alphabet": "https://about.google/philosophy/",
    "microsoft": "https://www.microsoft.com/en-us/about/values",
    "airbnb": "https://careers.airbnb.com/",
    "apple": "https://www.apple.com/careers/us/",
    "salesforce": "https://www.salesforce.com/company/our-story/",
    "shopify": "https://www.shopify.com/careers",
    "flipkart": "https://www.flipkartcareers.com/",
}


def _strip_html(s: str) -> str:
    return re.sub(r"\s+", " ", BeautifulSoup(s, "html.parser").get_text(" ", strip=True)).strip()


async def _behavioral_bank(client: httpx.AsyncClient) -> list[dict]:
    """Real behavioral questions with STAR sample answers (GitHub, cached 30 days)."""
    path = os.path.join(BANK_DIR, "behavioral_bank.json")
    try:
        with open(path) as f:
            cached = json.load(f)
        if time.time() - cached["at"] < 30 * 24 * 3600 and cached["items"]:
            return cached["items"]
    except (OSError, ValueError, KeyError):
        pass
    r = await client.get(BEHAVIORAL_URL, headers={"User-Agent": UA})
    r.raise_for_status()
    items = []
    for q, body in re.findall(r"<summary><b>(.*?)</b></summary>(.*?)</details>", r.text, re.S):
        star = {}
        for part in ("Situation", "Task", "Action", "Result"):
            m = re.search(rf"<b>\s*{part}\s*:?\s*</b>(.*?)</li>", body, re.S)
            if m:
                star[part.lower()] = _strip_html(m.group(1)).lstrip(": ").strip()
        question = _strip_html(q)
        if len(star) == 4 and len(question) > 15:
            items.append({"question": question, "star": star})
    if items:
        os.makedirs(BANK_DIR, exist_ok=True)
        with open(path, "w") as f:
            json.dump({"at": time.time(), "items": items}, f)
    return items


async def _company_values(client: httpx.AsyncClient, company: str) -> dict:
    """→ {"values": [{"name", "description"}], "url": official page} — names verified against the page text."""
    from interviewer import _safe_json_call

    key = _canon_tag(company)
    url = next((u for k, u in COMPANY_VALUES_PAGES.items() if k == key or (len(key) > 3 and key.startswith(k))), None)
    if not url:
        # Google: the company's own culture/values page (must be on a domain containing the company name).
        results = await search_web(client, f"{company} company core values culture principles", 10)
        url = next((r["url"] for r in results if key and key[:6] in _canon_tag(urlparse(r["url"]).netloc)), None)
    if not url:
        return {"values": [], "url": None}
    html = await fetch_html(client, url, max_bytes=3_000_000)
    text = _page_text(html) if html else ""
    if len(text) < 200:
        return {"values": [], "url": url}
    prompt = f"""Below is text from {company}'s official page ({url}).
List the company's named core values / leadership principles / culture tenets exactly as named on the page (max 10).
Only include values that are explicitly named in the text AND describe how employees work or behave (culture,
working principles, leadership principles) — skip statements that are only about products, users' web access or business model.
"description" = one short sentence paraphrasing what the page says about it, phrased as expected employee behaviour.
Return JSON: {{"values": [{{"name": "...", "description": "..."}}]}}  (empty list if the page names none)

TEXT:
{text[:12000]}"""
    try:
        data = await _safe_json_call([{"role": "system", "content": prompt},
                                      {"role": "user", "content": "Extract now."}], max_tokens=1200, temperature=0.0)
    except Exception as e:  # noqa: BLE001
        log(f"[questions] values extraction failed for {company}: {e}")
        return {"values": [], "url": url}
    norm_text = _norm(text)
    values = []
    for v in data.get("values") or []:
        name = str(v.get("name") or "").strip()
        if name and _norm(name) and _norm(name) in norm_text and name.lower() not in {x["name"].lower() for x in values}:
            values.append({"name": name[:80], "description": str(v.get("description") or "")[:240]})
    return {"values": values[:10], "url": url}


async def _company_behavioral_from_search(client: httpx.AsyncClient, company: str, role: str) -> tuple[list[dict], str]:
    """Behavioral questions reported for this company, copied verbatim from search-result pages."""
    from interviewer import _safe_json_call

    results = await search_web(client, f"{company} {role} behavioral interview questions asked", 10)
    engine = next((r["engine"] for r in results), "none")
    pages = [r for r in results if not re.search(r"(youtube|linkedin|facebook|instagram|glassdoor)\.", r["url"])][:3]
    htmls = await asyncio.gather(*(fetch_html(client, r["url"]) for r in pages))
    out: list[dict] = []

    async def extract(page: dict, html: str) -> list[dict]:
        text = _page_text(html)
        if len(text) < 300:
            return []
        prompt = f"""Text from {page['url']} about {company} interviews.
Copy up to 5 BEHAVIORAL interview questions (past-experience questions like "Tell me about a time...") that appear verbatim in the text.
Do not invent or rephrase. Return JSON: {{"questions": ["..."]}}

TEXT:
{text[:9000]}"""
        try:
            data = await _safe_json_call([{"role": "system", "content": prompt},
                                          {"role": "user", "content": "Extract now."}], max_tokens=800, temperature=0.0)
        except Exception:  # noqa: BLE001
            return []
        norm_text = _norm(text)
        return [{"question": q.strip(), "source": {"site": urlparse(page["url"]).netloc.replace("www.", ""), "url": page["url"],
                                                   "title": page.get("title") or page["url"], "found_via": engine}}
                for q in (data.get("questions") or [])
                if isinstance(q, str) and len(q) > 20 and _norm(q)[:80] in norm_text]

    for qs in await asyncio.gather(*(extract(r, h) for r, h in zip(pages, htmls) if h)):
        out += qs
    return out, engine


async def fetch_cultural_questions(company: str, role: str, jd_text: str = "", count: int = 3, seed: Optional[int] = None) -> dict:
    from interviewer import _safe_json_call

    rng = random.Random(seed)
    async with httpx.AsyncClient(timeout=15, follow_redirects=True) as client:
        bank, values_info, (company_qs, engine) = await asyncio.gather(
            _behavioral_bank(client), _company_values(client, company), _company_behavioral_from_search(client, company, role))

    bank = list(bank)
    rng.shuffle(bank)
    candidates = [{"question": q["question"], "source": q["source"], "star": None} for q in company_qs] + [
        {"question": b["question"], "star": b["star"],
         "source": {"site": "GitHub · awesome-behavioral-interviews", "url": BEHAVIORAL_PAGE, "title": "Behavioral interview question bank"}}
        for b in bank]
    if not candidates:
        return {"round": "cultural", "company": company, "role": role, "questions": [], "count": 0, "values": [],
                "values_url": values_info["url"], "search_engine": engine, "fetched_at": int(time.time())}

    values = values_info["values"]
    listing = "\n".join(f"{i}. {c['question']}" for i, c in enumerate(candidates[:60]))
    value_txt = "\n".join(f"- {v['name']}: {v['description']}" for v in values) or "(no official values found — use general engineering competencies)"
    prompt = f"""You are preparing a behavioral (cultural-fit) interview for a {role} candidate at {company}.

{company} official values / principles:
{value_txt}

Role context (job description excerpt): {jd_text[:1500] or '(none)'}

Candidate questions (choose ONLY from this numbered list — do not write new questions):
{listing}

Pick {count} questions that together cover the most important {company} values for this role (prefer questions 0-{max(0, len(company_qs) - 1)} if they are relevant — those were reported for {company}). For each, give:
- "index": the question number
- "value": the {company} value it tests (exact name from the list above), or a competency name if no values were given
- "title": a 3-6 word label for the tab
- "look_for": 3 short bullets on what a {company} interviewer listens for in the answer to this question, tied to that value

Return JSON: {{"picks": [{{"index": 0, "value": "...", "title": "...", "look_for": ["...", "...", "..."]}}]}}"""
    picks = []
    try:
        data = await _safe_json_call([{"role": "system", "content": prompt},
                                      {"role": "user", "content": "Choose now."}], max_tokens=1500, temperature=0.2)
        seen_idx: set[int] = set()
        for p in data.get("picks") or []:
            try:
                i = int(p["index"])
            except (KeyError, TypeError, ValueError):
                continue
            if 0 <= i < min(60, len(candidates)) and i not in seen_idx:
                seen_idx.add(i)
                picks.append({"index": i, "value": str(p.get("value") or "")[:80], "title": str(p.get("title") or "")[:60],
                              "look_for": [str(x)[:200] for x in (p.get("look_for") or [])][:4]})
    except Exception as e:  # noqa: BLE001
        log(f"[questions] cultural selection failed: {e}")
    if len(picks) < count:  # deterministic top-up
        used = {p["index"] for p in picks}
        for i in range(len(candidates)):
            if len(picks) >= count:
                break
            if i not in used:
                picks.append({"index": i, "value": "", "title": "", "look_for": []})
    picks = picks[:count]

    value_names = {v["name"].lower(): v for v in values}
    out = []
    for n, p in enumerate(picks, start=1):
        c = candidates[p["index"]]
        value = value_names.get(p["value"].lower())
        star = c["star"]
        sample_source = "github" if star else None
        if not star:
            # Company-reported question without a published sample: an AI example, clearly labelled as such.
            try:
                ex = await _safe_json_call([{"role": "system", "content":
                    f"Write a strong, realistic STAR example answer (2-3 sentences per part) for a {role} candidate to this behavioral "
                    f"question: \"{c['question']}\". Return JSON: {{\"situation\": \"\", \"task\": \"\", \"action\": \"\", \"result\": \"\"}}"},
                    {"role": "user", "content": "Write it."}], max_tokens=700, temperature=0.4)
                star = {k: str(ex.get(k) or "") for k in ("situation", "task", "action", "result")}
                sample_source = "ai"
            except Exception:  # noqa: BLE001
                star = {"situation": "", "task": "", "action": "", "result": ""}
        out.append({
            "id": f"cult-live-{n}-{hashlib.md5(c['question'].encode()).hexdigest()[:6]}",
            "title": p["title"] or (value["name"] if value else c["question"][:40]),
            "category": (value["name"] if value else p["value"]) or "Behavioral",
            "prompt": c["question"],
            "value": {**value, "source_url": values_info["url"]} if value else None,
            "look_for": p["look_for"],
            "sampleAnswer": star,
            "sample_source": sample_source,
            "source": c["source"],
        })

    return {
        "round": "cultural",
        "company": company,
        "role": role,
        "values": values,
        "values_url": values_info["url"],
        "search_engine": engine,
        "questions": out,
        "count": len(out),
        "fetched_at": int(time.time()),
    }


# ─────────────────────────────────────────────────────────────────────────────
# Cache
# ─────────────────────────────────────────────────────────────────────────────

def _cache_path(kind: str, company: str, role: str) -> str:
    key = re.sub(r"[^a-z0-9]+", "-", f"{company}-{role}".lower()).strip("-")[:80] or "default"
    return os.path.join(BANK_DIR, kind, f"{key}.json")


def _read_cache(kind: str, company: str, role: str) -> Optional[dict]:
    path = _cache_path(kind, company, role)
    try:
        with open(path) as f:
            data = json.load(f)
        if time.time() - data.get("fetched_at", 0) < CACHE_TTL_S and data.get("count"):
            data["cached"] = True
            return data
    except (OSError, ValueError):
        pass
    return None


def _write_cache(kind: str, company: str, role: str, data: dict) -> None:
    path = _cache_path(kind, company, role)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as f:
        json.dump(data, f, indent=1)


_locks: dict[str, asyncio.Lock] = {}


async def get_round_questions(kind: str, company: str, role: str, jd_text: str = "", refresh: bool = False) -> dict:
    """Cached entry point used by the API and the CLI script. kind: 'aptitude' | 'dsa' | 'cultural'."""
    lock = _locks.setdefault(_cache_path(kind, company, role), asyncio.Lock())
    async with lock:
        if not refresh:
            cached = _read_cache(kind, company, role)
            if cached:
                return cached
        seed = random.randrange(1 << 30)
        if kind == "aptitude":
            data = await fetch_aptitude_questions(company, role, jd_text, seed=seed)
        elif kind == "dsa":
            data = await fetch_dsa_problems(company, role, jd_text, seed=seed)
        elif kind == "cultural":
            data = await fetch_cultural_questions(company, role, jd_text, seed=seed)
        else:
            raise ValueError(f"unknown round: {kind}")
        if data["count"]:
            _write_cache(kind, company, role, data)
        data["cached"] = False
        return data
