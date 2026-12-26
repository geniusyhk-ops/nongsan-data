"""화면 글꼴을 쓰는 글자만 담은 작은 파일로 나눈다. 원본 글꼴(fonts/Pretendard-*.woff2)은 고치지 않는다. 기존 루트 화면은 원본을 계속 쓴다.
사용: ~/nongsan-storage/venv/Scripts/python scripts/build_fonts.py     (fonttools[woff]가 필요하다. 화면이나 매일 수집에는 필요 없다)
- core: 화면 코드와 공개 자료에 실제로 나오는 글자. 첫 화면은 이것만 받는다.
- more: 나머지 가운데 자주 쓰는 한글(KS X 1001의 2,350자). rest: 그 밖의 모든 글자.
core에 없는 글자(직접 적은 메모, 새 품종 이름)가 나오면 브라우저가 more나 rest를 그때 받으므로 빠지는 글자가 없다."""
import json, sys
from pathlib import Path
R = Path(__file__).resolve().parent.parent; F = R / "fonts"; NAME = "Nongsan UI"      # 글꼴 사용 조건(OFL)에 맞게 고친 파일에는 원래 이름을 쓰지 않는다

WIDE = {"more": "U+AC00-D7A3", "rest": "U+0-10FFFF"}      # 겹치면 뒤에 적은 것이 먼저다. 그래서 rest, more, core 순서로 적고 넓은 범위로 두어 목록을 짧게 한다

def ui_chars():
    """화면 코드에 적힌 글자"""
    return {c for d in ("next", "journal", "precise") for p in (R / d).glob("*") if p.suffix in (".js", ".html", ".css") for c in p.read_text(encoding="utf-8")}
def data_chars():
    """공개 자료의 이름(품목·품종·시장·법인·등급·산지)에 나오는 글자"""
    out = {c for n in ("index", "home", "codes") for c in (R / f"precise/data/{n}.json").read_text(encoding="utf-8")}
    for p in (R / "precise/data/d").glob("*/*.json"): out |= set(json.dumps(json.loads(p.read_text(encoding="utf-8"))["c"], ensure_ascii=False))
    return out
def ranges(cs):
    cs, out = sorted(cs), []
    for c in cs:
        if out and c == out[-1][1] + 1: out[-1][1] = c
        else: out.append([c, c])
    return ",".join(f"U+{a:X}" if a == b else f"U+{a:X}-{b:X}" for a, b in out)

def main():
    from fontTools import subset; from fontTools.ttLib import TTFont
    core = {ord(c) for c in ui_chars() | data_chars()} | set(range(0x20, 0x7F)) | set(range(0x3131, 0x3164)); ks = {ord(bytes([a, b]).decode("euc-kr")) for a in range(0xB0, 0xC9) for b in range(0xA1, 0xFF)}; css = []
    for w, n in (("Regular", 400), ("Bold", 700)):
        src = F / f"Pretendard-{w}.woff2"; have = set(TTFont(src).getBestCmap()); parts = {"core": core & have, "more": (ks & have) - core, "rest": have - core - ks}
        for part, cs in parts.items():
            f = TTFont(src); o = subset.Options(); o.layout_features = ["*"]; o.flavor = "woff2"; o.name_IDs = ["*"]; o.notdef_outline = True; s = subset.Subsetter(o); s.populate(unicodes=cs); s.subset(f)
            for r in f["name"].names:
                if r.nameID in (1, 3, 4, 6, 16): r.string = NAME.replace(" ", "") + "-" + w if r.nameID == 6 else f"{NAME} {w}" if r.nameID in (3, 4) else NAME
            out = F / f"ui-{part}-{w.lower()}.woff2"; f.flavor = "woff2"; f.save(out); print(f"{out.name}: 글자 {len(cs):,}개, {out.stat().st_size / 1000:,.0f}KB")
            css.append(f"@font-face{{font-family:P;font-weight:{n};font-display:swap;src:url({out.name}) format('woff2');unicode-range:{ranges(cs) if part == "core" else WIDE[part]}}}")
    (F / "ui.css").write_text("/* scripts/build_fonts.py가 만든다. 손으로 고치지 않는다 */\n" + "\n".join(css[k] for k in (2, 5, 1, 4, 0, 3)) + "\n", encoding="utf-8", newline="\n"); print("ui.css", (F / "ui.css").stat().st_size, "바이트")

if __name__ == "__main__": sys.stdout.reconfigure(encoding="utf-8"); main()
