"""
Generate VantaOS landing illustrations in the same soft-glass 3D style as /public/cards/*.webp:
pastel single-hue backgrounds, frosted rounded tiles with white rims and soft coloured shadows,
glowing connector paths, a glossy "sparkle" AI hub, small labelled pills.

Writes SVG sources + WebP renders (via headless Chromium) into <out_dir>.
"""
import sys, os, math, io
from pathlib import Path

OUT = Path(sys.argv[1])
OUT.mkdir(parents=True, exist_ok=True)

FONT = "-apple-system, 'SF Pro Display', 'Helvetica Neue', Inter, Arial, sans-serif"

PALETTES = {
    # bg top, bg bottom, accent, accent-dark, shadow
    "lilac":  ("#f3eefd", "#e4dafb", "#a98ae8", "#6d4fc4", "#8b6fd6"),
    "mint":   ("#e8f7f0", "#cfeee1", "#5cc79b", "#2f9a70", "#4fae8a"),
    "blush":  ("#fcefee", "#f6dcdc", "#ef9a8c", "#c8645a", "#d9837a"),
    "peri":   ("#e9eeff", "#cfd8ff", "#7d8cf2", "#4c58c4", "#6b78e0"),
    "peach":  ("#fdf3e8", "#f8e2cc", "#f0a868", "#c87a34", "#dd9555"),
    "sky":    ("#e9f5fd", "#cfe7f8", "#5fb2e6", "#2f7fb6", "#5aa0d4"),
    "warm":   ("#f7ece6", "#ecd8cf", "#7fc79c", "#3f9a68", "#c8a090"),
}


class Art:
    def __init__(self, w, h, pal):
        self.w, self.h = w, h
        self.p = PALETTES[pal]
        self.body: list[str] = []
        self.uid = 0

    def id(self, p="e"):
        self.uid += 1
        return f"{p}{self.uid}"

    def add(self, s):
        self.body.append(s)

    # ── primitives ──────────────────────────────────────────────────────────
    def glass(self, x, y, w, h, r=36, tint="#ffffff", opacity=0.72, rot=0, shadow=True):
        g = self.id("g")
        cx, cy = x + w / 2, y + h / 2
        sh = f'filter="url(#shadow)"' if shadow else ""
        self.add(f'''<g transform="rotate({rot} {cx} {cy})">
  <defs><linearGradient id="{g}" x1="0" y1="0" x2="0.4" y2="1">
    <stop offset="0" stop-color="#ffffff" stop-opacity="{min(1, opacity + 0.2)}"/>
    <stop offset="1" stop-color="{tint}" stop-opacity="{opacity}"/></linearGradient></defs>
  <rect x="{x}" y="{y + 10}" width="{w}" height="{h}" rx="{r}" fill="{self.p[4]}" opacity="0.10" {sh}/>
  <rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="url(#{g})" stroke="#ffffff" stroke-opacity="0.95" stroke-width="3" {sh}/>
  <rect x="{x + 6}" y="{y + 5}" width="{w - 12}" height="{min(h * 0.4, 70)}" rx="{r - 6}" fill="#ffffff" opacity="0.35"/>
''')
        return self

    def end(self):
        self.add("</g>")

    def bar(self, x, y, w, h=16, color="#d9d4e6", r=None, op=1):
        self.add(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r if r is not None else h / 2}" fill="{color}" opacity="{op}"/>')

    def text(self, x, y, s, size=34, color="#3a3352", weight=650, anchor="start", op=1):
        self.add(f'<text x="{x}" y="{y}" font-family="{FONT}" font-size="{size}" font-weight="{weight}" fill="{color}" '
                 f'text-anchor="{anchor}" opacity="{op}">{s}</text>')

    def pill(self, x, y, label, fill="#d8f5e6", color="#1f7a52", size=30, dot=None, w=None):
        tw = w or (len(label) * size * 0.56 + (44 if dot else 0) + 48)
        h = size * 1.9
        self.add(f'<rect x="{x}" y="{y}" width="{tw}" height="{h}" rx="{h / 2}" fill="{fill}" stroke="#ffffff" stroke-width="3" filter="url(#softshadow)"/>')
        tx = x + 24
        if dot:
            self.add(f'<circle cx="{x + 30}" cy="{y + h / 2}" r="{size * 0.32}" fill="{dot}" filter="url(#glow)"/>')
            tx += 26
        self.text(tx, y + h / 2 + size * 0.36, label, size=size, color=color, weight=700)
        return tw

    def connector(self, d, width=7):
        self.add(f'<path d="{d}" fill="none" stroke="#fff3cc" stroke-width="{width * 3}" stroke-linecap="round" opacity="0.55" filter="url(#bigglow)"/>')
        self.add(f'<path d="{d}" fill="none" stroke="#fffaf0" stroke-width="{width}" stroke-linecap="round"/>')

    def hub(self, cx, cy, s=150):
        a, ad = self.p[2], self.p[3]
        g = self.id("hub")
        self.add(f'''<defs><radialGradient id="{g}" cx="0.35" cy="0.3" r="0.9">
  <stop offset="0" stop-color="#ffffff"/><stop offset="0.55" stop-color="{a}" stop-opacity="0.55"/><stop offset="1" stop-color="{a}" stop-opacity="0.9"/></radialGradient></defs>
<rect x="{cx - s / 2 - 14}" y="{cy - s / 2 - 14}" width="{s + 28}" height="{s + 28}" rx="{s * 0.32}" fill="{a}" opacity="0.35" filter="url(#bigglow)"/>
<rect x="{cx - s / 2}" y="{cy - s / 2}" width="{s}" height="{s}" rx="{s * 0.28}" fill="url(#{g})" stroke="#ffffff" stroke-width="4" filter="url(#shadow)"/>''')
        self.star(cx, cy, s * 0.26)

    def star(self, cx, cy, r, color="#ffffff"):
        k = r * 0.2
        d = (f"M{cx},{cy - r} C{cx + k},{cy - k} {cx + k},{cy - k} {cx + r},{cy} C{cx + k},{cy + k} {cx + k},{cy + k} {cx},{cy + r} "
             f"C{cx - k},{cy + k} {cx - k},{cy + k} {cx - r},{cy} C{cx - k},{cy - k} {cx - k},{cy - k} {cx},{cy - r} Z")
        self.add(f'<path d="{d}" fill="{color}" filter="url(#glow)"/>')

    def icon_tile(self, x, y, s, kind, color=None, bg=None):
        color = color or self.p[3]
        bg = bg or self.p[2]
        self.add(f'<rect x="{x}" y="{y}" width="{s}" height="{s}" rx="{s * 0.26}" fill="{bg}" opacity="0.28"/>')
        self.icon(x + s / 2, y + s / 2, s * 0.62, kind, color)

    def icon(self, cx, cy, s, kind, color):
        h = s / 2
        if kind == "person":
            self.add(f'<circle cx="{cx}" cy="{cy - h * 0.35}" r="{h * 0.36}" fill="{color}"/>'
                     f'<path d="M{cx - h * 0.72},{cy + h * 0.78} Q{cx - h * 0.7},{cy + h * 0.12} {cx},{cy + h * 0.12} Q{cx + h * 0.7},{cy + h * 0.12} {cx + h * 0.72},{cy + h * 0.78} Z" fill="{color}"/>')
        elif kind == "brief":
            self.add(f'<rect x="{cx - h}" y="{cy - h * 0.45}" width="{s}" height="{h * 1.35}" rx="{h * 0.22}" fill="{color}"/>'
                     f'<rect x="{cx - h * 0.4}" y="{cy - h * 0.8}" width="{h * 0.8}" height="{h * 0.5}" rx="{h * 0.12}" fill="none" stroke="{color}" stroke-width="{h * 0.16}"/>'
                     f'<circle cx="{cx}" cy="{cy + h * 0.12}" r="{h * 0.12}" fill="#ffffff"/>')
        elif kind == "building":
            self.add(f'<rect x="{cx - h * 0.75}" y="{cy - h * 0.9}" width="{h * 1.1}" height="{h * 1.8}" rx="{h * 0.1}" fill="{color}"/>'
                     f'<rect x="{cx + h * 0.25}" y="{cy - h * 0.3}" width="{h * 0.6}" height="{h * 1.2}" rx="{h * 0.08}" fill="{color}" opacity="0.7"/>')
            for i in range(3):
                for j in range(2):
                    self.add(f'<rect x="{cx - h * 0.55 + j * h * 0.42}" y="{cy - h * 0.65 + i * h * 0.45}" width="{h * 0.24}" height="{h * 0.24}" rx="{h * 0.04}" fill="#ffffff" opacity="0.85"/>')
        elif kind == "mail":
            self.add(f'<rect x="{cx - h}" y="{cy - h * 0.7}" width="{s}" height="{h * 1.4}" rx="{h * 0.18}" fill="{color}"/>'
                     f'<path d="M{cx - h * 0.85},{cy - h * 0.5} L{cx},{cy + h * 0.15} L{cx + h * 0.85},{cy - h * 0.5}" fill="none" stroke="#ffffff" stroke-width="{h * 0.14}" stroke-linecap="round" stroke-linejoin="round"/>')
        elif kind == "check":
            self.add(f'<circle cx="{cx}" cy="{cy}" r="{h}" fill="{color}"/>'
                     f'<path d="M{cx - h * 0.45},{cy} L{cx - h * 0.1},{cy + h * 0.35} L{cx + h * 0.5},{cy - h * 0.35}" fill="none" stroke="#ffffff" stroke-width="{h * 0.22}" stroke-linecap="round" stroke-linejoin="round"/>')
        elif kind == "calendar":
            self.add(f'<rect x="{cx - h}" y="{cy - h * 0.75}" width="{s}" height="{h * 1.7}" rx="{h * 0.22}" fill="{color}"/>'
                     f'<rect x="{cx - h * 0.8}" y="{cy - h * 0.25}" width="{h * 1.6}" height="{h * 1.0}" rx="{h * 0.12}" fill="#ffffff" opacity="0.9"/>'
                     f'<rect x="{cx - h * 0.55}" y="{cy - h * 1.0}" width="{h * 0.18}" height="{h * 0.5}" rx="{h * 0.09}" fill="{color}"/>'
                     f'<rect x="{cx + h * 0.37}" y="{cy - h * 1.0}" width="{h * 0.18}" height="{h * 0.5}" rx="{h * 0.09}" fill="{color}"/>')
        elif kind == "doc":
            self.add(f'<rect x="{cx - h * 0.75}" y="{cy - h}" width="{h * 1.5}" height="{s}" rx="{h * 0.16}" fill="{color}"/>')
            for i in range(3):
                self.add(f'<rect x="{cx - h * 0.5}" y="{cy - h * 0.55 + i * h * 0.45}" width="{h * (1.0 if i < 2 else 0.6)}" height="{h * 0.16}" rx="{h * 0.08}" fill="#ffffff" opacity="0.9"/>')
        elif kind == "mic":
            self.add(f'<rect x="{cx - h * 0.32}" y="{cy - h}" width="{h * 0.64}" height="{h * 1.2}" rx="{h * 0.32}" fill="{color}"/>'
                     f'<path d="M{cx - h * 0.6},{cy - h * 0.05} Q{cx - h * 0.6},{cy + h * 0.6} {cx},{cy + h * 0.6} Q{cx + h * 0.6},{cy + h * 0.6} {cx + h * 0.6},{cy - h * 0.05}" fill="none" stroke="{color}" stroke-width="{h * 0.14}" stroke-linecap="round"/>'
                     f'<rect x="{cx - h * 0.07}" y="{cy + h * 0.6}" width="{h * 0.14}" height="{h * 0.35}" fill="{color}"/>')
        elif kind == "code":
            self.add(f'<path d="M{cx - h * 0.35},{cy - h * 0.55} L{cx - h * 0.9},{cy} L{cx - h * 0.35},{cy + h * 0.55}" fill="none" stroke="{color}" stroke-width="{h * 0.2}" stroke-linecap="round" stroke-linejoin="round"/>'
                     f'<path d="M{cx + h * 0.35},{cy - h * 0.55} L{cx + h * 0.9},{cy} L{cx + h * 0.35},{cy + h * 0.55}" fill="none" stroke="{color}" stroke-width="{h * 0.2}" stroke-linecap="round" stroke-linejoin="round"/>')
        elif kind == "pin":
            self.add(f'<path d="M{cx},{cy + h} C{cx - h},{cy} {cx - h * 0.8},{cy - h} {cx},{cy - h} C{cx + h * 0.8},{cy - h} {cx + h},{cy} {cx},{cy + h} Z" fill="{color}"/>'
                     f'<circle cx="{cx}" cy="{cy - h * 0.25}" r="{h * 0.3}" fill="#ffffff"/>')
        elif kind == "bolt":
            self.add(f'<path d="M{cx + h * 0.15},{cy - h} L{cx - h * 0.6},{cy + h * 0.1} L{cx - h * 0.05},{cy + h * 0.1} L{cx - h * 0.2},{cy + h} L{cx + h * 0.6},{cy - h * 0.15} L{cx + h * 0.05},{cy - h * 0.15} Z" fill="{color}"/>')

    def face(self, cx, cy, s, skin="#f1c9ae", hair="#3a2f3f", shirt=None, clip=None):
        shirt = shirt or self.p[2]
        if clip:
            c = self.id("clip")
            x, y, w, h, r = clip
            self.add(f'<defs><clipPath id="{c}"><rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}"/></clipPath></defs><g clip-path="url(#{c})">')
        self.add(f'<path d="M{cx - s * 0.9},{cy + s * 1.25} Q{cx - s * 0.85},{cy + s * 0.45} {cx},{cy + s * 0.42} Q{cx + s * 0.85},{cy + s * 0.45} {cx + s * 0.9},{cy + s * 1.25} Z" fill="{shirt}"/>'
                 f'<circle cx="{cx}" cy="{cy - s * 0.12}" r="{s * 0.46}" fill="{skin}"/>'
                 f'<path d="M{cx - s * 0.48},{cy - s * 0.12} Q{cx - s * 0.5},{cy - s * 0.72} {cx},{cy - s * 0.66} Q{cx + s * 0.52},{cy - s * 0.7} {cx + s * 0.48},{cy - s * 0.15} Q{cx + s * 0.2},{cy - s * 0.42} {cx - s * 0.48},{cy - s * 0.12} Z" fill="{hair}"/>')
        if clip:
            self.add("</g>")

    def svg(self):
        top, bot, acc, accd, shc = self.p
        return f'''<svg xmlns="http://www.w3.org/2000/svg" width="{self.w}" height="{self.h}" viewBox="0 0 {self.w} {self.h}">
<defs>
  <linearGradient id="bg" x1="0" y1="0" x2="0.3" y2="1"><stop offset="0" stop-color="{top}"/><stop offset="1" stop-color="{bot}"/></linearGradient>
  <radialGradient id="bloom" cx="0.5" cy="0.45" r="0.6"><stop offset="0" stop-color="#ffffff" stop-opacity="0.55"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></radialGradient>
  <filter id="shadow" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="22" stdDeviation="26" flood-color="{shc}" flood-opacity="0.28"/></filter>
  <filter id="softshadow" x="-30%" y="-50%" width="160%" height="220%"><feDropShadow dx="0" dy="8" stdDeviation="10" flood-color="{shc}" flood-opacity="0.22"/></filter>
  <filter id="glow" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  <filter id="bigglow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="14"/></filter>
</defs>
<rect width="100%" height="100%" fill="url(#bg)"/>
<rect width="100%" height="100%" fill="url(#bloom)"/>
{"".join(self.body)}
</svg>'''


W, H = 1500, 1000
arts: dict[str, Art] = {}

# ── 1. Interview Arena (lilac): candidate tile + face scan, Alex waveform, sandbox tests ──
a = Art(W, H, "lilac")
a.glass(180, 190, 560, 470, r=44)
a.add('<rect x="215" y="225" width="490" height="330" rx="28" fill="#e9e1fb"/>')
a.face(460, 390, 150, shirt="#b9a3ee", clip=(215, 225, 490, 330, 28))
for (x, y, dx, dy) in [(330, 260, 1, 1), (590, 260, -1, 1), (330, 520, 1, -1), (590, 520, -1, -1)]:
    a.add(f'<path d="M{x},{y + dy * 46} L{x},{y} L{x + dx * 46},{y}" fill="none" stroke="#ffffff" stroke-width="9" stroke-linecap="round"/>')
a.pill(230, 575, "Face verified", dot="#34c77b", size=28)
a.end()
a.connector("M740,420 C820,420 840,420 905,420")
a.hub(980, 420, 140)
a.connector("M1050,380 C1120,330 1140,300 1185,300")
a.connector("M1050,460 C1120,520 1140,560 1185,560")
a.glass(1150, 200, 250, 200, r=34)
a.icon_tile(1176, 226, 70, "mic")
for i, hgt in enumerate([22, 46, 32, 60, 40, 54, 26]):
    a.bar(1268 + i * 16, 261 - hgt / 2, 9, hgt, color="#a98ae8", r=4.5)
a.text(1178, 365, "Alex · listening", size=26, color="#5b4a8a")
a.end()
a.glass(1150, 470, 240, 190, r=34)
for i, w_ in enumerate([150, 110, 170, 90]):
    a.bar(1180, 505 + i * 30, w_, 14, color="#cfc3f1")
a.pill(1172, 615, "9/9 tests", fill="#d8f5e6", color="#1f7a52", size=24, dot="#34c77b")
a.end()
a.pill(560, 120, "AI Mock Interview", fill="#ffffff", color="#5b4a8a", size=30, dot="#a98ae8")
arts["interview-arena"] = a

# ── 2. Job Discovery (mint): magnifier over matched jobs ──
a = Art(W, H, "mint")
for i, (x, y, rot, pct, fill, col) in enumerate([
        (760, 170, 4, "68%", "#fde8cf", "#a86a2a"), (680, 300, 2, "81%", "#fde8cf", "#a86a2a"), (590, 440, -1, "94% Match", "#d4f3e3", "#1f7a52")]):
    a.glass(x, y, 560, 230, r=38, rot=rot, tint="#fff7f5")
    a.icon_tile(x + 34, y + 40, 96, "brief", color="#ee8f7a", bg="#f6b8a8")
    a.bar(x + 160, y + 60, 240, 18, color="#dcd6d6")
    a.bar(x + 160, y + 98, 170, 18, color="#e6e0e0")
    if i == 2:
        a.icon(x + 175, y + 165, 34, "pin", "#5cc79b")
        a.bar(x + 200, y + 158, 110, 14, color="#e6e0e0")
        a.pill(x + 560 - (len(pct) * 30 * 0.56 + 48) - 30, y + 140, pct, fill=fill, color=col, size=30)
    else:
        a.pill(x + 560 - (len(pct) * 30 * 0.56 + 48) - 26, y + 26, pct, fill=fill, color=col, size=28)
    a.end()
# magnifier
a.add('<circle cx="430" cy="420" r="170" fill="#ffffff" opacity="0.35" stroke="#ffffff" stroke-width="16" filter="url(#shadow)"/>')
a.add('<circle cx="430" cy="420" r="150" fill="none" stroke="#5cc79b" stroke-width="10" opacity="0.6"/>')
a.add('<rect x="540" y="560" width="190" height="56" rx="28" fill="#5cc79b" transform="rotate(42 540 560)" filter="url(#shadow)"/>')
a.star(430, 420, 54)
a.pill(230, 790, "Autonomous job match", fill="#ffffff", color="#2f7a5c", size=30, dot="#34c77b")
arts["job-discovery"] = a

# ── 3. Company Intel (lilac-soft/peri): company → prep pack → roadmap target ──
a = Art(W, H, "peri")
a.glass(150, 330, 300, 300, r=46)
a.icon_tile(225, 380, 150, "building")
a.text(300, 590, "Company", size=32, color="#3d4380", anchor="middle")
a.end()
a.connector("M450,480 C520,480 540,480 590,480")
a.hub(660, 480, 130)
a.connector("M725,480 C770,480 780,480 820,480")
a.glass(820, 220, 420, 540, r=46)
a.icon_tile(850, 250, 80, "doc")
a.text(950, 305, "Prep Pack", size=36, color="#2f3570", weight=750)
for i, (lbl, done) in enumerate([("Study topics", True), ("Real questions", True), ("Values & STAR", False), ("Mock rounds", False)]):
    yy = 370 + i * 90
    a.add(f'<rect x="850" y="{yy}" width="360" height="70" rx="35" fill="{"#d8f5e6" if done else "#ffffff"}" opacity="0.95" stroke="#ffffff" stroke-width="3"/>')
    if done:
        a.icon(888, yy + 35, 40, "check", "#34c77b")
    else:
        a.add(f'<circle cx="888" cy="{yy + 35}" r="20" fill="none" stroke="#9aa3e8" stroke-width="5"/>')
    a.text(925, yy + 46, lbl, size=28, color="#3d4380")
a.end()
a.connector("M1240,560 C1290,560 1300,450 1330,400")
a.add('<circle cx="1360" cy="330" r="80" fill="#ffffff" stroke="#ffffff" stroke-width="4" filter="url(#shadow)"/>'
      '<circle cx="1360" cy="330" r="60" fill="#c9d0ff"/><circle cx="1360" cy="330" r="40" fill="#ffffff"/><circle cx="1360" cy="330" r="20" fill="#7d8cf2"/>')
a.pill(560, 110, "Company intelligence", fill="#ffffff", color="#3d4380", size=30, dot="#7d8cf2")
arts["company-intel"] = a

# ── 4. Cold Outreach (blush): personalised mail → recruiters → reply ──
a = Art(W, H, "blush")
a.glass(170, 330, 420, 320, r=46, rot=-6)
a.icon_tile(210, 370, 110, "mail", color="#e2786a", bg="#f5b0a5")
a.bar(350, 390, 190, 18, color="#e8d6d4")
a.bar(350, 428, 140, 18, color="#efe1df")
for i, w_ in enumerate([330, 300, 250]):
    a.bar(210, 520 + i * 34, w_, 16, color="#efe1df")
a.end()
a.connector("M600,470 C700,470 720,470 790,470")
a.hub(860, 470, 130)
for (yy, name) in [(230, "Recruiter"), (470, "Hiring Manager"), (710, "Team Lead")]:
    a.connector(f"M925,470 C1000,470 1010,{yy} 1080,{yy}", width=6)
    a.add(f'<circle cx="1120" cy="{yy}" r="56" fill="#ffffff" stroke="#ffffff" stroke-width="4" filter="url(#shadow)"/>')
    a.icon(1120, yy + 4, 62, "person", "#e2786a")
    a.text(1195, yy + 10, name, size=30, color="#7a3f3a")
a.glass(1010, 790, 360, 110, r=40)
a.text(1050, 860, "“Let’s set up a call!”", size=30, color="#7a3f3a", weight=700)
a.end()
a.pill(190, 160, "3 replies · 12 sent", fill="#ffffff", color="#7a3f3a", size=30, dot="#34c77b")
arts["cold-outreach"] = a

# ── 5. Resume Intel (peach): resume skills → gap bars → project idea ──
a = Art(W, H, "peach")
a.glass(160, 170, 440, 620, r=46, rot=-4)
a.icon_tile(200, 210, 110, "person", color="#e08a3c", bg="#f5c08c")
a.bar(330, 230, 200, 20, color="#ecdcc9")
a.bar(330, 270, 150, 18, color="#f2e5d6")
for i, (chip, ok) in enumerate([("Python", True), ("SQL", True), ("Kubernetes", False), ("System Design", False)]):
    yy = 370 + i * 88
    a.add(f'<rect x="200" y="{yy}" width="{60 + len(chip) * 17}" height="62" rx="31" fill="{"#d8f5e6" if ok else "#fde3cf"}" stroke="#ffffff" stroke-width="3"/>')
    a.text(225, yy + 41, chip, size=27, color="#1f7a52" if ok else "#a3561c", weight=700)
a.end()
a.connector("M600,470 C670,470 690,470 740,470")
a.hub(810, 470, 130)
a.connector("M875,470 C920,470 930,400 960,370")
a.glass(950, 200, 400, 330, r=42)
a.text(985, 260, "Skill gaps", size=32, color="#6a3f17", weight=750)
for i, (lbl, v, c) in enumerate([("Cloud", 0.42, "#f0a868"), ("DSA", 0.78, "#5cc79b"), ("Design", 0.55, "#f0a868")]):
    yy = 300 + i * 70
    a.text(985, yy + 30, lbl, size=24, color="#8a5a30")
    a.bar(1110, yy + 10, 200, 26, color="#f3e6d8")
    a.bar(1110, yy + 10, 200 * v, 26, color=c)
a.end()
a.glass(980, 600, 360, 150, r=40)
a.icon_tile(1005, 630, 90, "bolt", color="#e08a3c", bg="#f5c08c")
a.text(1115, 670, "Project idea", size=30, color="#6a3f17", weight=750)
a.text(1115, 712, "+ K8s scheduler", size=24, color="#8a5a30")
a.end()
arts["resume-intel"] = a

# ── 6. Mission Control (peri): fit dial + kanban + streak ──
a = Art(W, H, "peri")
a.glass(150, 170, 1200, 660, r=50)
# dial
cx, cy, r = 430, 520, 190
a.add(f'<path d="M{cx - r},{cy} A{r},{r} 0 0 1 {cx + r},{cy}" fill="none" stroke="#e1e5ff" stroke-width="34" stroke-linecap="round"/>')
ang = math.pi * (1 - 0.82)
ex, ey = cx + r * math.cos(ang), cy - r * math.sin(ang)
a.add(f'<path d="M{cx - r},{cy} A{r},{r} 0 0 1 {ex:.1f},{ey:.1f}" fill="none" stroke="#7d8cf2" stroke-width="34" stroke-linecap="round" filter="url(#glow)"/>')
a.text(cx, cy - 30, "82", size=110, color="#2f3570", weight=800, anchor="middle")
a.text(cx, cy + 30, "Placement readiness", size=26, color="#5a62a8", anchor="middle")
# kanban
for i, (col, items, c) in enumerate([("Applied", 3, "#c9d0ff"), ("Interview", 2, "#ffd9a8"), ("Offer", 1, "#c8f0dc")]):
    x = 720 + i * 200
    a.text(x, 260, col, size=26, color="#3d4380", weight=750)
    for j in range(items):
        a.add(f'<rect x="{x}" y="{285 + j * 110}" width="175" height="92" rx="20" fill="#ffffff" stroke="#ffffff" stroke-width="3" filter="url(#softshadow)"/>')
        a.bar(x + 18, 305 + j * 110, 110, 14, color=c)
        a.bar(x + 18, 333 + j * 110, 80, 12, color="#e6e8f5")
a.pill(720, 680, "Next: Google · Round 4 in 2 days", fill="#ffffff", color="#3d4380", size=26, dot="#f0a868")
a.end()
arts["mission-control"] = a

# ── 7. Priority Engine (sky): weighted daily plan ──
a = Art(W, H, "sky")
a.glass(170, 260, 300, 330, r=46)
a.icon_tile(245, 320, 150, "calendar")
a.text(320, 540, "Today", size=34, color="#235a82", anchor="middle", weight=750)
a.end()
a.connector("M470,425 C530,425 545,425 590,425")
a.hub(660, 425, 130)
a.connector("M725,425 C770,425 780,425 810,425")
a.glass(810, 170, 520, 640, r=46)
a.text(850, 240, "Priority plan", size=36, color="#1f4d70", weight=750)
for i, (task, wgt, c) in enumerate([("Placement drive prep", "10", "#ef9a8c"), ("Aptitude mock", "8", "#f0a868"),
                                     ("DBMS revision", "6", "#5fb2e6"), ("Internship form", "5", "#5cc79b"), ("Assignment", "2", "#b8c6d8")]):
    yy = 280 + i * 100
    a.add(f'<rect x="850" y="{yy}" width="440" height="80" rx="24" fill="#ffffff" opacity="0.95" stroke="#ffffff" stroke-width="3" filter="url(#softshadow)"/>')
    a.add(f'<rect x="868" y="{yy + 18}" width="44" height="44" rx="14" fill="{c}"/>')
    a.text(890, yy + 50, wgt, size=24, color="#ffffff", anchor="middle", weight=800)
    a.text(935, yy + 50, task, size=27, color="#1f4d70")
a.end()
a.pill(190, 680, "Weighted by interview impact", fill="#ffffff", color="#235a82", size=28, dot="#5fb2e6")
arts["priority-engine"] = a

# ── People-section scenes ─────────────────────────────────────────────────
# s0 (~1.41): live call — candidate + Alex
a = Art(1410, 1000, "lilac")
a.glass(110, 170, 560, 560, r=46)
a.add('<rect x="145" y="205" width="490" height="420" rx="30" fill="#e9e1fb"/>')
a.face(390, 400, 160, shirt="#b9a3ee", clip=(145, 205, 490, 420, 30))
a.pill(160, 650, "You", fill="#ffffff", color="#5b4a8a", size=28)
a.end()
a.glass(740, 170, 560, 560, r=46)
a.add('<rect x="775" y="205" width="490" height="420" rx="30" fill="#ece6ff"/>')
a.hub(1020, 380, 170)
for i, hgt in enumerate([30, 64, 44, 90, 58, 76, 36, 60, 28]):
    a.bar(930 + i * 22, 540 + (90 - hgt) / 2, 12, hgt, color="#a98ae8", r=6)
a.pill(790, 650, "Alex · AI interviewer", fill="#ffffff", color="#5b4a8a", size=28)
a.end()
a.pill(560, 80, "LIVE", fill="#ffe1e1", color="#c0392b", size=30, dot="#ef4444")
arts["scene-live-call"] = a

# s1 (portrait 0.83): final fit scorecard
a = Art(830, 1000, "mint")
a.glass(90, 110, 650, 780, r=50)
cx, cy, r = 415, 400, 190
a.add(f'<path d="M{cx - r},{cy} A{r},{r} 0 0 1 {cx + r},{cy}" fill="none" stroke="#dcefe6" stroke-width="34" stroke-linecap="round"/>')
ang = math.pi * (1 - 0.82)
ex, ey = cx + r * math.cos(ang), cy - r * math.sin(ang)
a.add(f'<path d="M{cx - r},{cy} A{r},{r} 0 0 1 {ex:.1f},{ey:.1f}" fill="none" stroke="#5cc79b" stroke-width="34" stroke-linecap="round" filter="url(#glow)"/>')
a.text(cx, cy - 30, "82", size=120, color="#1f5a43", weight=800, anchor="middle")
a.text(cx, cy + 30, "Final fit · Hire", size=30, color="#2f7a5c", anchor="middle", weight=700)
for i, (lbl, v) in enumerate([("Aptitude", 0.75), ("DSA", 0.88), ("Tech", 0.8), ("Culture", 0.84)]):
    yy = 500 + i * 85
    a.text(150, yy + 32, lbl, size=28, color="#2f5d4b")
    a.bar(320, yy + 10, 340, 28, color="#e3f3ec")
    a.bar(320, yy + 10, 340 * v, 28, color="#5cc79b")
a.end()
arts["scene-scorecard"] = a

# s2 (~1.29): sandbox — tests passed
a = Art(1290, 1000, "peri")
a.glass(130, 160, 1030, 620, r=46)
a.add('<rect x="165" y="195" width="960" height="360" rx="26" fill="#2b2f55"/>')
for i, (w_, c) in enumerate([(380, "#8fa0ff"), (520, "#c9d0ff"), (300, "#ffd28a"), (460, "#c9d0ff"), (240, "#8ee0b8")]):
    a.bar(215 + (40 if i in (1, 2, 3) else 0), 240 + i * 58, w_, 20, color=c, op=0.9)
a.icon(1035, 270, 70, "code", "#8fa0ff")
a.pill(170, 600, "All tests passed · 9/9", fill="#d8f5e6", color="#1f7a52", size=32, dot="#34c77b")
a.pill(170, 690, "O(n) · Python", fill="#ffffff", color="#3d4380", size=28)
a.end()
a.add('<circle cx="1060" cy="660" r="80" fill="#34c77b" filter="url(#shadow)"/>')
a.icon(1060, 660, 120, "check", "#34c77b")
arts["scene-sandbox"] = a

# ── write + render ─────────────────────────────────────────────────────────
from playwright.sync_api import sync_playwright
from PIL import Image

with sync_playwright() as p:
    browser = p.chromium.launch()
    for name, art in arts.items():
        svg = art.svg()
        (OUT / f"{name}.svg").write_text(svg)
        page = browser.new_page(viewport={"width": art.w, "height": art.h}, device_scale_factor=1)
        page.set_content(f'<html><body style="margin:0">{svg}</body></html>')
        png = page.screenshot(full_page=False, omit_background=False)
        page.close()
        Image.open(io.BytesIO(png)).convert("RGB").save(OUT / f"{name}.webp", "WEBP", quality=88, method=6)
        print(name, (OUT / f"{name}.webp").stat().st_size // 1024, "KB")
    browser.close()
