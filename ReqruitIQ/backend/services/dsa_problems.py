"""
DSA problem bank for the mock-interview coding round.

Test cases live ONLY on the server: the browser sees the visible samples, never
the hidden cases, so a candidate can't hard-code answers. Every expected output
is computed by a reference implementation (no hand-typed expectations).

A problem is "class design" style (LeetCode-like op sequences):
    ops      [["LRUCache", [2]], ["put", [1, 1]], ["get", [1]], ...]
    expected [None, None, 1, ...]       (None for constructors / void methods)
plus one performance case run as a deterministic in-sandbox loop (Park–Miller
LCG, identical in every language) whose checksum must match the reference —
an O(n) solution times out there even if it passes the small cases.
"""

from __future__ import annotations

import random
from collections import OrderedDict
from typing import Any


class _ReferenceLRU:
    def __init__(self, capacity: int):
        self.cap = capacity
        self.d: OrderedDict[int, int] = OrderedDict()

    def get(self, key: int) -> int:
        if key not in self.d:
            return -1
        self.d.move_to_end(key)
        return self.d[key]

    def put(self, key: int, value: int) -> None:
        if key in self.d:
            self.d.move_to_end(key)
        self.d[key] = value
        if len(self.d) > self.cap:
            self.d.popitem(last=False)


def _expected(ops: list[list[Any]]) -> list[Any]:
    out: list[Any] = []
    obj = None
    for name, args in ops:
        if name == "LRUCache":
            obj = _ReferenceLRU(*args)
            out.append(None)
        elif name == "get":
            out.append(obj.get(*args))
        else:
            obj.put(*args)
            out.append(None)
    return out


def _random_ops(seed: int, n: int, capacity: int, key_space: int) -> list[list[Any]]:
    rng = random.Random(seed)
    ops: list[list[Any]] = [["LRUCache", [capacity]]]
    for _ in range(n):
        key = rng.randrange(key_space)
        if rng.random() < 0.5:
            ops.append(["put", [key, rng.randrange(1, 10_000)]])
        else:
            ops.append(["get", [key]])
    return ops


def lcg_checksum(n: int, capacity: int, key_space: int, seed: int) -> int:
    """Reference for the performance case — same loop the sandbox drivers run."""
    cache = _ReferenceLRU(capacity)
    x, total = seed, 0
    for _ in range(n):
        x = (x * 48271) % 2147483647
        key = x % key_space
        if ((x >> 8) & 1) == 0:   # op choice uses different bits than the key → puts and gets share keys
            cache.put(key, x % 1000)
        else:
            total += cache.get(key)
    return total


def _case(cid: int, name: str, ops: list, visible: bool, description: str) -> dict:
    return {"id": cid, "name": name, "visible": visible, "description": description, "ops": ops, "expected": _expected(ops)}


_LRU_CASES = [
    _case(1, "Basic Put & Get", [["LRUCache", [2]], ["put", [1, 1]], ["put", [2, 2]], ["get", [1]]], True,
          "capacity=2, put(1,1), put(2,2), get(1) → 1"),
    _case(2, "Evict LRU Node",
          [["LRUCache", [2]], ["put", [1, 1]], ["put", [2, 2]], ["get", [1]], ["put", [3, 3]], ["get", [2]]], True,
          "after get(1), put(3,3) must evict key 2 → get(2) = -1"),
    _case(3, "Recency Refresh on Access",
          [["LRUCache", [2]], ["put", [1, 1]], ["put", [2, 2]], ["get", [1]], ["put", [3, 3]], ["get", [2]],
           ["put", [4, 4]], ["get", [1]], ["get", [3]], ["get", [4]]], True,
          "LeetCode example: get(1), get(3), get(4) → [-1, 3, 4]"),
    _case(4, "Capacity of One", [["LRUCache", [1]], ["put", [2, 1]], ["get", [2]], ["put", [3, 2]], ["get", [2]], ["get", [3]]], False,
          "hidden"),
    _case(5, "Update Existing Key Refreshes Recency",
          [["LRUCache", [2]], ["put", [1, 1]], ["put", [2, 2]], ["put", [1, 10]], ["put", [3, 3]], ["get", [1]], ["get", [2]], ["get", [3]]], False,
          "hidden"),
    _case(6, "Overwrite Without Eviction",
          [["LRUCache", [2]], ["put", [2, 1]], ["put", [2, 2]], ["get", [2]], ["put", [1, 1]], ["put", [4, 1]], ["get", [2]]], False,
          "hidden"),
    _case(7, "Get On Empty Cache", [["LRUCache", [3]], ["get", [7]], ["get", [0]], ["put", [0, 0]], ["get", [0]]], False,
          "hidden"),
    _case(8, "Get Does Not Insert Missing Keys",
          [["LRUCache", [2]], ["get", [5]], ["put", [1, 1]], ["put", [2, 2]], ["get", [5]], ["get", [1]], ["get", [2]]], False,
          "hidden"),
    _case(9, "Randomised Small Key Space", _random_ops(11, 120, 3, 6), False, "hidden"),
    _case(10, "Randomised Medium Capacity", _random_ops(29, 150, 10, 25), False, "hidden"),
    _case(11, "Randomised Heavy Eviction", _random_ops(53, 150, 2, 40), False, "hidden"),
]

_PERF = {"n": 200_000, "capacity": 20_000, "key_space": 30_000, "seed": 42}
_PERF["expected"] = lcg_checksum(**_PERF)

PROBLEMS: dict[str, dict] = {
    "lru-cache": {
        "id": "lru-cache",
        "title": "Design LRU (Least Recently Used) Cache",
        "tag": "LeetCode 146",
        "time_target": "O(1) get, O(1) put",
        "space_target": "O(capacity)",
        "statement": (
            "Design a data structure that follows the constraints of a Least Recently Used (LRU) cache. "
            "Implement LRUCache(int capacity), int get(int key) returning -1 if absent, and "
            "void put(int key, int value) which evicts the least recently used key when capacity is exceeded. "
            "get and put must each run in O(1) average time."
        ),
        "class_name": "LRUCache",
        "methods": {"get": {"returns": "int"}, "put": {"returns": "void"}},
        "go_names": {"constructor": "Constructor", "get": "Get", "put": "Put"},
        "cases": _LRU_CASES,
        "perf": {**_PERF, "name": "Performance: 200,000 ops · capacity 20,000"},
    }
}


# ── Problems fetched from the web (see services/question_fetch_service.py) ────
import json as _json
import os as _os
import re as _re

BANK_DIR = _os.path.join(_os.path.dirname(_os.path.dirname(_os.path.abspath(__file__))), "data", "question_bank")
_PROBLEM_DIR = _os.path.join(BANK_DIR, "problems")
FETCHED: dict[str, dict] = {}


def register_problem(problem: dict, persist: bool = True) -> None:
    """Make a fetched problem runnable by the sandbox (and survive restarts)."""
    FETCHED[problem["id"]] = problem
    if persist:
        _os.makedirs(_PROBLEM_DIR, exist_ok=True)
        with open(_os.path.join(_PROBLEM_DIR, f"{problem['id']}.json"), "w") as f:
            _json.dump(problem, f, indent=1)


def get_problem(problem_id: str) -> dict | None:
    if problem_id in PROBLEMS:
        return PROBLEMS[problem_id]
    if problem_id in FETCHED:
        return FETCHED[problem_id]
    if not _re.fullmatch(r"[a-z0-9-]{1,120}", problem_id or ""):
        return None
    path = _os.path.join(_PROBLEM_DIR, f"{problem_id}.json")
    if _os.path.exists(path):
        with open(path) as f:
            FETCHED[problem_id] = _json.load(f)
        return FETCHED[problem_id]
    return None


def public_view(problem_id: str) -> dict:
    """What the browser is allowed to see (no hidden tests, no expected perf checksum)."""
    p = get_problem(problem_id)
    if p is None:
        raise KeyError(problem_id)
    if p.get("kind") == "function":
        return {
            "id": p["id"],
            "kind": "function",
            "title": p["title"],
            "tag": p["tag"],
            "difficulty": p.get("difficulty", ""),
            "topics": p.get("topics", []),
            "statement": p["statement"],
            "time_target": p.get("time_target", ""),
            "space_target": p.get("space_target", ""),
            "func_name": p["func_name"],
            "params": p["params"],
            "return_type": p["return_type"],
            "languages": p["languages"],
            "starter": p.get("starter", {}),
            "samples": [
                {"id": c["id"], "name": c["name"], "description": c["description"], "args": c["args"], "expected": c["expected"]}
                for c in p["cases"] if c["visible"]
            ],
            "hidden_count": sum(1 for c in p["cases"] if not c["visible"]),
            "perf_name": None,
            "source": p.get("source", {}),
        }
    return {
        "id": p["id"],
        "title": p["title"],
        "tag": p["tag"],
        "time_target": p["time_target"],
        "space_target": p["space_target"],
        "samples": [
            {"id": c["id"], "name": c["name"], "description": c["description"], "ops": c["ops"], "expected": c["expected"]}
            for c in p["cases"] if c["visible"]
        ],
        "hidden_count": sum(1 for c in p["cases"] if not c["visible"]),
        "perf_name": p["perf"]["name"],
    }
