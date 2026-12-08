"""Merge countries/*.txt (CODE|Name|w b l ea sea i me) into src/countries.json, validating as it goes."""
import json
from pathlib import Path

import pycountry

ROOT = Path(__file__).parent
RACES = ["white", "black", "latino_hispanic", "east_asian", "southeast_asian", "indian", "middle_eastern"]
EXPECTED = 197  # 193 UN members + Vatican City, Palestine, Taiwan, Kosovo

out = []
for f in sorted((ROOT / "countries").glob("*.txt")):
    for line in f.read_text(encoding="utf-8").splitlines():
        code, name, nums = line.split("|")
        mix = [int(n) for n in nums.split()]
        assert len(mix) == 7 and sum(mix) == 100 and min(mix) >= 0, f"{f.name}: {name} mix {mix} (sum {sum(mix)})"
        assert code == "XK" or pycountry.countries.get(alpha_2=code), f"{name}: bad ISO code {code}"
        flag = "".join(chr(0x1F1E6 + ord(c) - ord("A")) for c in code)
        out.append({"code": code, "name": name, "flag": flag, "mix": dict(zip(RACES, mix))})

codes, names = [c["code"] for c in out], [c["name"] for c in out]
assert len(set(codes)) == len(codes), f"duplicate codes: {sorted({c for c in codes if codes.count(c) > 1})}"
assert len(set(names)) == len(names), "duplicate names"
assert len(out) == EXPECTED, f"{len(out)} countries, expected {EXPECTED}"

out.sort(key=lambda c: c["name"])
(ROOT.parent / "src").mkdir(exist_ok=True)
(ROOT.parent / "src" / "countries.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print(f"ok: {len(out)} countries -> src/countries.json")
