export function pathSamples(points) {
  const path = [points[0]];
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[Math.max(0, i - 1)];
    const b = points[i];
    const c = points[i + 1];
    const d = points[Math.min(points.length - 1, i + 2)];
    const steps = Math.max(4, Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / 2));
    for (let j = 1; j <= steps; j += 1) {
      const t = j / steps;
      path.push(b.map((v, k) => 0.5 * (2 * v + (-a[k] + c[k]) * t
        + (2 * a[k] - 5 * v + 4 * c[k] - d[k]) * t ** 2
        + (-a[k] + 3 * v - 3 * c[k] + d[k]) * t ** 3)));
    }
  }
  const cumulative = [0];
  for (let i = 1; i < path.length; i += 1) {
    cumulative.push(cumulative[i - 1]
      + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
  }
  const length = cumulative.at(-1);
  if (length === 0) return { length, positions: Array(101).fill(path[0]) };
  let index = 1;
  const positions = Array.from({ length: 101 }, (_, i) => {
    const distance = length * i / 100;
    while (index < path.length - 1 && cumulative[index] < distance) index += 1;
    const edge = cumulative[index] - cumulative[index - 1];
    const t = edge > 0 ? (distance - cumulative[index - 1]) / edge : 0;
    return path[index - 1].map((v, k) => v + t * (path[index][k] - v));
  });
  return { length, positions };
}

export function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function intensity(image, x, y, polarity) {
  const col = Math.floor(x);
  const row = Math.floor(y);
  if (col < 0 || row < 0 || col >= image.width - 1 || row >= image.height - 1) return null;
  const index = 4 * (row * image.width + col);
  const top = image.data[index] * (1 - (x - col)) + image.data[index + 4] * (x - col);
  const bottom = image.data[index + image.width * 4] * (1 - (x - col))
    + image.data[index + image.width * 4 + 4] * (x - col);
  const value = top * (1 - (y - row)) + bottom * (y - row);
  return polarity === "bright" ? 255 - value : value;
}

function followBetween(start, end, image, polarity) {
  const dx = end[0] - start[0], dy = end[1] - start[1];
  const length = Math.hypot(dx, dy);
  if (length < 8) return [start, end];
  const steps = Math.ceil(length / 4);
  const across = [-dy / length, dx / length];
  const radius = Math.min(36, Math.max(4, Math.ceil(length * 0.28 / 2)));
  let scores = new Float64Array(2 * radius + 1).fill(-Infinity);
  scores[radius] = 0;
  const history = [];
  const point = (step, offset) => [
    start[0] + dx * step / steps + across[0] * offset * 2,
    start[1] + dy * step / steps + across[1] * offset * 2,
  ];
  for (let step = 1; step <= steps; step += 1) {
    const next = new Float64Array(scores.length).fill(-Infinity);
    const parents = new Int16Array(scores.length);
    const limit = step === steps ? 0 : radius;
    for (let offset = -limit; offset <= limit; offset += 1) {
      const [x, y] = point(step, offset);
      const center = intensity(image, x, y, polarity);
      if (center === null) continue;
      const evidence = [3, 6, 10, 16].map(width => {
        const left = intensity(image, x - across[0] * width, y - across[1] * width, polarity);
        const right = intensity(image, x + across[0] * width, y + across[1] * width, polarity);
        return left === null || right === null ? 0 : Math.min(left, right) - center;
      });
      const reward = Math.min(28, Math.max(0, ...evidence)) - 8 * (offset / radius) ** 2;
      const index = radius + offset;
      for (let previous = Math.max(0, index - 3); previous <= Math.min(scores.length - 1, index + 3); previous += 1) {
        const score = scores[previous] + reward - 1.4 * (previous - index) ** 2;
        if (score <= next[index]) continue;
        next[index] = score;
        parents[index] = previous;
      }
    }
    history.push(parents);
    scores = next;
  }
  if (!Number.isFinite(scores[radius])) throw new Error("The endpoints are too close to the image edge.");
  const path = [end];
  let index = radius;
  for (let step = steps - 1; step > 0; step -= 1) {
    index = history[step][index];
    if (step % 3 === 0) path.push(point(step, index - radius));
  }
  return [start, ...path.reverse()];
}

export function suggestCenterline(anchors, image, polarity) {
  if (anchors.length < 2 || anchors.length > 32) throw new Error("Mark 2 to 32 points on the vessel in order.");
  // Keep each user mark fixed and use a bounded cross-track search between marks.
  const path = [anchors[0]];
  for (let i = 1; i < anchors.length; i += 1) {
    path.push(...followBetween(anchors[i - 1], anchors[i], image, polarity).slice(1));
    if (path.length > 512) throw new Error("Trace a shorter span or use fewer marks.");
  }
  // Retain six editable points even on spans near the minimum measurable length.
  while (path.length < 6) {
    const gaps = path.slice(1).map((point, i) => Math.hypot(point[0] - path[i][0], point[1] - path[i][1]));
    const index = gaps.indexOf(Math.max(...gaps)) + 1;
    path.splice(index, 0, path[index].map((value, axis) => (value + path[index - 1][axis]) / 2));
  }
  return path;
}

function edgeDistance(values, threshold) {
  for (let i = 1; i < values.length; i += 1) {
    if (values[i] >= threshold) {
      return (i - 1 + (threshold - values[i - 1]) / (values[i] - values[i - 1])) / 2;
    }
  }
  return null;
}

function directEdges(profile, middle) {
  const sides = [profile.slice(0, middle + 1).reverse(), profile.slice(middle)];
  const center = median([sides[0][1], sides[0][0], sides[1][1]]);
  const edges = sides.map(side => {
    const background = median(side.slice(-Math.ceil(middle / 4)));
    if (background - center < 20) return null;
    return edgeDistance(side, (center + background) / 2);
  });
  if (edges.includes(null) || edges.some(edge => edge < 0.65)) return null;
  return edges;
}

function pooledEdges(scans, middle) {
  const mean = scans[0].map((_, i) => scans.reduce((total, scan) => total + scan[i], 0) / scans.length);
  // Smooth across the scan by about half a pixel before finding the two crossings.
  const smooth = mean.slice(2, -2).map((value, i) =>
    (mean[i] + 4 * mean[i + 1] + 6 * value + 4 * mean[i + 3] + mean[i + 4]) / 16);
  const flankSize = Math.ceil(middle / 3);
  const left = median(smooth.slice(0, flankSize));
  const right = median(smooth.slice(-flankSize));
  const slope = (right - left) / (smooth.length - flankSize);
  const corrected = smooth.map((value, i) => value - left - slope * (i - (flankSize - 1) / 2));
  const flank = corrected.slice(0, flankSize).concat(corrected.slice(-flankSize));
  const flankMedian = median(flank);
  const noise = Math.max(1, 1.4826 * median(flank.map(value => Math.abs(value - flankMedian))));
  const centerIndex = middle - 2;
  const center = median(corrected.slice(centerIndex - 1, centerIndex + 2));
  const depth = flankMedian - center;
  if (depth < Math.max(4, noise * 3.5)) return null;

  const threshold = center + depth / 2;
  const sides = [corrected.slice(0, centerIndex + 1).reverse(), corrected.slice(centerIndex)];
  const edges = sides.map(side => edgeDistance(side, threshold));
  if (edges.includes(null) || Math.min(...edges) < 0.75 || Math.max(...edges) > 3 * Math.min(...edges)) return null;
  // Require a sustained rise beyond each crossing, rather than a one-sample spike.
  for (const [i, distance] of edges.entries()) {
    const edgeIndex = Math.ceil(distance * 2);
    const beyond = sides[i].slice(edgeIndex, edgeIndex + 4);
    if (beyond.length < 4 || median(beyond) < threshold + 0.08 * depth) return null;
  }
  return edges;
}

function crossSection(image, point, before, after, polarity, middle) {
  const dx = after[0] - before[0];
  const dy = after[1] - before[1];
  const length = Math.hypot(dx, dy);
  if (length < 0.1) return null;
  const [tx, ty] = [dx / length, dy / length];
  const at = (along, across) => [point[0] + tx * along - ty * across, point[1] + ty * along + tx * across];
  const scan = along => Array.from({ length: middle * 2 + 1 }, (_, i) => {
    const across = (i - middle) / 2;
    const [x, y] = at(along, across);
    return intensity(image, x, y, polarity);
  });

  const center = scan(0);
  if (center.includes(null)) return null;
  return { at, scan, center };
}

function measureEdges(section, middle) {
  if (!section) return null;
  const { center, scan } = section;
  const direct = directEdges(center, middle);
  if (direct !== null) return { edges: direct, source: "direct" };

  // Use a short along-trace average and require agreement on both edges
  // between two groups of scans that do not share sample rows.
  const previous = [scan(-4), scan(-2)];
  const next = [scan(2), scan(4)];
  const scans = [...previous, center, ...next];
  if (scans.some(profile => profile.includes(null))) return null;
  const edges = pooledEdges(scans, middle);
  const beforeEdges = pooledEdges(previous, middle);
  const afterEdges = pooledEdges(next, middle);
  if (!edges || !beforeEdges || !afterEdges) return null;
  const tolerance = Math.max(1.2, 0.18 * (edges[0] + edges[1]));
  if (edges.some((edge, i) => Math.max(edge, beforeEdges[i], afterEdges[i])
      - Math.min(edge, beforeEdges[i], afterEdges[i]) > tolerance)) return null;
  return { edges, source: "pooled" };
}

function wallCandidates(section, middle, side, expected, corridor) {
  const values = side === 0
    ? section.center.slice(0, middle + 1).reverse()
    : section.center.slice(middle);
  // Second differences estimate local texture while discounting an intensity ramp.
  const differences = values.slice(1, -1).map((v, i) => Math.abs(values[i] - 2 * v + values[i + 2]));
  const noise = Math.max(1.5, 1.48 * median(differences));
  const lumen = median(values.slice(0, 3));
  const gradient = values.map((_, i) => {
    if (i < 3 || i + 3 >= values.length) return 0;
    return (values[i + 3] + values[i + 2] - values[i - 2] - values[i - 3]) / 2;
  });
  const candidates = [];
  for (let i = 3; i < values.length - 3; i += 1) {
    const offset = i / 2;
    const deviation = offset - expected;
    const rise = gradient[i];
    if (Math.abs(deviation) > corridor || rise < Math.max(4, 2.6 * noise)
        || rise <= gradient[i - 1] || rise < gradient[i + 1]) continue;
    if ((values[i + 2] + values[i + 3]) / 2 - lumen < Math.max(3, 2 * noise)) continue;
    if (values[i + 3] - values[i - 3] < 0.65 * rise) continue;
    const score = Math.min(rise / noise, 12);
    candidates.push({ offset, cost: -score + 1.5 * (deviation / corridor) ** 2 });
  }
  return candidates;
}

function trackWall(sections, middle, side, from, to, spacing) {
  const step = (to - from) / (sections.length + 1);
  const corridor = Math.min(5, Math.max(2, 0.28 * Math.max(from, to)));
  const jump = Math.max(1.5, 0.65 * spacing);
  let previous = [{ offset: from, cost: 0, path: [] }];
  const rows = sections.map((section, i) => wallCandidates(section, middle, side, from + step * (i + 1), corridor));
  for (const candidates of [...rows, [{ offset: to, cost: 0 }]]) {
    const next = [];
    for (const candidate of candidates) {
      let best = null;
      for (const state of previous) {
        const change = candidate.offset - state.offset - step;
        if (Math.abs(change) > jump) continue;
        const cost = state.cost + candidate.cost + 1.8 * (change / jump) ** 2;
        if (!best || cost < best.cost) best = { cost, path: state.path };
      }
      if (best) next.push({ offset: candidate.offset, cost: best.cost, path: [...best.path, candidate.offset] });
    }
    if (!next.length) return null;
    previous = next;
  }
  return previous[0].path.slice(0, -1);
}

function trackMissingEdges(measurements, sections, middle, spacing) {
  for (let i = 0; i < measurements.length; i += 1) {
    if (measurements[i] !== null) continue;
    const start = i;
    while (measurements[i + 1] === null) i += 1;
    const before = measurements[start - 1];
    const after = measurements[i + 1];
    // Limit the search to short, anchored runs. Long or open-ended gaps lack local constraints.
    if (!before || !after || (i - start + 2) * spacing > 26 || i - start >= 5) continue;
    const gap = sections.slice(start, i + 1);
    if (gap.includes(null)) continue;
    const left = trackWall(gap, middle, 0, before.edges[0], after.edges[0], spacing);
    const right = trackWall(gap, middle, 1, before.edges[1], after.edges[1], spacing);
    if (!left || !right) continue;
    for (const [j, l] of left.entries()) {
      measurements[start + j] = { edges: [l, right[j]], source: "tracked" };
    }
  }
}

export function analyzeProfile(points, image, polarity) {
  if (points.length < 3) throw new Error("Add at least three points along the vessel center.");
  const { length, positions } = pathSamples(points);
  if (length < 35) throw new Error("Extend the trace to at least 35 image pixels.");
  const middle = 2 * Math.max(8, Math.min(36, Math.round(Math.min(image.width, image.height) * 0.037)));
  const sections = positions.map((p, i) => crossSection(
    image, p, positions[Math.max(0, i - 2)], positions[Math.min(100, i + 2)], polarity, middle,
  ));
  const measurements = sections.map(section => measureEdges(section, middle));
  const widths = measurements.map(measurement => measurement ? measurement.edges[0] + measurement.edges[1] : null);
  const referenceWidths = widths.filter(width => width !== null).sort((a, b) => a - b);
  trackMissingEdges(measurements, sections, middle, length / (positions.length - 1));
  const supported = measurements.filter(Boolean).length;
  if (supported < 61) {
    throw new Error(`Visible edges at ${Math.round(supported / widths.length * 100)}% of samples. Correct the trace, switch polarity, or choose another frame.`);
  }
  const smoothed = widths.map((width, i) => {
    if (width !== null) {
      return median(widths.slice(Math.max(0, i - 2), i + 3).filter(value => value !== null));
    }
    const edges = measurements[i]?.edges;
    return edges ? edges[0] + edges[1] : null;
  });
  const reference = referenceWidths[Math.floor(0.8 * (referenceWidths.length - 1))];
  return { length, positions, widths: smoothed, reference, coverage: supported / widths.length,
    assisted: measurements.map(measurement => measurement?.source === "pooled"),
    tracked: measurements.map(measurement => measurement?.source === "tracked"),
    boundaries: measurements.map((measurement, i) => measurement
      ? [sections[i].at(0, -measurement.edges[0]), sections[i].at(0, measurement.edges[1])] : null),
    baseline: smoothed.map(width => narrowing(width, reference)) };
}

function narrowing(width, reference) {
  return width === null ? null : Math.max(0, 100 * (1 - width / reference));
}

export function spanCoverage(profile, start, end) {
  const selected = profile.widths.slice(start, end + 1);
  return selected.filter(value => value !== null).length / selected.length;
}

export function stentIssue(profile, start, end, targetPercent) {
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > 100 || end - start < 5) {
    return "Choose a span of at least 5% of the traced path.";
  }
  if (!Number.isFinite(targetPercent) || targetPercent < 50 || targetPercent > 100) {
    return "Enter a target width from 50% to 100% of the reference.";
  }
  if (spanCoverage(profile, start, end) < 0.75) {
    return "Choose a span with visible vessel edges at 75% or more of its samples.";
  }
  return null;
}

export function widenedWidth(width, index, start, end, targetWidth) {
  if (width === null || index < start || index > end) return width;
  const edge = Math.min(1, (index - start) / 3, (end - index) / 3);
  return width + edge * Math.max(0, targetWidth - width);
}

export function simulate(profile, start, end, targetPercent) {
  const issue = stentIssue(profile, start, end, targetPercent);
  if (issue) throw new Error(issue);
  const targetWidth = profile.reference * targetPercent / 100;
  return profile.widths.map((width, index) =>
    narrowing(widenedWidth(width, index, start, end, targetWidth), profile.reference));
}

export function simulatePlan(profile, stents) {
  if (!stents.length) throw new Error("Add a stent before running the simulation.");
  // All spans act on the same baseline. Overlaps use the largest requested
  // widening at that sample, so changing the order cannot change the result.
  return stents.reduce((combined, { start, end, target }) => {
    const simulated = simulate(profile, start, end, Number(target));
    return combined.map((value, i) => value === null ? null : Math.min(value, simulated[i]));
  }, profile.baseline);
}
