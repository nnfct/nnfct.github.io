// Mesh27, Copyright 2026 Geonwoo Byun. https://github.com/nnfct/mesh27
// Apache-2.0 https://www.apache.org/licenses/LICENSE-2.0
// Adapted from Lab-KO.html for batch inference, shared packet projections
// and individual comparisons with CPU predictions. See NOTICE in source.
"use strict";

const models = ["check_latent", "cover_latent", "check_packet", "cover_packet"];
const readers = 13;
const dim = 32;

function unpack(encoded) {
  const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  return Float64Array.from({length: bytes.length / 4}, (_, i) => view.getFloat32(i * 4, true));
}

function add(x, y) {
  return x.map((value, i) => value + y[i]);
}

function gelu(x) {
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + .3275911 * z);
  const p = ((((1.061405429*t - 1.453152027)*t + 1.421413741)*t - .284496736)*t + .254829592)*t;
  return .5 * x * (1 + Math.sign(x) * (1 - p * Math.exp(-z*z)));
}

function attention(query, inbox) {
  const out = new Float64Array(dim);
  const scores = new Float64Array(inbox.length);
  for (let h = 0; h < dim; h += 8) {
    for (let i = 0; i < inbox.length; i++) {
      let dot = 0;
      for (let j = h; j < h + 8; j++) dot += query[j] * inbox[i][j];
      scores[i] = dot / Math.sqrt(8);
    }
    const max = Math.max(...scores);
    let sum = 0;
    for (let i = 0; i < inbox.length; i++) sum += (scores[i] = Math.exp(scores[i] - max));
    for (let i = 0; i < inbox.length; i++) {
      const a = scores[i] / sum;
      for (let j = h; j < h + 8; j++) out[j] += a * inbox[i][dim + j];
    }
  }
  return out;
}

function network(encoded, routes, packet) {
  const w = Object.fromEntries(Object.entries(encoded).map(([k, v]) => [k, unpack(v)]));
  const row = (key, i) => w[key].subarray(i * dim, (i + 1) * dim);

  function norm(x, key) {
    const mean = x.reduce((s, v) => s + v, 0) / dim;
    const variance = x.reduce((s, v) => s + (v - mean) ** 2, 0) / dim;
    const sd = Math.sqrt(variance + 1e-5);
    const weight = w[key + ".weight"], bias = w[key + ".bias"];
    return x.map((v, i) => (v - mean) / sd * weight[i] + bias[i]);
  }

  function linear(x, key) {
    const matrix = w[key + ".weight"];
    const result = w[key + ".bias"].slice();
    let index = 0;
    for (let i = 0; i < result.length; i++) {
      let sum = result[i];
      for (let j = 0; j < x.length; j++) sum += matrix[index++] * x[j];
      result[i] = sum;
    }
    return result;
  }

  const kv = (x, k) => linear(norm(x, k + ".norm"), k + ".kv");
  function block(x, inbox, k) {
    const query = linear(norm(x, k + ".norm"), k + ".q");
    const y = add(x, linear(attention(query, inbox), k + ".out"));
    const hidden = linear(norm(y, k + ".ff.0"), k + ".ff.1").map(gelu);
    return add(y, linear(hidden, k + ".ff.3"));
  }

  const keyed = (key, role) => add(row("key.weight", key), row("role", role));
  const record = (value, flag) => kv(add(row("value.weight", value), row("flag.weight", flag)), "bank");
  return ({keys, queries, old, new: updated, commit}) => {
    const banks = keys.map((key, i) => block(keyed(key, 1), [
      record(old[i], 0), record(updated[i], 1 + commit[i])
    ], "bank"));
    const base = queries.map(q => keyed(q, 0)).concat(banks);
    const initial = base.map(x => kv(x, "core"));
    const step = (state, context, mask) => mask.map((sources, i) =>
      block(state[i], sources.map(j => context[j]), "core"));
    // Only latent routing needs first-round bank states. Packet reads base twice.
    const first = step(base, initial, packet ? routes[0].slice(0, readers) : routes[0]);
    const context = packet ? initial : first.map(x => kv(x, "core"));
    const final = step(first, context, routes[1].slice(0, readers));
    return final.map(x => {
      const scores = linear(norm(x, "readout.0"), "readout.1");
      if (!scores.every(Number.isFinite)) throw Error();
      return scores.indexOf(Math.max(...scores));
    });
  };
}

async function load(url) {
  const response = await fetch(url);
  if (!response.ok) throw Error();
  return response.json();
}

async function replay() {
  const [weights, batch] = await Promise.all([load("./weights.json"), load("./batch.json")]);
  if (batch.episodes.length !== 64 || batch.test_seed !== 900101) throw Error();
  const rows = [];
  let done = 0;
  for (const model of models) {
    const predict = network(weights.models[model], batch.routes[model], model.endsWith("_packet"));
    const row = {model, hits: 0, expected: 0, total: 0, mismatches: 0};
    for (const [i, episode] of batch.episodes.entries()) {
      const actual = predict(episode);
      const reference = batch.predictions[model][i];
      if ([actual, reference, episode.target].some(a => a.length !== readers)) throw Error();
      for (let j = 0; j < readers; j++) {
        const target = episode.target[j];
        row.hits += actual[j] === target;
        row.expected += reference[j] === target;
        row.mismatches += actual[j] !== reference[j];
        row.total++;
      }
      postMessage({type: "progress", done: ++done, total: models.length * batch.episodes.length});
    }
    rows.push(row);
  }
  postMessage({type: "result", rows});
}

replay().catch(() => postMessage({type: "error", message: "Could not load or run the checkpoints."}));
