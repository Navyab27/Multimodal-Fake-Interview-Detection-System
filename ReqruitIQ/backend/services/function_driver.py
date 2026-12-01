"""
Test drivers for LeetCode-style *function* problems (``class Solution`` with one
method), used for DSA problems fetched from the web.

The candidate's code is executed in the sandbox together with a generated
driver that calls the method once per test case and prints:

    @@CASE <id> <ms> OK <json>      |   @@CASE <id> <ms> ERR <message>

The JSON payload is compared on the server (see ``compare_values``), so every
language only has to serialise its return value to JSON.

Supported LeetCode metaData types: integer, long, double, boolean, string,
character, X[] / X[][] and list<X> / list<list<X>> of those. Problems using
TreeNode / ListNode / void returns are filtered out before they get here.
"""

from __future__ import annotations

import json
import math
import re
from typing import Any, Optional

SCALARS = {"integer", "long", "double", "boolean", "string", "character"}
PERF_ID = 9999  # kept in sync with code_sandbox_service


# ─────────────────────────────────────────────────────────────────────────────
# Type helpers
# ─────────────────────────────────────────────────────────────────────────────

def parse_type(t: str) -> tuple[str, int, str]:
    """'integer[][]' → ('integer', 2, 'array'); 'list<list<string>>' → ('string', 2, 'list')."""
    t = t.strip()
    depth, container = 0, "scalar"
    while t.startswith("list<") and t.endswith(">"):
        t, depth, container = t[5:-1], depth + 1, "list"
    while t.endswith("[]"):
        t, depth = t[:-2], depth + 1
        container = "array" if container == "scalar" else container
    return t, depth, container


def is_supported_type(t: str) -> bool:
    base, depth, _ = parse_type(t)
    return base in SCALARS and depth <= 2


def supported_languages(types: list[str]) -> list[str]:
    langs = ["python", "javascript", "typescript", "java", "cpp", "go"]
    if any(parse_type(t)[0] == "character" for t in types):
        langs.remove("go")  # LeetCode's Go signatures use byte, which encoding/json mangles
    return langs


# ─────────────────────────────────────────────────────────────────────────────
# Comparison
# ─────────────────────────────────────────────────────────────────────────────

def _canon(v: Any) -> str:
    return json.dumps(v, sort_keys=True, separators=(",", ":"))


def _deep_sort(v: Any) -> Any:
    if isinstance(v, list):
        inner = [_deep_sort(x) for x in v]
        return sorted(inner, key=_canon)
    return v


def compare_values(expected: Any, got: Any, any_order: bool = False, tol: float = 1e-5) -> bool:
    if any_order:
        expected, got = _deep_sort(expected), _deep_sort(got)
    return _eq(expected, got, tol)


def _eq(a: Any, b: Any, tol: float) -> bool:
    if (a == [] and b is None) or (a is None and b == []):
        return True  # Go marshals an empty nil slice as null
    if isinstance(a, bool) or isinstance(b, bool):
        return a is b if isinstance(a, bool) and isinstance(b, bool) else False
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        if isinstance(a, int) and isinstance(b, int):
            return a == b
        return math.isclose(float(a), float(b), rel_tol=tol, abs_tol=tol)
    if isinstance(a, list) and isinstance(b, list):
        return len(a) == len(b) and all(_eq(x, y, tol) for x, y in zip(a, b))
    return a == b


def short(v: Any, limit: int = 160) -> str:
    s = json.dumps(v)
    return s if len(s) <= limit else s[: limit - 1] + "…"


# ─────────────────────────────────────────────────────────────────────────────
# Literal generation for statically-typed languages
# ─────────────────────────────────────────────────────────────────────────────

def _str_lit(s: str) -> str:
    return json.dumps(s, ensure_ascii=True)


def _char_lit(c: str) -> str:
    c = (c or "\0")[0]
    esc = {"\\": "\\\\", "'": "\\'", "\n": "\\n", "\t": "\\t", "\0": "\\0"}
    return "'" + esc.get(c, c) + "'"


_JAVA_T = {"integer": "int", "long": "long", "double": "double", "boolean": "boolean", "string": "String", "character": "char"}
_JAVA_BOX = {"integer": "Integer", "long": "Long", "double": "Double", "boolean": "Boolean", "string": "String", "character": "Character"}


def _java_scalar(base: str, v: Any) -> str:
    if base == "string":
        return _str_lit(v)
    if base == "character":
        return _char_lit(v)
    if base == "boolean":
        return "true" if v else "false"
    if base == "long":
        return f"{int(v)}L"
    if base == "double":
        return repr(float(v))
    return str(int(v))


def java_type(t: str) -> str:
    base, depth, container = parse_type(t)
    if container == "list":
        inner = _JAVA_BOX[base]
        for _ in range(depth):
            inner = f"List<{inner}>"
        return inner
    return _JAVA_T[base] + "[]" * depth


def java_literal(t: str, v: Any) -> str:
    base, depth, container = parse_type(t)
    if depth == 0:
        return _java_scalar(base, v)
    if container == "list":
        return _java_list(base, depth, v)
    arr_t = _JAVA_T[base] + "[]" * depth
    return f"new {arr_t}{_java_arr_body(base, depth, v)}"


def _java_arr_body(base: str, depth: int, v: list) -> str:
    if depth == 1:
        return "{" + ", ".join(_java_scalar(base, x) for x in v) + "}"
    return "{" + ", ".join(_java_arr_body(base, depth - 1, x) for x in v) + "}"


def _java_list(base: str, depth: int, v: list) -> str:
    box = _JAVA_BOX[base]
    elem_t = box
    for _ in range(depth - 1):
        elem_t = f"List<{elem_t}>"
    if not v:
        return f"new ArrayList<{elem_t}>()"
    items = [_java_scalar(base, x) for x in v] if depth == 1 else [_java_list(base, depth - 1, x) for x in v]
    return f"new ArrayList<{elem_t}>(Arrays.<{elem_t}>asList({', '.join(items)}))"


_CPP_T = {"integer": "int", "long": "long long", "double": "double", "boolean": "bool", "string": "string", "character": "char"}


def cpp_type(t: str) -> str:
    base, depth, _ = parse_type(t)
    out = _CPP_T[base]
    for _ in range(depth):
        out = f"vector<{out}>"
    return out


def cpp_literal(t: str, v: Any) -> str:
    base, depth, _ = parse_type(t)

    def scalar(x: Any) -> str:
        if base == "string":
            return f"string({_str_lit(x)})"
        if base == "character":
            return _char_lit(x)
        if base == "boolean":
            return "true" if x else "false"
        if base == "long":
            return f"{int(x)}LL"
        if base == "double":
            return repr(float(x))
        return str(int(x))

    def body(x: Any, d: int) -> str:
        if d == 0:
            return scalar(x)
        return "{" + ", ".join(body(e, d - 1) for e in x) + "}"

    if depth == 0:
        return scalar(v)
    return f"{cpp_type(t)}{body(v, depth)}"


_GO_T = {"integer": "int", "long": "int64", "double": "float64", "boolean": "bool", "string": "string"}


def go_type(t: str) -> str:
    base, depth, _ = parse_type(t)
    return "[]" * depth + _GO_T[base]


def go_literal(t: str, v: Any) -> str:
    base, depth, _ = parse_type(t)

    def scalar(x: Any) -> str:
        if base == "string":
            return _str_lit(x)
        if base == "boolean":
            return "true" if x else "false"
        if base == "double":
            return repr(float(x))
        return str(int(x))

    def body(x: Any, d: int) -> str:
        if d == 0:
            return scalar(x)
        inner = "[]" * (d - 1) + _GO_T[base]
        return "[]" + inner + "{" + ", ".join(body(e, d - 1) for e in x) + "}"

    return body(v, depth)


# ─────────────────────────────────────────────────────────────────────────────
# Drivers
# ─────────────────────────────────────────────────────────────────────────────

PY_PRELUDE = (
    "from typing import *\nimport collections, heapq, bisect, math, itertools, functools, string, re\n"
    "from collections import *\nfrom heapq import *\nfrom functools import *\nfrom itertools import *\n"
)


def _driver_python(problem: dict, cases: list[dict]) -> str:
    fn = problem["func_name"]
    lines = [
        "",
        "# ───── test driver (generated) ─────",
        "import json as __j, time as __t, sys as __s",
        "__s.setrecursionlimit(100000)",
        "def __run(cid, args):",
        "    st = __t.perf_counter()",
        "    try:",
        f"        out = Solution().{fn}(*args)",
        "        ms = (__t.perf_counter() - st) * 1000",
        "        print('@@CASE %d %.3f OK %s' % (cid, ms, __j.dumps(out, separators=(',', ':'))), flush=True)",
        "    except BaseException as e:",
        "        ms = (__t.perf_counter() - st) * 1000",
        "        msg = ('%s: %s' % (type(e).__name__, e)).replace('\\n', ' ')[:300]",
        "        print('@@CASE %d %.3f ERR %s' % (cid, ms, msg), flush=True)",
    ]
    for c in cases:
        lines.append(f"__run({c['id']}, __j.loads({json.dumps(json.dumps(c['args']))}))")
    return "\n".join(lines) + "\n"


def _driver_js(problem: dict, cases: list[dict], ts: bool) -> str:
    fn = problem["func_name"]
    any_t = ": any" if ts else ""
    lines = [
        "",
        "// ───── test driver (generated) ─────",
        f"function __run(id{': number' if ts else ''}, args{': any[]' if ts else ''}) {{",
        f"  const now = () => (globalThis{' as any' if ts else ''}).performance.now();",
        "  const st = now();",
        "  try {",
        f"    const out{any_t} = ({fn} as any)(...args);" if ts else f"    const out = {fn}(...args);",
        "    console.log(`@@CASE ${id} ${(now() - st).toFixed(3)} OK ${JSON.stringify(out === undefined ? null : out)}`);",
        f"  }} catch (e{any_t}) {{",
        "    const msg = String((e && e.stack ? String(e.stack).split('\\n')[0] : e)).replace(/\\n/g, ' ').slice(0, 300);",
        "    console.log(`@@CASE ${id} ${(now() - st).toFixed(3)} ERR ${msg}`);",
        "  }",
        "}",
    ]
    for c in cases:
        lines.append(f"__run({c['id']}, JSON.parse({json.dumps(json.dumps(c['args']))}));")
    return "\n".join(lines) + "\n"


JAVA_SER = r"""
    static String __q(String s) {
        StringBuilder b = new StringBuilder("\"");
        for (char ch : s.toCharArray()) {
            if (ch == '"' || ch == '\\') b.append('\\').append(ch);
            else if (ch == '\n') b.append("\\n");
            else if (ch < 0x20) b.append(String.format("\\u%04x", (int) ch));
            else b.append(ch);
        }
        return b.append('"').toString();
    }
    static String __ser(Object o) {
        if (o == null) return "null";
        if (o instanceof String) return __q((String) o);
        if (o instanceof Character) return __q(String.valueOf(o));
        if (o instanceof Double || o instanceof Float) {
            double d = ((Number) o).doubleValue();
            return (Double.isNaN(d) || Double.isInfinite(d)) ? "null" : String.valueOf(d);
        }
        if (o instanceof Number || o instanceof Boolean) return String.valueOf(o);
        StringBuilder b = new StringBuilder("[");
        if (o instanceof java.util.Collection) {
            int i = 0;
            for (Object x : (java.util.Collection<?>) o) { if (i++ > 0) b.append(','); b.append(__ser(x)); }
        } else if (o.getClass().isArray()) {
            int n = java.lang.reflect.Array.getLength(o);
            for (int i = 0; i < n; i++) { if (i > 0) b.append(','); b.append(__ser(java.lang.reflect.Array.get(o, i))); }
        } else {
            return __q(String.valueOf(o));
        }
        return b.append(']').toString();
    }
"""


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
    body = re.sub(r"\bpublic\s+(?=(final\s+|abstract\s+)?class\b)", "", body)
    return imports, body


def _program_java(problem: dict, code: str, cases: list[dict]) -> str:
    fn = problem["func_name"]
    params = problem["params"]
    user_imports, body = _split_java_imports(code)
    imports = list(dict.fromkeys(["import java.util.*;", *user_imports]))
    calls = []
    for c in cases:
        decls = " ".join(f"{java_type(p['type'])} a{i} = {java_literal(p['type'], v)};" for i, (p, v) in enumerate(zip(params, c["args"])))
        argl = ", ".join(f"a{i}" for i in range(len(params)))
        calls.append(f"        __run({c['id']}, () -> {{ {decls} return new Solution().{fn}({argl}); }});")
    main = f"""
public class Main {{
    interface __Case {{ Object run() throws Exception; }}
{JAVA_SER}
    static void __run(int id, __Case f) {{
        long st = System.nanoTime();
        try {{
            String out = __ser(f.run());
            System.out.println("@@CASE " + id + " " + String.format(Locale.ROOT, "%.3f", (System.nanoTime() - st) / 1e6) + " OK " + out);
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


CPP_SER = r"""
static string __ser(int v) { return to_string(v); }
static string __ser(long v) { return to_string(v); }
static string __ser(long long v) { return to_string(v); }
static string __ser(unsigned v) { return to_string(v); }
static string __ser(double v) { if (std::isnan(v) || std::isinf(v)) return "null"; ostringstream s; s << setprecision(12) << v; return s.str(); }
static string __ser(bool v) { return v ? "true" : "false"; }
static string __ser(const string& v) {
    string o = "\"";
    for (char ch : v) { if (ch == '"' || ch == '\\') { o += '\\'; o += ch; } else if (ch == '\n') o += "\\n"; else o += ch; }
    return o + "\"";
}
static string __ser(const char* v) { return __ser(string(v)); }
static string __ser(char v) { return __ser(string(1, v)); }
template <typename T> static string __ser(const vector<T>& v) {
    string o = "[";
    for (size_t i = 0; i < v.size(); i++) { if (i) o += ','; o += __ser(static_cast<T>(v[i])); }
    return o + "]";
}
"""


def _program_cpp(problem: dict, code: str, cases: list[dict]) -> str:
    fn = problem["func_name"]
    params = problem["params"]
    calls = []
    for c in cases:
        decls = " ".join(f"{cpp_type(p['type'])} a{i} = {cpp_literal(p['type'], v)};" for i, (p, v) in enumerate(zip(params, c["args"])))
        argl = ", ".join(f"a{i}" for i in range(len(params)))
        calls.append(f"    __run({c['id']}, [&]() {{ {decls} Solution s; return __ser(s.{fn}({argl})); }});")
    return f"""#include <bits/stdc++.h>
using namespace std;
// ───── candidate code ─────
{code}
// ───── test driver (generated) ─────
{CPP_SER}
static void __run(int id, function<string()> f) {{
    auto st = chrono::steady_clock::now();
    auto ms = [&]() {{ return chrono::duration<double, milli>(chrono::steady_clock::now() - st).count(); }};
    try {{
        string out = f();
        printf("@@CASE %d %.3f OK %s\\n", id, ms(), out.c_str());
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


def _program_go(problem: dict, code: str, cases: list[dict]) -> str:
    fn = problem["func_name"]
    params = problem["params"]
    user_imports, body = _split_go(code)
    imports = list(dict.fromkeys(['"encoding/json"', '"fmt"', '"strings"', '"time"', *user_imports]))
    calls = []
    for c in cases:
        decls = "; ".join(f"var a{i} {go_type(p['type'])} = {go_literal(p['type'], v)}" for i, (p, v) in enumerate(zip(params, c["args"])))
        argl = ", ".join(f"a{i}" for i in range(len(params)))
        calls.append(f"\t__run({c['id']}, func() interface{{}} {{ {decls}; return {fn}({argl}) }})")
    return f"""package main

import (
{chr(10).join(chr(9) + i for i in imports)}
)

var _ = strings.Join

// ───── candidate code ─────
{body}
// ───── test driver (generated) ─────
func __run(id int, f func() interface{{}}) {{
\tst := time.Now()
\tms := func() float64 {{ return float64(time.Since(st).Nanoseconds()) / 1e6 }}
\tdefer func() {{
\t\tif r := recover(); r != nil {{
\t\t\tfmt.Printf("@@CASE %d %.3f ERR panic: %v\\n", id, ms(), r)
\t\t}}
\t}}()
\tout := f()
\tb, err := json.Marshal(out)
\tif err != nil {{
\t\tfmt.Printf("@@CASE %d %.3f ERR %v\\n", id, ms(), err)
\t\treturn
\t}}
\tfmt.Printf("@@CASE %d %.3f OK %s\\n", id, ms(), string(b))
}}

func main() {{
{chr(10).join(calls)}
}}
"""


TS_PRELUDE = '/// <reference lib="es2020" />\n'


def build_function_program(language: str, problem: dict, code: str, cases: list[dict]) -> str:
    if language == "python":
        return PY_PRELUDE + code + "\n" + _driver_python(problem, cases)
    if language == "javascript":
        return code + "\n" + _driver_js(problem, cases, ts=False)
    if language == "typescript":
        return TS_PRELUDE + code + "\n" + _driver_js(problem, cases, ts=True)
    if language == "java":
        return _program_java(problem, code, cases)
    if language == "cpp":
        return _program_cpp(problem, code, cases)
    if language == "go":
        return _program_go(problem, code, cases)
    raise ValueError(f"Unsupported language: {language}")


def parse_payload(payload: str) -> tuple[bool, Optional[Any]]:
    try:
        return True, json.loads(payload)
    except (ValueError, TypeError):
        return False, None
