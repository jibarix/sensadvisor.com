"""The site menu: the one list, the same on every page of sensadvisor.com.

Change the menu only here, then run from the repo root:
    python tools/site_menu.py apply     rewrite the menu on every page that has one
    python tools/site_menu.py check     list pages whose menu differs from this list (changes nothing)

Pages written by other repos (outages/, generation/, pr-lmci/, rentals/, sp500-erp/) keep the menu
this script wrote: each of those repos copies the menu from the page already published here into
its freshly built page before publishing it, so they hold no copy of the list. The note builders in
sensadvisor-drafts import nav() from this file.

apply touches only the site's own files (tracked, or new and not git-ignored), never backups or drafts
in ignored folders, and copies each file it will change to a new _snapshots/site_menu-<time>-*/ folder first.

A new page published by another repo needs its first version here, in one commit: create it with an
empty <nav id="sa-menu" class="sa-menu" aria-label="Dashboards" hidden></nav>, run apply and check,
commit and push the rendered page, then run that repo's publish (its carry step refuses a page that
has no menu yet).
"""
import html
import pathlib
import re
import shutil
import subprocess
import tempfile
import sys
import time

GROUPS = [
    ("Live data", [("/outages/", "PR Outage Status"),
                   ("/generation/", "PR Generation Status"),
                   ("/reservoirs/", "PR Reservoir Levels"),
                   ("/rentals/", "San Juan Rentals"),
                   ("/pr-lmci/", "PR Labor Market Readings"),
                   ("/economy/", "PR Economy Monitor"),
                   ("/forecasts/", "PR Indicator Forecasts"),
                   ("/sp500-erp/", "S&P 500 Equity Risk Premium")]),
    ("Notes", [("/notes/", "Applied AI Notes"),
               ("/market-notes/", "Market Notes")]),
]

NAV = re.compile(r'<nav id="sa-menu"[^>]*>.*?</nav>', re.S)
LABEL = re.compile(r'<nav id="sa-menu"[^>]*aria-label="([^"]*)"')
HOME_DASH = re.compile(r'<div class="menu-dash">.*?</div>', re.S)
ROOT = pathlib.Path(__file__).resolve().parent.parent


def nav(current="", label="Dashboards"):
    """The <nav id="sa-menu"> block. current: this page's href, if it is one of the menu's pages."""
    out = [f'<nav id="sa-menu" class="sa-menu" aria-label="{label}" hidden>', '<div class="sa-menu-body">',
           '<a class="sa-menu-home" href="/">&larr; Main site</a>']
    n = 0
    for head, items in GROUPS:
        lis = []
        for href, name in items:
            n += 1
            cur = ' aria-current="page"' if href == current else ""
            lis.append(f'<li><a href="{href}"{cur}><span>{n:02d}</span>{html.escape(name, quote=False)}</a></li>')
        out += [f'<p class="sa-menu-h">{head}</p>', f'<ol class="sa-menu-main">{"".join(lis)}</ol>']
    out += ['<a class="sa-menu-mail" href="mailto:consult@sensadvisor.com">consult@sensadvisor.com</a>', '</div>', '</nav>']
    return "\n".join(out)


def home_dash():
    """The home page's <div class="menu-dash">: the same groups, without numbers."""
    out = ['<div class="menu-dash">']
    for head, items in GROUPS:
        out.append(f'        <p class="menu-h">{head}</p>')
        out.append('        <ol>')
        out += [f'            <li><a href="{href}">{html.escape(name, quote=False)}</a></li>' for href, name in items]
        out.append('        </ol>')
    out.append('    </div>')
    return "\n".join(out)


def current_of(rel):
    """/outages/ for outages/index.html; '' for pages that are not themselves in the menu."""
    p = pathlib.PurePosixPath(rel)
    return f"/{p.parent.as_posix()}/" if p.name == "index.html" and p.parent.as_posix() != "." else ""


def rewritten(path):
    """The file's text with the menu replaced, or None if the file has no menu of ours."""
    t = path.read_bytes().decode("utf-8")
    crlf = "\r\n" in t
    rel = path.relative_to(ROOT).as_posix()
    if rel == "index.html":
        if len(HOME_DASH.findall(t)) != 1:
            sys.exit(f"{rel}: expected one menu-dash block")
        new, old = home_dash(), HOME_DASH.search(t)
    else:
        found = NAV.findall(t)
        if not found:
            if 'aria-controls="sa-menu"' in t:
                sys.exit(f"{rel}: has the Menu button but no <nav id=\"sa-menu\">")
            return None
        if len(found) != 1:
            sys.exit(f"{rel}: {len(found)} site menus, expected one")
        old = NAV.search(t)
        new = nav(current_of(rel), LABEL.search(old.group(0)).group(1) if LABEL.search(old.group(0)) else "Dashboards")
    if crlf:
        new = new.replace("\r\n", "\n").replace("\n", "\r\n")
    return t[:old.start()] + new + t[old.end():]


def pages():
    """The site's own .html files: tracked, or new and not git-ignored."""
    out = subprocess.run(["git", "-C", str(ROOT), "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "*.html"],
                         capture_output=True, check=True).stdout.decode("utf-8")
    for rel in sorted(set(filter(None, out.split(chr(0))))):
        if (ROOT / rel).is_file():
            yield ROOT / rel


def main(argv):
    cmd = argv[1] if len(argv) > 1 else ""
    if cmd not in ("apply", "check"):
        sys.exit(__doc__)
    changes = []
    for p in pages():
        new = rewritten(p)
        if new is not None and new.encode("utf-8") != p.read_bytes():
            changes.append((p, new.encode("utf-8")))
    differ = [p.relative_to(ROOT).as_posix() for p, _ in changes]
    if cmd == "apply" and changes:
        (ROOT / "_snapshots").mkdir(exist_ok=True)
        backup = pathlib.Path(tempfile.mkdtemp(prefix=time.strftime("site_menu-%Y%m%d-%H%M%S-"), dir=ROOT / "_snapshots"))
        for p, _ in changes:
            d = backup / p.relative_to(ROOT)
            d.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(p, d)
            if d.read_bytes() != p.read_bytes():
                sys.exit(f"backup of {p} did not match; nothing written")
        for p, new in changes:
            p.write_bytes(new)
        print(f"backups in {backup.relative_to(ROOT).as_posix()}")
    print(("rewrote " if cmd == "apply" else "differ: ") + (", ".join(differ) if differ else "none"))
    return 1 if (cmd == "check" and differ) else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
