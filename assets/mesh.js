"use strict";

// Mesh27 v1.2.0, results/envelope.csv. Bit x + 3y + 9z identifies a reader.
const masks = { C: 44739242, P: 28001948 };
const mesh = document.querySelector("#mesh");
function draw(tag, attrs) {
  const element = document.createElementNS(mesh.namespaceURI, tag);
  for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value);
  mesh.append(element);
  return element;
}

const sites = Array.from({ length: 27 }, (_, i) => {
  const x = i % 3 - 1;
  const y = Math.floor(i / 3) % 3 - 1;
  const z = Math.floor(i / 9) - 1;
  return { i, x, y, z, cx: 108*x - 43*y, cy: 32*x + 54*y - 108*z, depth: x + 2*y + 1.5*z };
});

function distance(a, b) {
  return Math.abs(a.x-b.x) + Math.abs(a.y-b.y) + Math.abs(a.z-b.z);
}

sites.sort((a, b) => a.depth - b.depth);
for (const a of sites) {
  for (const b of sites) {
    if (b.i <= a.i || distance(a, b) !== 1) continue;
    draw("line", {
      x1: a.cx, y1: a.cy, x2: b.cx, y2: b.cy,
      "stroke-opacity": 0.55 + (a.depth + b.depth) * 0.052
    });
  }
  a.node = draw("circle", { cx: a.cx, cy: a.cy, r: 13 + a.depth * 0.8 });
  a.center = draw("path", { d: "M" + a.cx + " " + a.cy + "h0", "stroke-width": 6 + a.depth * 0.3 });
}

const switches = document.querySelectorAll("[data-layout]");
function choose(layout) {
  for (const button of switches) button.setAttribute("aria-pressed", button.dataset.layout === layout);
  const reader = site => Boolean(masks[layout] & (1 << site.i));
  const counts = [0, 0, 0];
  for (const a of sites) {
    a.node.classList.toggle("reader", reader(a));
    a.center.setAttribute("opacity", reader(a) ? 1 : 0);
    if (!reader(a)) continue;
    for (const b of sites) {
      const d = distance(a, b);
      if (!reader(b) && d <= 2) counts[d]++;
    }
  }
  document.querySelector("#grid-title").textContent =
    'Mesh27 layout ' + layout + ', 13 readers in red and 14 banks in ink on a 3 × 3 × 3 grid';
  document.querySelector(".readout").textContent =
    counts[1] + " direct pairs · " + (counts[1] + counts[2]) + " reachable within two hops";
}

choose("C");
for (const button of switches) button.addEventListener("click", () => choose(button.dataset.layout));
document.querySelector("figcaption").hidden = false;

const copy = document.querySelector("#copy");
copy.hidden = false;
copy.addEventListener("click", async () => {
  const citation = document.querySelector("#citation");
  const status = copy.nextElementSibling;
  try {
    await navigator.clipboard.writeText(citation.textContent);
    status.textContent = "Copied";
  } catch {
    const range = document.createRange();
    range.selectNodeContents(citation);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
    status.textContent = "Citation selected. Use your device’s Copy command.";
  }
});
