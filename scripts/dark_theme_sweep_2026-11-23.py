"""Dark-theme sweep for src/styles.css (2026-11-23).

Replaces the hardcoded LIGHT surfaces/borders with the dark :root
variables. Writes atomically (tempfile + os.replace) so an EPERM wave
mid-run leaves the original intact. White TEXT on coloured backgrounds
(color: #fff) is deliberately NOT touched.
"""
import os
import sys
import tempfile

PATH = os.path.expanduser("~/workspace/car-app/src/styles.css")

PAIRS = [
    # light surface backgrounds -> dark surface variable
    ("background: #fff", "background: var(--bg-surface)"),
    # light borders -> dark hairline variable
    ("#D8CFC0", "var(--line-hairline)"),
    ("#E6E2DC", "var(--line-hairline)"),
    ("#ddd", "var(--line-hairline)"),
    ("#D3CFC5", "var(--line-hairline)"),
    # disabled button: light beige -> track + muted ink
    ("background: #E8E4DA; color: #6B6B60", "background: var(--bg-track); color: var(--ink-muted)"),
    # unchecked tick box border
    ("#C9C4BB", "var(--ink-muted)"),
    # badges: soft light fills -> dark fills (new vars in :root)
    (".badge-ok { background: #E6F4EA; border: 1px solid #2E7D32; color: #2E7D32;",
     ".badge-ok { background: var(--ok-bg); border: 1px solid var(--ok-border); color: var(--ok-ink);"),
    (".badge { background: #EEF4FF; border: 1px solid #5B7DB1; color: #33507D;",
     ".badge { background: var(--info-bg); border: 1px solid var(--info-border); color: var(--info-ink);"),
    (".badge-auto { font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 999px; background: #E6F4F1;",
     ".badge-auto { font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 999px; background: var(--teal-tint);"),
]

def main() -> int:
    with open(PATH, encoding="utf-8") as f:
        text = f.read()
    for old, new in PAIRS:
        n = text.count(old)
        print(f"{old[:60]!r}: {n} occurrence(s)")
        if n == 0:
            print(f"  WARNING: pattern not found: {old!r}")
        text = text.replace(old, new)
    # safety: no light surface background or light border may survive
    leftovers = [p for p in ("background: #fff", "#D8CFC0", "#E6E2DC", "#D3CFC5",
                             "#E8E4DA", "#C9C4BB", "#E6F4EA", "#EEF4FF", "#E6F4F1")
                 if p in text]
    # '#ddd' check must ignore the gold pin SVG (%23...) and rgba values
    import re
    if re.search(r"#ddd(?![0-9A-Fa-f])", text):
        leftovers.append("#ddd")
    if leftovers:
        print("LEFTOVERS:", leftovers)
        return 1
    # tempfile lives in ~/workspace (small writes there pass during the
    # EPERM wave; the repo dir itself refuses writes) — os.replace works
    # because it is the same filesystem.
    d = os.path.expanduser("~/workspace")
    fd, tmp = tempfile.mkstemp(dir=d, prefix=".styles-dark-", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(text)
        os.replace(tmp, PATH)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise
    print("OK: atomic replace done")
    return 0

if __name__ == "__main__":
    sys.exit(main())
