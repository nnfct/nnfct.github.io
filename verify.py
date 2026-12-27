"""Check the static site before publishing. Run with Python 3.12+."""
from html.parser import HTMLParser
import json
from hashlib import sha256
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parent
URL = "https://nnfct.github.io/"
PROJECT = "https://github.com/nnfct/mesh27"
ORCID = "https://orcid.org/0009-0002-5021-1538"
PROFILE = "https://www.linkedin.com/in/geon-woo-byun/"
DOI = "https://doi.org/10.5281/zenodo.25678253"


class Page(HTMLParser):
    def __init__(self, script="assets/mesh.js"):
        super().__init__()
        self.script = script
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
            assert self.structured or fields.get('src') == self.script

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
    issue = PROJECT + "/issues/new?template=reproduction.md"
    links = {issue, "mesh27/", URL, ORCID, PROFILE, PROFILE + 'details/publications/', DOI, PROJECT,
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

    folder = ROOT / 'mesh27'
    assert not folder.is_symlink()
    files = {'batch.json', 'counts.json', 'index.html', 'lab.css', 'lab.js',
             'weights.json', 'worker.js', 'preview.png', 'LICENSE', 'NOTICE'}
    assert {p.name for p in folder.iterdir()} == files
    assert all(p.is_file() and not p.is_symlink() for p in folder.iterdir())
    experiment = Page('lab.js')
    experiment.feed((folder / 'index.html').read_text())
    experiment.close()
    links = {URL + 'mesh27/', '../assets/mark.svg', '../assets/style.css', 'lab.css', 'lab.js', '../',
             'https://github.com/nnfct/nnfct.github.io/tree/main/mesh27',
             'https://creativecommons.org/licenses/by/4.0/', DOI, issue,
             PROJECT + '/issues?q=is%3Aissue%20%22%5BReproduction%5D%22%20in%3Atitle',
             PROJECT + '/tree/main/challenge', PROJECT + '/tree/v1.2.0/results/primary'}
    links.update(PROJECT + '/blob/v1.2.0/' + n for n in ('PROTOCOL.md', 'Lab-KO.html', 'LICENSE', 'NOTICE'))
    assert {u for u in experiment.links if not u.startswith('#')} == links
    assert all(u[1:] in experiment.ids for u in experiment.links if u.startswith('#'))
    assert {'run','issue','summary','predictions','seeds','copy-report'} <= experiment.ids
    # Rebuilt from Mesh27 commit 348d3a3 using challenge/export.py.
    for filename, digest in {
        'weights.json':'967f66dc395e82eb27896f97c6e012f9bc18b5b5729d41a7b18017cd62a2b4b5',
        'batch.json':'42fc57c7493271984b85633003bf897a64a5e21b612c52d5715e0d8a381cbeeb',
        'counts.json':'67d136b897cd5bbe46b5ba95c224d41055eb5f0e88f46f639d3686bbf34948d4',
        'worker.js':'a786fceacc730524b53f6f266bf11eec7fd8274d32ae6231be7387b323a765b4',
    }.items():
        assert sha256((folder / filename).read_bytes()).hexdigest() == digest
    batch = json.loads((folder / 'batch.json').read_text())
    assert len(batch['episodes']) == 64 and batch['test_seed'] == 900101
    for (name, expected) in zip(('check_latent','cover_latent','check_packet','cover_packet'),
                                (314,260,313,473),strict=True):
        predictions = batch['predictions'][name]
        assert sum(a == b for episode, scores in zip(batch['episodes'],predictions,strict=True)
                   for a,b in zip(episode['target'],scores,strict=True)) == expected
    records = json.loads((folder / 'counts.json').read_text())['rows']
    assert len(records) == 40 and all(sum(row[3]) == 53248 for row in records)
    print('Verified challenge routes, public files, model inputs, CPU predictions and archived counts.')
