"use strict";

const el = id => document.getElementById(id);
const models = ["check_latent", "cover_latent", "check_packet", "cover_packet"];
const labels = ["C · Merged", "P · Merged", "C · Packets", "P · Packets"];
const expected = [314, 260, 313, 473];
const sum = values => values.reduce((x, y) => x + y, 0);
const signed = value => (value > 0 ? "+" : "") + value.toFixed(2);
const issueBase = "https://github.com/nnfct/mesh27/issues/new";
const revision = "348d3a3bb1b8f57679018db743490eb98166306b";

function drawGrid(svg, mask) {
  const draw = (name, attrs) => {
    const node = document.createElementNS(svg.namespaceURI, name);
    for (const [key, val] of Object.entries(attrs)) node.setAttribute(key, val);
    svg.append(node);
  };
  const points = Array.from({length: 27}, (_, i) => {
    const x = i % 3 - 1, y = Math.floor(i / 3) % 3 - 1, z = Math.floor(i / 9) - 1;
    return {i, x, y, z, cx: 108*x-43*y, cy: 32*x+54*y-108*z, d: x+2*y+1.5*z};
  }).sort((a,b) => a.d - b.d);
  for (const a of points) {
    for (const b of points) {
      if (b.i > a.i && Math.abs(a.x-b.x) + Math.abs(a.y-b.y) + Math.abs(a.z-b.z) === 1)
        draw("line", {x1: a.cx, y1: a.cy, x2: b.cx, y2: b.cy, opacity: .62+(a.d+b.d)*.04});
    }
    const reader = (mask >> a.i) & 1;
    const pos = {cx:a.cx,cy:a.cy};
    draw("circle", {...pos, r:16+a.d*.8, class:reader ? "reader":"bank"});
    if (reader) draw("circle",{...pos,r:4,class:"dot"});
  }
}
document.querySelectorAll("#grids svg").forEach((svg,i) => drawGrid(svg,[44739242,28001948][i]));

function tableRow(body, cells, mismatch=false) {
  const row = el(body).insertRow();
  const heading = document.createElement("th");
  heading.scope = "row";
  heading.textContent = cells[0];
  row.append(heading);
  for (const value of cells.slice(1)) row.insertCell().textContent = value;
  if (mismatch) row.className = "mismatch";
}

function estimate(values) {
  const mean = sum(values) / 10;
  const radius = 2.2621571628540993 * Math.sqrt(sum(values.map(v => (v-mean)**2))/90);
  return {mean, text:signed(mean) + " pp [" + signed(mean-radius) + ", " + signed(mean+radius) + "]"};
}

async function recount() {
  const response = await fetch("counts.json", {signal: AbortSignal.timeout(20000)});
  if (!response.ok) throw Error();
  const data = await response.json();
  if (data.version !== "1.2.0" || data.rows.length !== 40) throw Error();
  const hits = new Map();
  for (const [seed, model, correct, trials] of data.rows) {
    const id = seed + model;
    if (!Number.isInteger(seed) || seed < 101 || seed > 110 || !models.includes(model) || hits.has(id)
        || trials.length !== 7 || correct.length !== 7 || sum(trials) !== 53248
        || trials.some((n,i) => !Number.isInteger(n) || !Number.isInteger(correct[i])
          || correct[i]<0 || correct[i]>n)) throw Error();
    hits.set(id,sum(correct));
  }
  const totals = models.map(model => sum(Array.from({length:10},(_,i) => hits.get(101+i+model))));
  const changes = [[],[]];
  for (let seed=101; seed<=110; seed++) {
    const pair = [0,2].map(k => 100*(hits.get(seed+models[k+1])-hits.get(seed+models[k]))/53248);
    changes.forEach((v,i) => v.push(pair[i]));
    tableRow("seeds",[seed,...pair.map(signed)]);
  }
  const stats = changes.map(estimate);
  const interaction = estimate(changes[1].map((p,i) => p - changes[0][i]));
  const match = totals.join() === "204720,160810,204616,305207" &&
    changes[0].every(x=>x<0) && changes[1].every(x=>x>0) &&
    stats[0].text === "-8.25 pp [-8.53, -7.96]" && stats[1].text === "+18.89 pp [+18.74, +19.04]" &&
    interaction.text === "+27.14 pp [+26.91, +27.37]";
  const scale = 50 / Math.max(22,...stats.map(s=>Math.abs(s.mean)));
  stats.forEach(({mean,text},i) => {
    const caption = document.createElement("p");
    caption.textContent = i ? "Full packets":"Merged attention";
    const value = document.createElement("span");
    value.textContent = text;
    caption.append(value);
    const axis = document.createElement("div");
    axis.className = "bar";
    const bar = document.createElement("i");
    bar.style.width = Math.abs(mean)*scale+"%";
    bar.style.left = 50 + Math.min(mean,0)*scale+"%";
    if (mean<0) bar.className = "loss";
    axis.append(bar);
    el("plot").append(caption,axis);
  });
  el("archive").textContent = match
    ? "The saved counts agree. Switching to P hurt merged attention and helped full packets for all ten seed pairs. Each cell uses 532,480 requests."
    : "The saved results differ from the release. Please include the numbers below in your report.";
  el("comparison").hidden = false;
  return {outcome:match?"match":"mismatch",text:[
    "Recount of 40 records, seeds 101–110, 532480 per cell",
    "C/P correct · merged "+totals.slice(0,2).join("/")+", packets "+totals.slice(2).join("/"),
    "P − C · merged "+stats[0].text+", packets "+stats[1].text,
    "Packet minus merged change "+interaction.text].join("\n")};
}

function replay() {
  return new Promise((resolve,reject) => {
    const worker = new Worker("./worker.js");
    const cancel = () => {clearTimeout(timeout); worker.terminate();};
    const fail = () => {cancel(); reject(Error());};
    const timeout = setTimeout(fail,90000);
    worker.onerror = fail;
    worker.onmessageerror = fail;
    worker.onmessage = ({data}) => {
      if (data.type === "progress") {
        document.querySelector("progress").value = data.done;
        return;
      }
      if (data.type !== "result" || data.rows?.length !== 4) return fail();
      const rows = data.rows;
      if (rows.some((r,i) => r.model!==models[i] || r.total!==832 ||
          [r.hits,r.expected,r.mismatches].some(x=>!Number.isInteger(x)||x<0||x>832))) return fail();
      cancel();
      let details = ["Seed 101, test 900101, first 64 episodes · hits / CPU hits / differing predictions"];
      const diff = sum(rows.map(r=>r.mismatches));
      const referenceOK = rows.every((r,i)=>r.expected===expected[i]);
      const match = diff===0 && referenceOK && rows.every(r=>r.hits===r.expected);
      for (const [i,r] of rows.entries()) {
        tableRow("predictions",[labels[i],r.hits,r.expected,r.mismatches],r.mismatches>0||r.expected!==expected[i]);
        details.push(r.model+" "+[r.hits,r.expected,r.mismatches].join(" / "));
      }
      el("scores").hidden = false;
      el("state").textContent = match ? "All 3,328 predictions match." : "The replay differs from the reference.";
      el("note").textContent = referenceOK ? diff+" differences across four models. The browser ran inference on the original first test batch." :
        "The CPU reference counts differ from the release. Expected counts are "+expected.join(", ")+".";
      if (!referenceOK) details.push("Reference discrepancy. Expected "+expected.join(", "));
      resolve({outcome:match?"match":"mismatch",text:details.join("\n")});
    };
  });
}

function report(results) {
  const outcome = results.some(r=>r.outcome==="mismatch") ? "mismatch" :
    results.every(r=>r.outcome==="match") ? "match":"incomplete";
  const text = "Mesh27 browser challenge · v1.2.0 data\nExporter "+revision+"\n"+
    results.map(r=>r.outcome.toUpperCase()+" · "+r.text).join("\n\n");
  el("summary").textContent = text;
  el("draft").hidden = false;
  const url = new URL(issueBase);
  url.searchParams.set("title","[Reproduction] Browser replay and recount · "+outcome);
  url.searchParams.set("body",text+"\n\nBrowser version and platform — \nSteps or changes — \nRelationship to project, if any — \n");
  el("issue").href = url.href;
  el("issue").textContent = "Review draft on GitHub";
}

const run = el("run");
run.disabled = false;
run.addEventListener("click",async () => {
  run.disabled = true;
  el("copied").textContent = "";
  for (const id of ["predictions","seeds","plot","summary"]) el(id).replaceChildren();
  for (const id of ["scores","draft","comparison"]) el(id).hidden = true;
  el("issue").href = issueBase+"?template=reproduction.md";
  el("issue").textContent = "Open report on GitHub";
  const progress = document.querySelector("progress");
  progress.value = 0;
  progress.hidden = false;
  el("state").textContent = "Running four models…";
  el("note").textContent = "Comparing each prediction with PyTorch.";
  el("archive").textContent = "Recounting 40 records…";
  el("results").scrollIntoView({block:"start"});
  const results = await Promise.all([
    replay().catch(() => {
      el("state").textContent = "Replay incomplete.";
      el("note").textContent = "Could not load or run the four models. Retry or use the offline guide.";
      return {outcome:"incomplete",text:"Browser model replay unavailable"};
    }),
    recount().catch(() => {
      el("archive").textContent = "Could not verify the stored counts. Retry or use the offline guide.";
      return {outcome:"incomplete",text:"Saved counts unavailable or invalid"};
    })
  ]);
  progress.hidden = true;
  report(results);
  run.firstChild.textContent = "Run again ";
  run.disabled = false;
});

el("copy-report").addEventListener("click",async () => {
  try {
    await navigator.clipboard.writeText(el("summary").textContent);
    el("copied").textContent = "Copied";
  } catch {
    const range = document.createRange();
    range.selectNodeContents(el("summary"));
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
    el("copied").textContent = "Text selected. Use your device’s Copy command.";
  }
});
