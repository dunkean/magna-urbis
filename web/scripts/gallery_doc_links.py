"""Add the public documentation links and validate gallery navigation."""
from html.parser import HTMLParser
from pathlib import Path
import re
import sys

LINKS = '''<div class="gallery-doc-links" role="navigation" aria-label="Documentation" style="display:flex;flex-wrap:wrap;gap:12px;margin:0 0 20px;font:14px system-ui,sans-serif">
<a href="../../scientific/index.html">Atlas of methods</a>
<a href="../../scientific/catalogue-architecture.html">Architectural styles · 115 cultures</a>
</div>'''

PUBLIC_LINKS = {
    "../../",
    "../../scientific/index.html",
    "../../scientific/catalogue-architecture.html",
}
IMAGE_LINK = re.compile(r"img/(?:[\w-]+/)*[\w-]+\.jpg")


class GalleryLinks(HTMLParser):
    def __init__(self):
        super().__init__()
        self.unexpected = set()

    def handle_starttag(self, tag, attrs):
        if tag != "a":
            return
        for name, value in attrs:
            if name == "href" and value is not None:
                if value not in PUBLIC_LINKS and not IMAGE_LINK.fullmatch(value):
                    self.unexpected.add(value)


def check_public_links(path):
    parser = GalleryLinks()
    parser.feed(Path(path).read_text(encoding="utf-8"))
    parser.close()
    if parser.unexpected:
        raise SystemExit(f"Unexpected links in the public gallery: {', '.join(sorted(parser.unexpected))}")


def add_links(path):
    page = Path(path)
    source = page.read_text(encoding="utf-8")
    if 'class="gallery-doc-links"' in source:
        return
    if "<header>" not in source:
        raise ValueError(f"Gallery header not found: {page}")
    page.write_text(source.replace("<header>", "<header>" + LINKS, 1), encoding="utf-8")


if __name__ == "__main__":
    add_links(sys.argv[1])
    check_public_links(sys.argv[1])
