import json
import os
import re
import subprocess
from html import escape
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile


def copy_site(files, destination):
    destination.mkdir(parents=True)
    for name, read in files:
        if not re.fullmatch(r"(?:[^/]+\.(?:html|css|js)|assets/(?:[^/]+/)*[^/]+\.(?:webp|png|svg|wav|ico|jpg|jpeg|mp3))", name):
            continue
        if ".." in name.split("/") or "\\" in name or name.startswith("/"):
            continue
        target = destination / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(read())
    return destination / "index.html"


def publish(destination, pulls, archive):
    main = (path for path in Path().glob("*") if path.is_file())
    assets = (path for path in Path("assets").rglob("*") if path.is_file())
    index = copy_site(((p.as_posix(), p.read_bytes) for p in (*main, *assets)), destination)
    if not index.is_file():
        raise FileNotFoundError(index)

    tests = destination / "test"
    tests.mkdir()
    links = []
    for pr in sorted(pulls, key=lambda item: item["number"]):
        head = pr["head"]
        if not head["repo"] or head["repo"]["full_name"] != os.environ["GITHUB_REPOSITORY"]:
            continue
        number = pr["number"]
        sha = head["sha"]
        with ZipFile(BytesIO(archive(sha))) as source:
            if not any(entry.filename.partition("/")[2] == "index.html" for entry in source.infolist()):
                continue
            files = ((entry.filename.partition("/")[2], lambda: source.read(entry))
                     for entry in source.infolist() if not entry.is_dir())
            page = copy_site(files, tests / f"pr-{number}")
        badge = (f'<small style="position:fixed;top:0;right:0;z-index:99;pointer-events:none;'
                 f'background:#123;color:white;padding:3px">TEST · PR #{number} · {sha[:7]}</small>')
        html = page.read_text(encoding="utf-8")
        page.write_text(re.sub(r"(?i)(?=</body>|</html>|\Z)", badge, html, count=1), encoding="utf-8")
        links.append(f'<li><a href="pr-{number}/">PR #{number} · {escape(pr["title"])} · {sha[:7]}</a></li>')

    listing = ('<!doctype html><html lang="ja"><meta charset="utf-8">'
               '<meta name="viewport" content="width=device-width,initial-scale=1">'
               '<title>テスト環境</title><h1>テスト環境</h1><ul>' + "".join(links) + '</ul></html>')
    (tests / "index.html").write_text(listing, encoding="utf-8")


if __name__ == "__main__":
    repo = os.environ["GITHUB_REPOSITORY"]
    pages = subprocess.check_output(["gh", "api", "--paginate", "--slurp",
                                     f"repos/{repo}/pulls?state=open&base=main&per_page=100"])
    pulls = [pr for page in json.loads(pages) for pr in page]
    publish(Path("_site"), pulls, lambda sha: subprocess.check_output(["gh", "api", f"repos/{repo}/zipball/{sha}"]))
