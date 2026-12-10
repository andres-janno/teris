# scripts/pria/gen-classifier-seed.py — kirjutab src/server/pria/classifierSeed.ts andmebaasi PRIA-st laaditud klassifikaatoritest.
# Käivitus pärast PRIA laadimist: set -a && . ./.env && set +a && python3 scripts/pria/gen-classifier-seed.py
import subprocess, os, json
url = os.environ["PLATFORM_DATABASE_URL"].split("?")[0]
out = subprocess.run(["psql", url, "-At", "-F", "\t", "-c",
    "select \"group\", code, name from pria_classifiers where source = 'PRIA' order by 1, 2"], capture_output=True, text=True, check=True).stdout
groups = {}
for line in out.strip().split("\n"):
    g, c, n = line.split("\t")
    groups.setdefault(g, []).append((c, n))

def q(s):
    return "'" + s.replace("\\", "\\\\").replace("'", "\\'") + "'"

lines = [
    "// src/server/pria/classifierSeed.ts — PRIA klassifikaatorite koopia (X-tee poldudeKlassifikaatorid/klassifikaator, ee-dev 10.12.2026).",
    "// Kasutatakse, kuni PRIA-st pole laaditud (demo- ja väljas-režiim, uus paigaldus). PRIA laadimine kirjutab üle ja",
    "// eemaldab koopia read, mida PRIA enam ei tagasta. Uuenda: set -a && . ./.env && set +a && python3 scripts/pria/gen-classifier-seed.py (pärast PRIA laadimist).",
    "type Item = { code: string; name: string };",
    "const I = (code: string, name: string): Item => ({ code, name });",
    "",
    "export const CLASSIFIER_SEED: Record<string, Item[]> = {",
]
gl = list(groups.items())
for gi, (g, items) in enumerate(gl):
    lines.append(f"  {g}: [")
    for ii, (c, n) in enumerate(items):
        lines.append(f"    I({q(c)}, {q(n)}){',' if ii < len(items) - 1 else ''}")
    lines.append("  ]" + ("," if gi < len(gl) - 1 else ""))
lines.append("};")
open("src/server/pria/classifierSeed.ts", "w").write("\n".join(lines) + "\n")
print({g: len(v) for g, v in groups.items()})
