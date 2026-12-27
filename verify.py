"""Check the static site before publishing. Run with Python 3.12+."""
from html.parser import HTMLParser
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parent
URL = "https://nnfct.github.io/"
PROJECT = "https://github.com/nnfct/mesh27"
ORCID = "https://orcid.org/0009-0002-5021-1538"
PROFILE = "https://www.linkedin.com/in/geon-woo-byun/"
DOI = "https://doi.org/10.5281/zenodo.25678253"


class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = set()
        self.ids = set()
        self.profile = None
        self.structured = False

    def handle_starttag(self, tag, attrs):
        fields = dict(attrs)
        if 'id' in fields:
            assert fields['id'] not in self.ids
            self.ids.add(fields['id'])
        for name in ('src', 'href'):
            if name in fields:
                self.links.add(fields[name])
        if tag == 'script':
            self.structured = fields.get('type') == 'application/ld+json'
            assert self.structured or fields.get('src') == 'assets/mesh.js'

    def handle_endtag(self, tag):
        if tag == 'script':
            self.structured = False

    def handle_data(self, data):
        if self.structured:
            self.profile = json.loads(data)


if __name__ == '__main__':
    if not __debug__:
        raise RuntimeError('Run without -O')
    html = (ROOT / 'index.html').read_text()
    page = Page()
    page.feed(html)
    page.close()
    profile = page.profile
    assert profile['name'] == 'Geonwoo Byun' and profile['url'] == URL
    assert set(profile['sameAs']) == {ORCID, PROFILE}
    assets = {'assets/mesh.js', 'assets/style.css', 'assets/mark.svg'}
    links = {URL, ORCID, PROFILE, PROFILE + 'details/publications/', DOI, PROJECT,
             PROJECT + '/tree/v1.2.0', PROJECT + '/blob/v1.2.0/README.md',
             PROJECT + '/blob/v1.2.0/results/trials.csv', PROJECT + '/actions/workflows/replay.yml'}
    assert {u for u in page.links if not u.startswith('#')} == links | assets | {'./'}
    assert all(u[1:] in page.ids for u in page.links if u.startswith('#'))
    assert not (ROOT / 'assets').is_symlink()
    assert {p.relative_to(ROOT).as_posix() for p in (ROOT / 'assets').rglob('*')} == assets
    for filename in assets | {'index.html'}:
        path = ROOT / filename
        assert path.is_file() and not path.is_symlink()
        assert not re.search(r'/Users/|mailto:|\.pdf\b|\.zip\b|\S+@\w+\.', path.read_text(), re.I)
    for marker in ('38.45%', '30.20%', '−8.25 pp', '38.43%', '57.32%', '+18.89 pp',
                   'Working paper · Not peer reviewed', 'OpenAI Codex', DOI + '</p>'):
        assert marker in html, marker
    js = (ROOT / 'assets/mesh.js').read_text()
    for layout, mask, direct, reachable in [('C', 44739242, 54, 54), ('P', 28001948, 36, 93)]:
        assert f'{layout}: {mask}' in js and mask.bit_count() == 13
        distances = [sum(abs(i // m % 3 - j // m % 3) for m in (1, 3, 9))
                     for i in range(27) if mask >> i & 1
                     for j in range(27) if not mask >> j & 1]
        assert (len(distances), distances.count(1), distances.count(2)) == (182, direct, reachable - direct)
    print('Verified author, source links, assets, results, disclosures and grid distances.')
