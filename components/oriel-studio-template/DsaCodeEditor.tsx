import React, { useCallback, useEffect, useRef } from "react"

/**
 * Type-only code editor for the DSA round.
 *
 * Pasting, drag-and-drop and bulk text injection are blocked (each attempt is
 * reported through `onViolation`), so the solution has to be typed. Because of
 * that, typing is made comfortable: Tab / Shift+Tab indentation, auto-indent on
 * Enter (extra level after ":" or "{"), auto-dedent when typing "}" and
 * ⌘/Ctrl+Enter to run.
 */

export type ViolationKind = "paste" | "drop" | "bulk_insert"

interface Props {
  value: string
  onChange: (value: string) => void
  language: string
  onRun?: () => void
  onViolation?: (kind: ViolationKind, chars: number) => void
  onTyped?: (chars: number) => void
  disabled?: boolean
}

// Longest single insertion we accept from the keyboard (IME composition is exempt).
const MAX_TYPED_CHUNK = 12

const INDENT: Record<string, string> = {
  python: "    ",
  javascript: "  ",
  typescript: "  ",
  java: "    ",
  cpp: "    ",
  go: "\t",
}

export default function DsaCodeEditor({ value, onChange, language, onRun, onViolation, onTyped, disabled }: Props) {
  const taRef = useRef<HTMLTextAreaElement>(null)
  const gutterRef = useRef<HTMLDivElement>(null)
  const indent = INDENT[language] ?? "    "
  const lineCount = Math.max(1, value.split("\n").length)

  const block = useCallback(
    (e: React.SyntheticEvent, kind: ViolationKind, chars: number) => {
      e.preventDefault()
      e.stopPropagation()
      onViolation?.(kind, chars)
    },
    [onViolation]
  )

  // Native `beforeinput` (React's onBeforeInput polyfill has no inputType).
  const violationRef = useRef(onViolation)
  const typedRef = useRef(onTyped)
  violationRef.current = onViolation
  typedRef.current = onTyped
  useEffect(() => {
    const ta = taRef.current
    if (!ta) return
    const handler = (ev: Event) => {
      if (selfInsert.current) return
      const native = ev as InputEvent
      const type = native.inputType || ""
      const data = native.data ?? ""
      const reject = (kind: ViolationKind) => {
        ev.preventDefault()
        violationRef.current?.(kind, data.length)
      }
      if (type === "insertFromPaste" || type === "insertFromPasteAsQuotation") return reject("paste")
      if (type === "insertFromDrop") return reject("drop")
      if (type === "insertReplacementText" && data.length > MAX_TYPED_CHUNK) return reject("bulk_insert")
      if (type === "insertText" && !native.isComposing && data.length > MAX_TYPED_CHUNK) return reject("bulk_insert")
      if (type === "insertText" && data) typedRef.current?.(data.length)
    }
    ta.addEventListener("beforeinput", handler)
    return () => ta.removeEventListener("beforeinput", handler)
  }, [])

  // Edits go through the browser's own editing pipeline (execCommand) so they read the live DOM
  // value (never a stale render), keep native undo/redo, and fire a normal input → onChange.
  const selfInsert = useRef(false)
  const replaceRange = (ta: HTMLTextAreaElement, from: number, to: number, text: string, caretStart?: number, caretEnd?: number) => {
    ta.setSelectionRange(from, to)
    selfInsert.current = true
    const ok = document.execCommand("insertText", false, text)
    selfInsert.current = false
    if (!ok) {
      ta.setRangeText(text, from, to, "end")
      ta.dispatchEvent(new Event("input", { bubbles: true }))
      onChange(ta.value)
    }
    if (caretStart != null) ta.setSelectionRange(caretStart, caretEnd ?? caretStart)
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const ta = e.currentTarget
    const text = ta.value
    const { selectionStart: start, selectionEnd: end } = ta

    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault()
      onRun?.()
      return
    }

    if (e.key === "Tab") {
      e.preventDefault()
      const lineStart = text.lastIndexOf("\n", start - 1) + 1
      const multiLine = start !== end && text.slice(start, end).includes("\n")
      if (e.shiftKey || multiLine) {
        const blockEnd = text.indexOf("\n", end > start ? end - 1 : end)
        const stop = blockEnd === -1 ? text.length : blockEnd
        const lines = text.slice(lineStart, stop).split("\n")
        if (e.shiftKey) {
          let firstCut = 0
          const out = lines.map((line, i) => {
            const cut = line.match(/^(\t| {1,4})/)?.[0].length ?? 0
            if (i === 0) firstCut = cut
            return line.slice(cut)
          })
          const joined = out.join("\n")
          replaceRange(ta, lineStart, stop, joined, Math.max(lineStart, start - firstCut), multiLine ? lineStart + joined.length : Math.max(lineStart, start - firstCut))
        } else {
          const joined = lines.map((l) => indent + l).join("\n")
          replaceRange(ta, lineStart, stop, joined, start + indent.length, lineStart + joined.length)
        }
      } else {
        replaceRange(ta, start, end, indent)
      }
      onTyped?.(1)
      return
    }

    if (e.key === "Enter" && !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey) {
      e.preventDefault()
      const lineStart = text.lastIndexOf("\n", start - 1) + 1
      const line = text.slice(lineStart, start)
      const current = line.match(/^[\t ]*/)?.[0] ?? ""
      const trimmed = line.trimEnd()
      // ":" opens a block only in Python (in C++ it ends `public:` / `case x:` labels).
      const opens = (language === "python" ? /[:{(\[]$/ : /[{(\[]$/).test(trimmed)
      const nextIndent = current + (opens ? indent : "")
      const after = text.slice(end)
      if (opens && !trimmed.endsWith(":") && /^[}\])]/.test(after)) {
        // Between brackets: closing bracket goes on its own, less-indented line.
        replaceRange(ta, start, end, "\n" + nextIndent + "\n" + current, start + 1 + nextIndent.length)
      } else {
        replaceRange(ta, start, end, "\n" + nextIndent)
      }
      onTyped?.(1)
      return
    }

    if ((e.key === "}" || e.key === "]" || e.key === ")") && start === end) {
      // Closing bracket on a whitespace-only line: drop one indent level first.
      const lineStart = text.lastIndexOf("\n", start - 1) + 1
      const before = text.slice(lineStart, start)
      if (e.key === "}" && before.length > 0 && /^[\t ]+$/.test(before)) {
        e.preventDefault()
        const cut = before.match(/(\t| {1,4})$/)?.[0].length ?? 0
        replaceRange(ta, start - cut, end, "}")
        onTyped?.(1)
      }
    }
  }

  return (
    <div className="relative flex min-h-[360px] max-h-[520px] rounded-xl overflow-hidden border border-neutral-800 bg-[#0f0e17]">
      <div
        ref={gutterRef}
        aria-hidden
        className="w-11 shrink-0 overflow-hidden select-none py-3 pr-2 text-right font-mono text-[12px] leading-[20px] text-neutral-600 bg-[#0b0a12] border-r border-neutral-800"
      >
        {Array.from({ length: lineCount }, (_, i) => (
          <div key={i}>{i + 1}</div>
        ))}
      </div>
      <textarea
        ref={taRef}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={handleKeyDown}
        onPaste={(e) => block(e, "paste", e.clipboardData?.getData("text")?.length ?? 0)}
        onDrop={(e) => block(e, "drop", e.dataTransfer?.getData("text")?.length ?? 0)}
        onDragOver={(e) => e.preventDefault()}
        onScroll={(e) => {
          if (gutterRef.current) gutterRef.current.scrollTop = e.currentTarget.scrollTop
        }}
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        autoCorrect="off"
        wrap="off"
        aria-label="Code editor (typing only — paste is disabled)"
        className="flex-1 w-full resize-none bg-transparent py-3 px-3 font-mono text-[12.5px] leading-[20px] text-neutral-100 caret-[#a78bfa] outline-none overflow-auto whitespace-pre selection:bg-[#4c3f91] disabled:opacity-60"
        style={{ tabSize: 4 }}
      />
    </div>
  )
}
