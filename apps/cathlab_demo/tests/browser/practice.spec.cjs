const { test, expect } = require("@playwright/test");
const { readFile } = require("node:fs/promises");

test.use({ viewport: { width: 1440, height: 960 } });
const upperVessel = [[345, 124], [341, 144], [335, 164], [328, 184], [319, 202], [309, 220]];
const lowerExtension = [[287, 243], [250, 284], [210, 326], [169, 373], [129, 425], [111, 465]];
const fixtureCase = "Demo case " + String.fromCodePoint(8212) + " mid-LAD";

async function mark(page, points) {
  const canvas = page.locator("#viewer");
  await expect.poll(() => canvas.evaluate(element => {
    return element.getContext("2d").getImageData(348, 131, 1, 1).data[3];
  })).toBe(255);
  const surface = page.locator("#viewer-surface");
  await surface.scrollIntoViewIfNeeded();
  const { width, height } = await canvas.evaluate(element => ({
    width: element.width, height: element.height,
  }));
  const box = await surface.boundingBox();
  const scale = Math.min(box.width / width, box.height / height);
  const left = box.x + (box.width - width * scale) / 2;
  const top = box.y + (box.height - height * scale) / 2;
  for (const [x, y] of points) await page.mouse.click(left + x * scale, top + y * scale);
}

function chartRange(page) {
  return page.locator("#cine-chart").evaluate(element => {
    const data = element.data[0];
    const range = element.layout.xaxis.range;
    return { start: data.x[0], end: data.x.at(-1), range, measured: data.y.some(Number.isFinite) };
  });
}

async function chooseCase(page, label) {
  await page.locator("#case-menu > summary").click();
  await page.getByRole("button", { name: label, exact: true }).click();
  await expect(page.getByRole("heading", { name: label, exact: true })).toBeVisible();
}

test("the shared workstation measures only the marked part of the default practice angiogram", async ({ page }) => {
  const clinicalRequests = [];
  page.on("request", request => {
    const path = new URL(request.url()).pathname;
    if (/^\/api\/v1\/cases\/.*\/(jobs|extraction|results|vessel-selection)$/.test(path)) {
      clinicalRequests.push(path);
    }
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Practice angiogram" })).toBeVisible();
  await expect(page.locator("#viewer-zoom-in")).toBeVisible();
  const analyze = page.getByRole("button", { name: "Analyze", exact: true });
  const count = page.locator("#point-count");
  const coverage = page.locator("#result-label");
  const chart = page.locator("#cine-chart");
  await expect(count).toHaveText("0 points");
  await expect(analyze).toBeDisabled();
  await expect(chart).toBeHidden();
  await mark(page, upperVessel);
  await expect(count).toHaveText("6 points");
  await analyze.click();
  await expect(coverage).toHaveText(/edge coverage/);
  await expect(chart).toBeVisible();
  const upper = await chartRange(page);
  expect(upper.measured).toBe(true);
  expect(upper.start).toBe(0);
  expect(upper.end).toBeGreaterThan(75);
  expect(upper.end).toBeLessThan(130);
  expect(upper.range).toEqual([0, upper.end]);
  await expect(page.getByRole("button", { name: "Plan stent" })).toBeVisible();

  await page.getByRole("button", { name: "Edit trace", exact: true }).click();
  await expect(count).toHaveText("6 points");
  await expect(chart).toBeHidden();
  await mark(page, lowerExtension);
  await analyze.click();
  await expect(coverage).toHaveText(/edge coverage/);
  await expect(chart).toBeVisible();
  const extended = await chartRange(page);
  expect(extended.end).toBeGreaterThan(upper.end * 2);
  expect(extended.range).toEqual([0, extended.end]);
  expect(clinicalRequests).toEqual([]);

  await chooseCase(page, fixtureCase);
  await expect(page.getByRole("heading", { name: "Results", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Physiology", exact: true })).toBeVisible();
  await chooseCase(page, "Practice angiogram");
  await expect(count).toHaveText("0 points");
  await expect(chart).toBeHidden();
});

test("off-vessel points keep the shared trace editable without producing a practice chart", async ({ page }) => {
  await page.goto("/practice");
  await expect(page.getByRole("heading", { name: "Practice angiogram" })).toBeVisible();
  await mark(page, [[440, 120], [440, 163], [440, 206], [440, 249], [440, 292], [440, 335]]);
  await page.getByRole("button", { name: "Analyze", exact: true }).click();
  await expect(page.locator("#selection-notices")).toContainText(/Visible edges at 0%/);
  await expect(page.locator("#cine-chart")).toBeHidden();
  await expect(page.locator("#point-count")).toHaveText("6 points");
  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(page.locator("#point-count")).toHaveText("0 points");
});

test("practice stent sliders and graph handles affect only the local simulated width span", async ({ page }) => {
  const clinicalMutations = [];
  page.on("request", request => {
    if (request.method() === "POST" && new URL(request.url()).pathname.startsWith("/api/v1/")) {
      clinicalMutations.push(request.url());
    }
  });
  await page.goto("/practice");
  await expect(page.getByRole("heading", { name: "Practice angiogram" })).toBeVisible();
  await mark(page, [...upperVessel, ...lowerExtension]);
  await page.getByRole("button", { name: "Analyze", exact: true }).click();
  const plot = page.locator("#cine-chart");
  await expect(plot).toBeVisible();
  const measured = await chartRange(page);

  await page.getByRole("button", { name: "Plan stent", exact: true }).click();
  const start = page.locator("#proximal");
  const end = page.locator("#distal");
  const proximalHandle = page.locator('[data-boundary="proximal_arc_mm"]');
  await expect(proximalHandle).toBeVisible();
  await expect(proximalHandle).toHaveAttribute("aria-label", /Proximal boundary .* px/);

  await start.fill(String(measured.end * 0.2));
  await end.fill(String(measured.end * 0.55));
  await expect(page.locator("#evaluation-status")).toHaveText(/edge coverage in span/);
  const before = Number(await start.inputValue());
  await proximalHandle.scrollIntoViewIfNeeded();
  const handle = await proximalHandle.boundingBox();
  await page.mouse.move(handle.x + handle.width / 2, handle.y + 15);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2 + 22, handle.y + 15, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => Number(await start.inputValue())).toBeGreaterThan(before);
  const placed = { start: Number(await start.inputValue()), end: Number(await end.inputValue()) };

  const target = page.getByRole("spinbutton", { name: "Target width (px)" });
  await target.fill("22");
  await page.getByRole("button", { name: "Simulate width" }).click();
  const compare = page.locator("#simulations");
  await expect(compare).toHaveValue("1");
  await expect.poll(() => plot.evaluate(element => element.data.length)).toBe(2);
  const first = await plot.evaluate((element, span) => {
    const [base, simulated] = element.data;
    const changed = base.y.flatMap((width, index) =>
      simulated.y[index] !== null && width !== simulated.y[index] ? [base.x[index]] : []);
    const sameGaps = base.y.every((width, i) =>
      (width === null || base.x[i] < span.start || base.x[i] > span.end) === (simulated.y[i] === null));
    return { changed, sameGaps,
      shapes: element.layout.shapes.map(item => item.name) };
  }, placed);
  expect(first.changed.length).toBeGreaterThan(0);
  expect(first.changed.every(x => x >= placed.start && x <= placed.end)).toBe(true);
  expect(first.sameGaps).toBe(true);
  expect(first.shapes).toContain("practice-proposed");
  expect(first.shapes).toContain("simulated-interval");

  await target.fill("18");
  await page.getByRole("button", { name: "Simulate width" }).click();
  await expect(compare).toHaveValue("2");
  await compare.selectOption("1");
  await expect(page.locator("#simulation-interval")).toContainText("target 22.0 px");
  await compare.selectOption("");
  await expect.poll(() => plot.evaluate(element => element.data.length)).toBe(1);
  await page.getByRole("button", { name: "Reset initial interval" }).click();
  expect(Number(await start.inputValue())).toBeCloseTo(measured.end * 0.3);
  expect(Number(await end.inputValue())).toBeCloseTo(measured.end * 0.7);

  await page.getByRole("button", { name: "Add stent", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Stent", exact: true })).toHaveValue("2");
  await start.fill(String(measured.end * 0.42));
  await end.fill(String(measured.end * 0.58));
  await target.fill("20");
  await page.getByRole("button", { name: "Simulate width" }).click();
  await expect(compare).toHaveValue("3");
  await expect(page.locator("#simulation-interval")).toHaveText(/2 stents/);
  await expect.poll(() => plot.evaluate(element =>
    element.layout.shapes.filter(shape => shape.name === "simulated-interval").length)).toBe(2);

  await page.getByRole("button", { name: "View provenance" }).click();
  await expect(page.locator("#ledger")).toContainText("Bundled synthetic cine");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download report", exact: true }).click(),
  ]);
  const report = JSON.parse(await readFile(await download.path(), "utf8"));
  expect(report.units).toBe("px");
  expect(report.simulations[2].spans).toHaveLength(2);
  expect(report.simulations[2].widths.some((width, i) =>
    width !== null && width > report.measuredWidths[i])).toBe(true);
  expect(clinicalMutations).toEqual([]);

  await page.getByRole("button", { name: "Remove selected stent" }).click();
  await expect(page.getByRole("combobox", { name: "Stent", exact: true })).toHaveValue("1");
  await expect(compare).toHaveValue("3");

  await page.getByRole("button", { name: "Edit trace", exact: true }).click();
  await expect(page.locator("#stent-card")).toBeHidden();
  await expect(plot).toBeHidden();
  await page.getByRole("button", { name: "Cancel edit" }).click();
  await expect(plot).toBeVisible();
});

test("practice inspection identifies a selected point on the same measured segment", async ({ page }) => {
  await page.goto("/practice");
  await expect(page.getByRole("heading", { name: "Practice angiogram" })).toBeVisible();
  await mark(page, upperVessel);
  await page.getByRole("button", { name: "Analyze", exact: true }).click();
  const inspect = page.getByRole("button", { name: "Inspect", exact: true });
  await expect(inspect).toBeVisible();
  await inspect.click();
  await mark(page, [[335, 164]]);
  const selection = page.getByRole("region", { name: "Selected vessel position" });
  await expect(selection).toBeVisible();
  await expect(selection).toContainText(/Measured width.*px/);
  await expect(page.locator("#plot-position")).toContainText("px along trace");
  await page.getByRole("button", { name: "Clear position" }).click();
  await expect(selection).toBeHidden();
});

test("practice target suggestions follow both landing boundaries and preserve the entered width", async ({ page }) => {
  await page.goto("/practice");
  await mark(page, [...upperVessel, ...lowerExtension]);
  await page.getByRole("button", { name: "Analyze", exact: true }).click();
  await page.getByRole("button", { name: "Plan stent", exact: true }).click();
  const target = page.getByRole("spinbutton", { name: "Target width (px)" });
  const suggestion = page.locator("#practice-width-suggestion");
  const apply = page.getByRole("button", { name: "Use suggestion" });
  const simulate = page.getByRole("button", { name: "Simulate width" });
  const start = page.locator("#proximal");
  const end = page.locator("#distal");
  const trace = await chartRange(page);
  await start.fill(String(trace.end * 0.2));
  await end.fill(String(trace.end * 0.55));
  await expect(suggestion).toHaveText(/Suggested [\d.]+ px · near P [\d.]+ px · near D [\d.]+ px/);
  await expect(target).toHaveValue("");
  await expect(simulate).toBeDisabled();
  const initialSuggestion = await suggestion.textContent();
  await apply.click();
  const applied = Number(await target.inputValue());
  expect(applied).toBe(Number(initialSuggestion.match(/Suggested ([\d.]+)/)[1]));
  await expect(simulate).toBeEnabled();

  await start.fill(String(trace.end * 0.12));
  await expect(apply).toBeVisible();
  expect(Number((await suggestion.textContent()).match(/Suggested ([\d.]+)/)[1])).not.toBe(applied);
  expect(Number(await target.inputValue())).toBe(applied);
  await end.fill(String(trace.end * 0.75));
  await expect(apply).toBeHidden();
  await end.fill(String(trace.end * 0.55));
  await expect(apply).toBeVisible();
  await start.fill("0");
  await expect(suggestion).toContainText("Need measurable vessel just outside both ends");
  await expect(apply).toBeHidden();
  await target.fill("20");
  await expect(simulate).toBeEnabled();
  await simulate.click();
  await expect(page.locator("#simulation-interval")).toContainText("target 20.0 px");
  await target.fill("1");
  await simulate.click();
  await expect(page.locator("#plot-note")).toHaveText("No widening at the selected target.");
  await page.locator("#simulations").selectOption("1");
  await expect(page.locator("#plot-note")).not.toHaveText("No widening at the selected target.");
});

test("practice widening draws on the measured vessel and stays aligned when zoomed", async ({ page }) => {
  await page.goto("/practice");
  await mark(page, [...upperVessel, ...lowerExtension]);
  await page.getByRole("button", { name: "Analyze", exact: true }).click();
  await page.getByRole("button", { name: "Plan stent", exact: true }).click();
  const trace = await chartRange(page);
  await page.locator("#proximal").fill(String(trace.end * 0.18));
  await page.locator("#distal").fill(String(trace.end * 0.43));
  await page.getByRole("spinbutton", { name: "Target width (px)" }).fill("16");
  await page.getByRole("button", { name: "Simulate width" }).click();

  const comparison = page.getByRole("group", { name: "Angiogram comparison" });
  const overlay = comparison.getByRole("checkbox", { name: "Show simulated widening" });
  await expect(comparison).toContainText("Measured edges");
  await expect(overlay).toBeChecked();
  const purplePixels = () => page.locator("#viewer").evaluate(canvas => {
    const { width, height } = canvas;
    const pixels = canvas.getContext("2d").getImageData(0, 0, width, height).data;
    const locations = [];
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] !== 115 || pixels[i + 1] !== 58 || pixels[i + 2] !== 163) continue;
      locations.push([(i / 4) % width, Math.floor(i / 4 / width)]);
    }
    return locations;
  });
  await expect.poll(async () => (await purplePixels()).length).toBeGreaterThan(25);
  const beforeZoom = await purplePixels();
  expect(beforeZoom.every(([x, y]) => x > 250 && x < 350 && y > 180 && y < 300)).toBe(true);

  await page.getByRole("button", { name: "Inspect", exact: true }).click();
  await mark(page, [[309, 220]]);
  const position = page.getByRole("region", { name: "Selected vessel position" });
  await expect(position).toContainText(/Measured width.*px/);
  await expect(position).toContainText(/Simulated width.*px/);
  await expect(position).toContainText(/Width added · [1-9][\d.]* px/);
  await page.getByRole("button", { name: "Clear position" }).click();
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  expect(await purplePixels()).toEqual(beforeZoom);

  await overlay.uncheck();
  await expect.poll(async () => (await purplePixels()).length).toBe(0);
  await expect.poll(() => page.locator("#cine-chart").evaluate(plot => plot.data.length)).toBe(2);
  await overlay.check();
  expect(await purplePixels()).toEqual(beforeZoom);
  await page.getByRole("button", { name: "Compare images" }).click();
  const compareImages = page.getByRole("dialog", { name: "Stent comparison" });
  await expect(compareImages.getByRole("heading", { name: "Measured vessel" })).toBeVisible();
  await expect(compareImages.getByRole("heading", { name: "Simulated widening" })).toBeVisible();
  await expect(page.locator("#comparison-summary")).toContainText(/px added/);
  await expect.poll(() => page.locator("#comparison-chart").evaluate(plot => plot.data?.length)).toBe(2);
  expect(await compareImages.evaluate(dialog => dialog.scrollHeight <= dialog.clientHeight + 1)).toBe(true);
  await compareImages.getByRole("button", { name: "Close" }).click();
  await expect(compareImages).toBeHidden();
  await page.locator("#simulations").selectOption("");
  await expect(comparison).toBeHidden();
  await expect.poll(async () => (await purplePixels()).length).toBe(0);
});

test("study browser previews a saved case and can open its workspace without page scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.route("**/api/v1/cases/case-0001", async route => {
    const response = await route.fetch();
    const record = await response.json();
    record.series.push({ ...record.series[0], series_id: "ser-second" });
    await route.fulfill({ response, json: record });
  });
  await page.route("**/api/v1/cases/case-0001/series/ser-second/frames/*", async route => {
    const response = await route.fetch({ url: route.request().url().replace("/ser-second/", "/ser-0001/") });
    await route.fulfill({ response });
  });
  await page.goto("/practice");
  await page.getByRole("button", { name: "Studies", exact: true }).click();
  const library = page.getByRole("dialog", { name: "Studies" });
  await library.getByRole("button", { name: fixtureCase, exact: true }).click();
  await expect(library.getByRole("heading", { name: fixtureCase, exact: true })).toBeVisible();
  const acquisition = library.getByRole("combobox", { name: "Acquisition" });
  await expect(acquisition).toHaveValue("ser-0001");
  await acquisition.selectOption("ser-second");
  await expect(acquisition).toHaveValue("ser-second");
  await expect.poll(() => library.locator("#library-image").evaluate(canvas =>
    canvas.getContext("2d").getImageData(200, 200, 1, 1).data[3])).toBe(255);
  await library.getByRole("slider", { name: "Frame" }).fill("22");
  await expect(library.locator("#library-frame-position")).toHaveText(/23 \/ /);
  expect(await library.evaluate(dialog => dialog.scrollHeight <= dialog.clientHeight + 1)).toBe(true);
  await library.getByRole("button", { name: "Open workspace" }).click();
  await expect(library).toBeHidden();
  await expect(page.getByRole("heading", { name: fixtureCase, exact: true })).toBeVisible();
});
