"""
Code execution + AI grading for the DSA round.

Sandbox: Piston (https://github.com/engineer-man/piston, MIT) — an open-source
code-execution engine that runs each submission in an isolated, network-less
jail with CPU/memory/time/output limits. Runs locally in Docker:

    docker run -d --name piston --restart unless-stopped --privileged \
      -e PISTON_OUTPUT_MAX_SIZE=65536 -e PISTON_RUN_TIMEOUT=5000 -e PISTON_COMPILE_TIMEOUT=15000 \
      -v piston_packages:/piston/packages -p 127.0.0.1:2000:2000 ghcr.io/engineer-man/piston

If Piston is unreachable, a restricted local fallback runs Python / JavaScript /
C++ / Java under macOS `sandbox-exec` (no network, writes only to a temp dir)
with CPU/file-size limits.

Flow: the candidate's code + a generated per-language driver are executed; the
driver runs each test case in isolation and prints machine-readable lines:

    @@CASE <id> <ms> OK <out1,out2,...>       |   @@CASE <id> <ms> ERR <message>

which are compared against the reference outputs on the server.
"""

from __future__ import annotations

import asyncio
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from typing import Any, Optional

import httpx

from services import function_driver as fd
from services.dsa_problems import PROBLEMS, get_problem

PISTON_URL = os.getenv("PISTON_URL", "http://localhost:2000").rstrip("/")
RUN_TIMEOUT_MS = 5000
COMPILE_TIMEOUT_MS = 15000
MEMORY_LIMIT = 256 * 1024 * 1024
MAX_CODE_CHARS = 20000

# UI language id → (Piston language, version, filename)
LANGUAGES: dict[str, tuple[str, str, str]] = {
    "python": ("python", "3.12.0", "solution.py"),
    "javascript": ("javascript", "20.11.1", "solution.js"),
    "typescript": ("typescript", "5.0.3", "solution.ts"),
    "java": ("java", "15.0.2", "Main.java"),
    "cpp": ("c++", "10.2.0", "solution.cpp"),
    "go": ("go", "1.16.2", "solution.go"),
}

# Per-language wall-clock budget for the whole run (Java compiles in-process at startup).
RUN_TIMEOUT_BY_LANG = {"java": 12000, "typescript": 8000}
RUN_CPU_TIME_BY_LANG = {"java": 24000, "typescript": 8000}
# Performance case: an O(1) solution finishes far below these; O(capacity) per op blows past them.
PERF_BUDGET_MS = {"python": 1000, "javascript": 1500, "typescript": 1500, "java": 1500, "cpp": 800, "go": 800}

EXIT_SIGNALS = {134: "Aborted (SIGABRT)", 136: "Floating point exception (SIGFPE)", 137: "Killed (SIGKILL — time or memory limit)",
                139: "Segmentation fault (SIGSEGV)"}

CASE_RE = re.compile(r"^@@CASE (\d+) ([\d.]+) (OK|ERR) ?(.*)$")
PERF_ID = 9999


# ─────────────────────────────────────────────────────────────────────────────
# Driver generation
# ─────────────────────────────────────────────────────────────────────────────

def _fmt_args(args: list) -> str:
    return ", ".join(str(int(a)) for a in args)


def _driver_python(problem: dict, cases: list[dict], perf: Optional[dict]) -> str:
    cls = problem["class_name"]
    lines = [
        "",
        "# ───── test driver (generated) ─────",
        "import time as __t",
        "def __run(cid, fn):",
        "    st = __t.perf_counter()",
        "    try:",
        "        out = fn()",
        "        ms = (__t.perf_counter() - st) * 1000",
        "        print('@@CASE %d %.3f OK %s' % (cid, ms, ','.join('null' if v is None else str(v) for v in out)), flush=True)",
        "    except BaseException as e:",
        "        ms = (__t.perf_counter() - st) * 1000",
        "        msg = ('%s: %s' % (type(e).__name__, e)).replace('\\n', ' ')[:300]",
        "        print('@@CASE %d %.3f ERR %s' % (cid, ms, msg), flush=True)",
    ]
    for c in cases:
        lines.append(f"def __case_{c['id']}():")
        lines.append("    __o = []")
        for name, args in c["ops"]:
            if name == cls:
                lines.append(f"    __c = {cls}({_fmt_args(args)}); __o.append(None)")
            elif problem["methods"][name]["returns"] == "void":
                lines.append(f"    __c.{name}({_fmt_args(args)}); __o.append(None)")
            else:
                lines.append(f"    __o.append(__c.{name}({_fmt_args(args)}))")
        lines.append("    return __o")
        lines.append(f"__run({c['id']}, __case_{c['id']})")
    if perf:
        lines += [
            "def __perf():",
            f"    c = {cls}({perf['capacity']}); x = {perf['seed']}; s = 0",
            f"    for _ in range({perf['n']}):",
            "        x = (x * 48271) % 2147483647",
            f"        k = x % {perf['key_space']}",
            "        if ((x >> 8) & 1) == 0:",
            "            c.put(k, x % 1000)",
            "        else:",
            "            s += c.get(k)",
            "    return [s]",
            f"__run({PERF_ID}, __perf)",
        ]
    return "\n".join(lines) + "\n"


def _driver_js(problem: dict, cases: list[dict], perf: Optional[dict], ts: bool) -> str:
    cls = problem["class_name"]
    arr = "const __o: (number | null)[] = [];" if ts else "const __o = [];"
    fn_t = "(id: number, fn: () => (number | null)[])" if ts else "(id, fn)"
    err_t = "(e: any)" if ts else "(e)"
    lines = [
        "",
        "// ───── test driver (generated) ─────",
        "const __now = () => (globalThis as any).performance.now();" if ts else "const __now = () => globalThis.performance.now();",
        f"function __run{fn_t} {{",
        "  const st = __now();",
        "  try {",
        "    const out = fn();",
        "    console.log(`@@CASE ${id} ${(__now() - st).toFixed(3)} OK ${out.map((v) => (v === null || v === undefined ? 'null' : String(v))).join(',')}`);",
        f"  }} catch {err_t} {{",
        "    const msg = String((e && e.stack ? String(e.stack).split('\\n')[0] : e)).replace(/\\n/g, ' ').slice(0, 300);",
        "    console.log(`@@CASE ${id} ${(__now() - st).toFixed(3)} ERR ${msg}`);",
        "  }",
        "}",
    ]
    for c in cases:
        body = [arr]
        for name, args in c["ops"]:
            if name == cls:
                body.append(f"const __c = new {cls}({_fmt_args(args)}); __o.push(null);")
            elif problem["methods"][name]["returns"] == "void":
                body.append(f"__c.{name}({_fmt_args(args)}); __o.push(null);")
            else:
                body.append(f"__o.push(__c.{name}({_fmt_args(args)}));")
        body.append("return __o;")
        lines.append(f"__run({c['id']}, () => {{ {' '.join(body)} }});")
    if perf:
        lines.append(
            f"__run({PERF_ID}, () => {{ const c = new {cls}({perf['capacity']}); let x = {perf['seed']}; let s = 0; "
            f"for (let i = 0; i < {perf['n']}; i++) {{ x = (x * 48271) % 2147483647; const k = x % {perf['key_space']}; "
            f"if (((x >> 8) & 1) === 0) c.put(k, x % 1000); else s += c.get(k); }} return [s]; }});"
        )
    return "\n".join(lines) + "\n"


def _split_java_imports(code: str) -> tuple[list[str], str]:
    imports, rest = [], []
    for line in code.splitlines():
        if re.match(r"^\s*import\s+[\w.*]+\s*;\s*$", line):
            imports.append(line.strip())
        elif re.match(r"^\s*package\s+[\w.]+\s*;\s*$", line):
            continue
        else:
            rest.append(line)
    body = "\n".join(rest)
    # Only Main may be public in a single-file program.
    body = re.sub(r"\bpublic\s+(?=(final\s+|abstract\s+)?class\b)", "", body)
    return imports, body


def _program_java(problem: dict, code: str, cases: list[dict], perf: Optional[dict]) -> str:
    cls = problem["class_name"]
    user_imports, body = _split_java_imports(code)
    imports = list(dict.fromkeys(["import java.util.*;", *user_imports]))
    calls = []
    for c in cases:
        stmts = ["List<Object> o = new ArrayList<>();"]
        for name, args in c["ops"]:
            if name == cls:
                stmts.append(f"{cls} c = new {cls}({_fmt_args(args)}); o.add(null);")
            elif problem["methods"][name]["returns"] == "void":
                stmts.append(f"c.{name}({_fmt_args(args)}); o.add(null);")
            else:
                stmts.append(f"o.add(c.{name}({_fmt_args(args)}));")
        stmts.append("return o;")
        calls.append(f"        __run({c['id']}, () -> {{ {' '.join(stmts)} }});")
    if perf:
        calls.append(
            f"        __run({PERF_ID}, () -> {{ {cls} c = new {cls}({perf['capacity']}); long x = {perf['seed']}L; long s = 0; "
            f"for (int i = 0; i < {perf['n']}; i++) {{ x = (x * 48271L) % 2147483647L; int k = (int)(x % {perf['key_space']}); "
            f"if (((x >> 8) & 1) == 0) c.put(k, (int)(x % 1000)); else s += c.get(k); }} List<Object> o = new ArrayList<>(); o.add(s); return o; }});"
        )
    main = f"""
public class Main {{
    interface __Case {{ List<Object> run() throws Exception; }}
    static void __run(int id, __Case f) {{
        long st = System.nanoTime();
        try {{
            List<Object> o = f.run();
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < o.size(); i++) {{ if (i > 0) sb.append(','); sb.append(String.valueOf(o.get(i))); }}
            System.out.println("@@CASE " + id + " " + String.format(Locale.ROOT, "%.3f", (System.nanoTime() - st) / 1e6) + " OK " + sb);
        }} catch (Throwable e) {{
            String msg = (e.getClass().getSimpleName() + ": " + e.getMessage()).replace('\\n', ' ');
            if (msg.length() > 300) msg = msg.substring(0, 300);
            System.out.println("@@CASE " + id + " " + String.format(Locale.ROOT, "%.3f", (System.nanoTime() - st) / 1e6) + " ERR " + msg);
        }}
        System.out.flush();
    }}
    public static void main(String[] args) {{
{chr(10).join(calls)}
    }}
}}
"""
    return "\n".join(imports) + "\n" + main + "\n// ───── candidate code ─────\n" + body + "\n"


def _program_cpp(problem: dict, code: str, cases: list[dict], perf: Optional[dict]) -> str:
    cls = problem["class_name"]
    calls = []
    for c in cases:
        stmts = ["vector<string> o;"]
        for name, args in c["ops"]:
            if name == cls:
                stmts.append(f"{cls}* c = new {cls}({_fmt_args(args)}); o.push_back(\"null\");")
            elif problem["methods"][name]["returns"] == "void":
                stmts.append(f"c->{name}({_fmt_args(args)}); o.push_back(\"null\");")
            else:
                stmts.append(f"o.push_back(to_string(c->{name}({_fmt_args(args)})));")
        stmts.append("delete c; return o;")
        calls.append(f"    __run({c['id']}, []() {{ {' '.join(stmts)} }});")
    if perf:
        calls.append(
            f"    __run({PERF_ID}, []() {{ {cls}* c = new {cls}({perf['capacity']}); long long x = {perf['seed']}; long long s = 0; "
            f"for (int i = 0; i < {perf['n']}; i++) {{ x = (x * 48271LL) % 2147483647LL; int k = (int)(x % {perf['key_space']}); "
            f"if (((x >> 8) & 1) == 0) c->put(k, (int)(x % 1000)); else s += c->get(k); }} delete c; return vector<string>{{to_string(s)}}; }});"
        )
    return f"""#include <bits/stdc++.h>
using namespace std;
// ───── candidate code ─────
{code}
// ───── test driver (generated) ─────
static void __run(int id, function<vector<string>()> f) {{
    auto st = chrono::steady_clock::now();
    auto ms = [&]() {{ return chrono::duration<double, milli>(chrono::steady_clock::now() - st).count(); }};
    try {{
        vector<string> o = f();
        string joined;
        for (size_t i = 0; i < o.size(); i++) {{ if (i) joined += ','; joined += o[i]; }}
        printf("@@CASE %d %.3f OK %s\\n", id, ms(), joined.c_str());
    }} catch (const exception& e) {{
        printf("@@CASE %d %.3f ERR %s\\n", id, ms(), e.what());
    }} catch (...) {{
        printf("@@CASE %d %.3f ERR unknown exception\\n", id, ms());
    }}
    fflush(stdout);
}}
int main() {{
{chr(10).join(calls)}
    return 0;
}}
"""


def _split_go(code: str) -> tuple[list[str], str]:
    imports: list[str] = []
    code = re.sub(r"^\s*package\s+\w+\s*$", "", code, flags=re.M)

    def take_block(m: re.Match) -> str:
        imports.extend(re.findall(r"\"[^\"]+\"", m.group(1)))
        return ""

    code = re.sub(r"^\s*import\s*\((.*?)\)", take_block, code, flags=re.M | re.S)

    def take_single(m: re.Match) -> str:
        imports.append(m.group(1))
        return ""

    code = re.sub(r"^\s*import\s+(\"[^\"]+\")\s*$", take_single, code, flags=re.M)
    return imports, code


def _program_go(problem: dict, code: str, cases: list[dict], perf: Optional[dict]) -> str:
    cls = problem["class_name"]
    names = problem["go_names"]
    user_imports, body = _split_go(code)
    imports = list(dict.fromkeys(['"fmt"', '"strings"', '"time"', *user_imports]))
    calls = []
    for c in cases:
        stmts = ["o := []string{}"]
        for name, args in c["ops"]:
            if name == cls:
                stmts.append(f"c := {names['constructor']}({_fmt_args(args)}); o = append(o, \"null\")")
            elif problem["methods"][name]["returns"] == "void":
                stmts.append(f"c.{names[name]}({_fmt_args(args)}); o = append(o, \"null\")")
            else:
                stmts.append(f"o = append(o, fmt.Sprint(c.{names[name]}({_fmt_args(args)})))")
        stmts.append("return o")
        calls.append(f"\t__run({c['id']}, func() []string {{ {'; '.join(stmts)} }})")
    if perf:
        calls.append(
            f"\t__run({PERF_ID}, func() []string {{ c := {names['constructor']}({perf['capacity']}); var x int64 = {perf['seed']}; var s int64 = 0; "
            f"for i := 0; i < {perf['n']}; i++ {{ x = (x * 48271) % 2147483647; k := int(x % {perf['key_space']}); "
            f"if ((x >> 8) & 1) == 0 {{ c.{names['put']}(k, int(x%1000)) }} else {{ s += int64(c.{names['get']}(k)) }} }}; return []string{{fmt.Sprint(s)}} }})"
        )
    return f"""package main

import (
\t{chr(10).join(chr(9) + i for i in imports).strip()}
)

var _ = strings.Join
var _ = time.Now

// ───── candidate code ─────
{body}
// ───── test driver (generated) ─────
func __run(id int, f func() []string) {{
\tst := time.Now()
\tms := func() float64 {{ return float64(time.Since(st).Nanoseconds()) / 1e6 }}
\tdefer func() {{
\t\tif r := recover(); r != nil {{
\t\t\tfmt.Printf("@@CASE %d %.3f ERR panic: %v\\n", id, ms(), r)
\t\t}}
\t}}()
\to := f()
\tfmt.Printf("@@CASE %d %.3f OK %s\\n", id, ms(), strings.Join(o, ","))
}}

func main() {{
{chr(10).join(calls)}
}}
"""


TS_PRELUDE = '/// <reference lib="es2020" />\n'


def user_code_line_offset(language: str, program: str, code: str) -> int:
    """How many lines precede the candidate's code in the generated program (for error line remapping)."""
    idx = program.find(code) if code.strip() else -1
    if idx >= 0:
        return program[:idx].count("\n")
    marker = "// ───── candidate code ─────"
    idx = program.find(marker)
    return program[:idx].count("\n") + 1 if idx >= 0 else 0


def remap_lines(text: str, offset: int) -> str:
    """Rewrite `file:LINE` / `(LINE,COL)` / `line LINE` references so they point into the candidate's code."""
    if not offset or not text:
        return text

    def fix(n: str) -> str:
        v = int(n) - offset
        return str(v) if v > 0 else n

    text = re.sub(r"(\b[\w.\-]+\.(?:cpp|java|go|ts|js|py)):(\d+)", lambda m: f"{m.group(1)}:{fix(m.group(2))}", text)
    text = re.sub(r"(\.ts)\((\d+),", lambda m: f"{m.group(1)}({fix(m.group(2))},", text)
    return text


def build_program(language: str, problem: dict, code: str, cases: list[dict], perf: Optional[dict]) -> str:
    if problem.get("kind") == "function":
        if language not in problem.get("languages", LANGUAGES):
            raise ValueError(f"{language} is not supported for this problem")
        return fd.build_function_program(language, problem, code, cases)
    if language == "python":
        return code + "\n" + _driver_python(problem, cases, perf)
    if language == "javascript":
        return code + "\n" + _driver_js(problem, cases, perf, ts=False)
    if language == "typescript":
        return TS_PRELUDE + code + "\n" + _driver_js(problem, cases, perf, ts=True)
    if language == "java":
        return _program_java(problem, code, cases, perf)
    if language == "cpp":
        return _program_cpp(problem, code, cases, perf)
    if language == "go":
        return _program_go(problem, code, cases, perf)
    raise ValueError(f"Unsupported language: {language}")


# ─────────────────────────────────────────────────────────────────────────────
# Execution backends
# ─────────────────────────────────────────────────────────────────────────────

async def piston_status() -> dict:
    try:
        async with httpx.AsyncClient(timeout=3) as client:
            r = await client.get(f"{PISTON_URL}/api/v2/runtimes")
            r.raise_for_status()
            runtimes = {rt["language"] for rt in r.json()}
        available = [ui for ui, (lang, _, _) in LANGUAGES.items() if lang in runtimes]
        return {"engine": "piston", "reachable": True, "url": PISTON_URL, "languages": available}
    except Exception as e:  # noqa: BLE001
        return {"engine": "local", "reachable": False, "url": PISTON_URL, "error": str(e), "languages": _local_languages()}


async def _run_piston(language: str, source: str) -> dict:
    lang, version, filename = LANGUAGES[language]
    payload = {
        "language": lang,
        "version": version,
        "files": [{"name": filename, "content": source}],
        "compile_timeout": COMPILE_TIMEOUT_MS,
        "run_timeout": RUN_TIMEOUT_BY_LANG.get(language, RUN_TIMEOUT_MS),
        # CPU time is summed over threads — the JVM's JIT/GC threads need extra headroom.
        "run_cpu_time": RUN_CPU_TIME_BY_LANG.get(language, RUN_TIMEOUT_MS),
        "run_memory_limit": MEMORY_LIMIT,
    }
    async with httpx.AsyncClient(timeout=45) as client:
        r = await client.post(f"{PISTON_URL}/api/v2/execute", json=payload)
        if r.status_code >= 400:
            raise RuntimeError(f"Piston error {r.status_code}: {r.text[:300]}")
        data = r.json()
    compile_stage = data.get("compile") or {}
    run = data.get("run") or {}
    compile_failed = bool(compile_stage) and compile_stage.get("code") not in (0, None)
    return {
        "engine": "piston",
        "compile_error": (compile_stage.get("stderr") or compile_stage.get("output") or "").strip() if compile_failed else "",
        "stdout": run.get("stdout") or "",
        "stderr": run.get("stderr") or "",
        "exit_code": run.get("code"),
        "signal": run.get("signal"),
        "message": run.get("message") or compile_stage.get("message"),
    }


# ── Local fallback (restricted subprocess) ────────────────────────────────────

_SANDBOX_PROFILE = """(version 1)
(allow default)
(deny network*)
(deny file-write*)
(allow file-write* (subpath "{tmp}") (subpath "/private{tmp}") (literal "/dev/null") (subpath "/dev/fd"))
"""


IS_WINDOWS = sys.platform == "win32"


def _python_cmd() -> Optional[str]:
    # On Windows `python3` is usually the Microsoft Store stub; use the interpreter running the backend.
    if IS_WINDOWS:
        return sys.executable
    return shutil.which("python3") or sys.executable


def _local_languages() -> list[str]:
    langs = []
    if _python_cmd():
        langs.append("python")
    if shutil.which("node"):
        langs.append("javascript")
    if shutil.which("g++"):
        langs.append("cpp")
    if shutil.which("java"):
        langs.append("java")
    return langs


def _limits():  # runs in the child before exec
    import resource
    resource.setrlimit(resource.RLIMIT_CPU, (8, 8))
    resource.setrlimit(resource.RLIMIT_FSIZE, (16 * 1024 * 1024, 16 * 1024 * 1024))
    os.setsid()


def _run_local_sync(language: str, source: str) -> dict:
    if language not in _local_languages():
        raise RuntimeError(
            f"The code sandbox (Piston) is offline and {language} isn't available locally. "
            "Start it with: colima start && docker start piston"
        )
    with tempfile.TemporaryDirectory(prefix="dsa-") as tmp:
        tmp = os.path.realpath(tmp)
        profile = _SANDBOX_PROFILE.format(tmp=tmp.replace("/private", ""))
        wrap = ["sandbox-exec", "-p", profile] if sys.platform == "darwin" and shutil.which("sandbox-exec") else []
        compile_cmd: Optional[list[str]] = None
        if language == "python":
            path = os.path.join(tmp, "solution.py")
            run_cmd = [_python_cmd(), "-I", path]
        elif language == "javascript":
            path = os.path.join(tmp, "solution.js")
            run_cmd = ["node", "--max-old-space-size=256", path]
        elif language == "cpp":
            path = os.path.join(tmp, "solution.cpp")
            binary = os.path.join(tmp, "a.exe" if IS_WINDOWS else "a.out")
            compile_cmd = ["g++", "-std=c++17", "-O2", "-o", binary, path]
            run_cmd = [binary]
        else:  # java (single-file source launcher)
            path = os.path.join(tmp, "Main.java")
            run_cmd = ["java", "-Xmx256m", path]
        with open(path, "w", encoding="utf-8") as f:
            f.write(source)
        env = {"PATH": os.environ.get("PATH", ""), "HOME": tmp, "TMPDIR": tmp, "LANG": "C.UTF-8"}
        if IS_WINDOWS:
            # Windows processes need these to start; preexec_fn/rlimits are POSIX-only.
            for k in ("SYSTEMROOT", "SYSTEMDRIVE", "WINDIR", "TEMP", "TMP", "PATHEXT", "COMSPEC"):
                if k in os.environ:
                    env[k] = os.environ[k]
            env["TEMP"] = env["TMP"] = tmp
            env["PYTHONIOENCODING"] = "utf-8"
        limits = None if IS_WINDOWS else _limits
        if compile_cmd:
            cp = subprocess.run(wrap + compile_cmd, cwd=tmp, env=env, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=20, preexec_fn=limits)
            if cp.returncode != 0:
                return {"engine": "local", "compile_error": cp.stderr.strip()[:4000], "stdout": "", "stderr": "", "exit_code": cp.returncode, "signal": None, "message": None}
        try:
            rp = subprocess.run(wrap + run_cmd, cwd=tmp, env=env, capture_output=True, text=True, encoding="utf-8", errors="replace",
                                timeout=RUN_TIMEOUT_MS / 1000 + (2 if language == "java" else 0), preexec_fn=limits)
            return {"engine": "local", "compile_error": "", "stdout": rp.stdout[:65536], "stderr": rp.stderr[:8000],
                    "exit_code": rp.returncode, "signal": None, "message": None}
        except subprocess.TimeoutExpired as e:
            out = e.stdout.decode() if isinstance(e.stdout, bytes) else (e.stdout or "")
            return {"engine": "local", "compile_error": "", "stdout": out[:65536], "stderr": "", "exit_code": None,
                    "signal": "SIGKILL", "message": "Time limit exceeded"}


async def execute(language: str, source: str) -> dict:
    try:
        return await _run_piston(language, source)
    except (httpx.ConnectError, httpx.ConnectTimeout):
        return await asyncio.to_thread(_run_local_sync, language, source)


# ─────────────────────────────────────────────────────────────────────────────
# Result parsing
# ─────────────────────────────────────────────────────────────────────────────

def _strip_markers(text: str) -> str:
    return "\n".join(line for line in text.splitlines() if not line.startswith("@@CASE")).strip()


def _parse_cases(stdout: str) -> dict[int, dict]:
    found: dict[int, dict] = {}
    for line in stdout.splitlines():
        m = CASE_RE.match(line.strip())
        if m:
            found[int(m.group(1))] = {"ms": float(m.group(2)), "status": m.group(3), "payload": m.group(4)}
    return found


def _describe_op(op: list) -> str:
    name, args = op
    return f"{name}({', '.join(map(str, args))})"


def _grade_function_case(problem: dict, case: dict, got: Optional[dict], crash_note: str) -> dict:
    base = {"id": case["id"], "name": case["name"], "hidden": not case["visible"]}
    if got is None:
        return {**base, "passed": False, "status": "not_run", "ms": None, "message": crash_note or "Did not run (program stopped earlier)"}
    if got["status"] == "ERR":
        return {**base, "passed": False, "status": "runtime_error", "ms": got["ms"], "message": got["payload"]}
    ok, actual = fd.parse_payload(got["payload"])
    if ok and fd.compare_values(case["expected"], actual, problem.get("any_order", False)):
        return {**base, "passed": True, "status": "passed", "ms": got["ms"]}
    shown = fd.short(actual) if ok else got["payload"][:160]
    detail = {"operation": f"{problem['func_name']}({', '.join(fd.short(a, 60) for a in case['args'])})",
              "expected": fd.short(case["expected"]), "got": shown}
    return {**base, "passed": False, "status": "wrong_answer", "ms": got["ms"],
            "message": f"expected {detail['expected']}, got {shown}" if case["visible"] else "Wrong answer",
            "mismatch": detail if case["visible"] else None}


def _grade_case(case: dict, got: Optional[dict], crash_note: str) -> dict:
    base = {"id": case["id"], "name": case["name"], "hidden": not case["visible"]}
    expected = ["null" if v is None else str(v) for v in case["expected"]]
    if got is None:
        return {**base, "passed": False, "status": "not_run", "ms": None, "message": crash_note or "Did not run (program stopped earlier)"}
    if got["status"] == "ERR":
        return {**base, "passed": False, "status": "runtime_error", "ms": got["ms"], "message": got["payload"]}
    actual = got["payload"].split(",") if got["payload"] else []
    if actual == expected:
        return {**base, "passed": True, "status": "passed", "ms": got["ms"]}
    # First mismatch → precise, actionable message (only shown in full for visible cases).
    for i in range(max(len(actual), len(expected))):
        a = actual[i] if i < len(actual) else "<missing>"
        e = expected[i] if i < len(expected) else "<extra>"
        if a != e:
            detail = {"op_index": i, "operation": _describe_op(case["ops"][i]) if i < len(case["ops"]) else "?", "expected": e, "got": a}
            msg = f"Op #{i} {detail['operation']}: expected {e}, got {a}"
            return {**base, "passed": False, "status": "wrong_answer", "ms": got["ms"], "message": msg,
                    "mismatch": detail if case["visible"] else None}
    return {**base, "passed": False, "status": "wrong_answer", "ms": got["ms"], "message": "Output mismatch"}


def _crash_note(result: dict) -> str:
    code = result.get("exit_code")
    if isinstance(code, int) and code in EXIT_SIGNALS:
        return EXIT_SIGNALS[code]
    if result.get("message") and "status" not in str(result["message"]):
        return str(result["message"])
    if result.get("signal"):
        return f"Program killed by {result['signal']}"
    if result.get("exit_code") not in (0, None):
        return f"Program exited with code {result['exit_code']}"
    return ""


async def run_tests(problem_id: str, language: str, code: str, include_hidden: bool, include_perf: bool) -> dict:
    problem = get_problem(problem_id)
    if problem is None:
        raise ValueError(f"Unknown problem: {problem_id}")
    if language not in LANGUAGES:
        raise ValueError(f"Unsupported language: {language}")
    if len(code) > MAX_CODE_CHARS:
        raise ValueError(f"Code is too long (max {MAX_CODE_CHARS} characters)")
    include_perf = include_perf and bool(problem.get("perf"))
    cases = [c for c in problem["cases"] if include_hidden or c["visible"]]

    started = time.perf_counter()
    program = build_program(language, problem, code, cases, None)
    offset = user_code_line_offset(language, program, code)
    jobs = [execute(language, program)]
    if include_perf:
        jobs.append(execute(language, build_program(language, problem, code, [], problem["perf"])))
    results = await asyncio.gather(*jobs)
    main = results[0]
    wall_ms = round((time.perf_counter() - started) * 1000)

    # Interpreted languages: a syntax error (or a crash at import time) means no test ever ran.
    if not main["compile_error"] and not _parse_cases(main["stdout"]) and main.get("stderr"):
        err = main["stderr"]
        if re.search(r"\b(SyntaxError|IndentationError|TabError|ReferenceError|NameError|TypeError|ImportError|ModuleNotFoundError)\b", err):
            main = {**main, "compile_error": err}

    if main["compile_error"]:
        main = {**main, "compile_error": remap_lines(main["compile_error"], offset)}
        return {
            "status": "compile_error", "engine": main["engine"], "language": language,
            "compile_error": main["compile_error"][:4000], "cases": [], "passed": 0, "total": len(cases),
            "visible_passed": 0, "visible_total": sum(c["visible"] for c in cases),
            "hidden_passed": 0, "hidden_total": sum(not c["visible"] for c in cases),
            "perf": {"status": "not_run", "name": problem["perf"]["name"]} if include_perf else None,
            "stdout": "", "stderr": "", "wall_ms": wall_ms,
        }

    parsed = _parse_cases(main["stdout"])
    note = _crash_note(main)
    if problem.get("kind") == "function":
        graded = [_grade_function_case(problem, c, parsed.get(c["id"]), note) for c in cases]
    else:
        graded = [_grade_case(c, parsed.get(c["id"]), note) for c in cases]
    passed = sum(g["passed"] for g in graded)

    perf_out = None
    if include_perf:
        pr = results[1]
        perf = problem["perf"]
        got = _parse_cases(pr["stdout"]).get(PERF_ID)
        if pr["compile_error"]:
            perf_out = {"status": "not_run", "message": "compile error"}
        elif got is None:
            perf_out = {"status": "time_limit" if "time" in (_crash_note(pr) or "").lower() or pr.get("signal") == "SIGKILL" else "crashed",
                        "message": _crash_note(pr) or "No result"}
        elif got["status"] == "ERR":
            perf_out = {"status": "runtime_error", "ms": got["ms"], "message": got["payload"]}
        elif got["payload"].strip() == str(perf["expected"]):
            budget = PERF_BUDGET_MS.get(language, 1500)
            perf_out = {"status": "passed" if got["ms"] <= budget else "too_slow", "ms": got["ms"], "budget_ms": budget}
            if perf_out["status"] == "too_slow":
                perf_out["message"] = f"Correct but too slow: {got['ms']:.0f} ms > {budget} ms budget (expected O(1) per operation)"
        else:
            perf_out = {"status": "wrong_answer", "ms": got["ms"], "message": "Checksum mismatch on the large randomized workload"}
        perf_out["name"] = perf["name"]

    visible = [g for g in graded if not g["hidden"]]
    hidden = [g for g in graded if g["hidden"]]
    status = "accepted" if passed == len(graded) and (perf_out is None or perf_out["status"] == "passed") else "failed"
    return {
        "status": status,
        "engine": main["engine"],
        "language": language,
        "compile_error": "",
        "cases": [g if not g["hidden"] else {k: v for k, v in g.items() if k != "mismatch"} for g in graded],
        "passed": passed,
        "total": len(graded),
        "visible_passed": sum(g["passed"] for g in visible),
        "visible_total": len(visible),
        "hidden_passed": sum(g["passed"] for g in hidden),
        "hidden_total": len(hidden),
        "perf": perf_out,
        "stdout": _strip_markers(main["stdout"])[:4000],
        "stderr": remap_lines(main["stderr"] or "", offset)[:4000],
        "runtime_note": note,
        "wall_ms": wall_ms,
    }


# ─────────────────────────────────────────────────────────────────────────────
# AI evaluation (Groq, via Alex's interviewer helpers)
# ─────────────────────────────────────────────────────────────────────────────

def _clamp(v: Any, lo: int = 0, hi: int = 100) -> int:
    try:
        return max(lo, min(hi, int(round(float(v)))))
    except (TypeError, ValueError):
        return 0


async def evaluate_submission(problem_id: str, language: str, code: str, integrity: Optional[dict] = None) -> dict:
    from interviewer import _safe_json_call

    problem = get_problem(problem_id)
    if problem is None:
        raise ValueError(f"Unknown problem: {problem_id}")
    tests = await run_tests(problem_id, language, code, include_hidden=True, include_perf=True)
    has_perf = bool(problem.get("perf"))
    integrity = integrity or {}

    failing = [
        {"name": c["name"], "status": c["status"], "detail": c.get("message", "") if not c["hidden"] else c["status"]}
        for c in tests["cases"] if not c["passed"]
    ][:6]
    test_summary = {
        "compile_error": tests["compile_error"][:1500] or None,
        "passed": f"{tests['passed']}/{tests['total']}",
        "failing_cases": failing,
        "performance_case": tests.get("perf"),
    }

    prompt = f"""You are a senior engineer grading a candidate's solution in a live coding interview.

PROBLEM: {problem['title']} ({problem['tag']})
{problem['statement']}
Target complexity: {problem.get('time_target') or 'optimal known solution'}, space {problem.get('space_target') or 'optimal'}.

LANGUAGE: {language}
CANDIDATE CODE:
```
{code[:8000]}
```

SANDBOX TEST RESULTS (ground truth — do not contradict them):
{json.dumps(test_summary, indent=2)}

Grade ONLY the code quality aspects below; correctness is already measured by the tests.
Determine the actual time/space complexity of the candidate's solution from the code{" (get and put)" if problem.get("kind") != "function" else ""}.
If no target complexity is given, judge against the best known solution for this problem.

Return JSON only:
{{
  "time_complexity": "<e.g. O(1) get, O(n) put>",
  "space_complexity": "<e.g. O(capacity)>",
  "meets_complexity_target": <true|false>,
  "approach": "<one sentence: data structures used>",
  "code_quality": <0-100>,
  "readability": <0-100>,
  "edge_case_handling": <0-100>,
  "verdict": "<one or two sentence honest summary an interviewer would say>",
  "strengths": ["<specific>", "..."],
  "improvements": ["<specific, actionable>", "..."],
  "bugs": ["<root cause of each failing test or crash, referencing the code>", "..."],
  "optimal_hint": "<what an optimal solution does differently, or empty if already optimal>"
}}"""

    try:
        ai = await _safe_json_call(
            [{"role": "system", "content": prompt}, {"role": "user", "content": "Grade the submission now."}],
            max_tokens=2000, temperature=0.2,
        )
    except Exception as e:  # noqa: BLE001
        ai = {"verdict": f"AI review unavailable ({e}). Scores below use test results only.", "_failed": True}

    correctness = round(100 * tests["passed"] / tests["total"]) if tests["total"] else 0
    perf = tests.get("perf") or {}
    if has_perf:
        performance = 100 if perf.get("status") == "passed" else 0
        meets = bool(ai.get("meets_complexity_target")) if not ai.get("_failed") else perf.get("status") == "passed"
        weights = {"correctness": 0.55, "performance": 0.15, "complexity": 0.15, "quality": 0.15}
    else:
        # No timed workload for fetched problems: complexity is judged from the code instead.
        meets = bool(ai.get("meets_complexity_target")) if not ai.get("_failed") else tests["status"] == "accepted"
        performance = 100 if meets and tests["status"] == "accepted" else 0
        weights = {"correctness": 0.6, "performance": 0.0, "complexity": 0.25, "quality": 0.15}
    complexity = 100 if meets else 40 if tests["status"] != "compile_error" else 0
    quality_parts = [_clamp(ai.get(k)) for k in ("code_quality", "readability", "edge_case_handling") if ai.get(k) is not None]
    quality = round(sum(quality_parts) / len(quality_parts)) if quality_parts else correctness
    overall = round(weights["correctness"] * correctness + weights["performance"] * performance
                    + weights["complexity"] * complexity + weights["quality"] * quality)

    paste_attempts = int(integrity.get("paste_attempts") or 0) + int(integrity.get("drop_attempts") or 0)
    integrity_flags = []
    if paste_attempts:
        integrity_flags.append(f"{paste_attempts} blocked paste/drop attempt(s) in the editor")
    if int(integrity.get("large_insertions") or 0):
        integrity_flags.append(f"{integrity['large_insertions']} suspicious bulk insertion(s) blocked")

    return {
        "tests": tests,
        "scores": {
            "overall": overall,
            "correctness": correctness,
            "performance": performance,
            "complexity": complexity,
            "quality": quality,
            "code_quality": _clamp(ai.get("code_quality")),
            "readability": _clamp(ai.get("readability")),
            "edge_case_handling": _clamp(ai.get("edge_case_handling")),
        },
        "weights": weights,
        "analysis": {
            "time_complexity": str(ai.get("time_complexity") or "unknown"),
            "space_complexity": str(ai.get("space_complexity") or "unknown"),
            "meets_complexity_target": meets,
            "approach": str(ai.get("approach") or ""),
            "verdict": str(ai.get("verdict") or ""),
            "strengths": [str(s) for s in (ai.get("strengths") or [])][:5],
            "improvements": [str(s) for s in (ai.get("improvements") or [])][:5],
            "bugs": [str(s) for s in (ai.get("bugs") or [])][:5],
            "optimal_hint": str(ai.get("optimal_hint") or ""),
        },
        "integrity": {"flags": integrity_flags, "raw": integrity},
        "target": {"time": problem.get("time_target") or "", "space": problem.get("space_target") or ""},
    }


# ─────────────────────────────────────────────────────────────────────────────
# Reference execution (used when building fetched problems)
# ─────────────────────────────────────────────────────────────────────────────

async def run_function_cases(problem: dict, language: str, code: str, cases: list[dict]) -> dict[int, dict]:
    """Run `code` on ad-hoc cases (no grading) → {case_id: {"ok": bool, "value": ..., "error": str}}."""
    program = fd.build_function_program(language, problem, code, cases)
    result = await execute(language, program)
    if result["compile_error"]:
        raise RuntimeError(f"reference failed to compile: {result['compile_error'][:300]}")
    out: dict[int, dict] = {}
    for cid, got in _parse_cases(result["stdout"]).items():
        if got["status"] == "OK":
            ok, value = fd.parse_payload(got["payload"])
            out[cid] = {"ok": ok, "value": value, "error": "" if ok else "unparseable output"}
        else:
            out[cid] = {"ok": False, "value": None, "error": got["payload"]}
    return out
