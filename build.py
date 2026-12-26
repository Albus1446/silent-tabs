"""Build with Python 3.8+ and no third-party dependencies."""
import json
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parent
src = root / "src"
def read(name):
    return (src / name).read_text(encoding="utf-8")

manifest = json.loads(read("manifest.json"))
out = root / ("silent-tabs-" + manifest["version"] + ".xpi")
script = '"use strict";\nconst STYLE = ' + json.dumps(read("style.css"), ensure_ascii=False) + ';\n'
script += "\n".join(read(name) for name in ("model.js", "tasks.js", "taskView.js", "panel.js", "bootstrap.js"))
with ZipFile(out, "w", compression=ZIP_DEFLATED) as archive:
    for filename in ("manifest.json", "icon.svg"):
        archive.write(src / filename, filename)
    archive.writestr("bootstrap.js", script.encode("utf-8"))
print(out)
