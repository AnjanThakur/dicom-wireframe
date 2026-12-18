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
  await expect(chart).toBeVisible();
  await expect.poll(async () => (await chartRange(page)).end).toBeCloseTo(extended.end);
});

test("off-vessel points keep the shared trace editable without producing a practice chart", async ({ page }) => {
  await page.goto("/practice");
  await expect(page.getByRole("heading", { name: "Practice angiogram" })).toBeVisible();
  await mark(page, [[440, 120], [440, 163]]);
  await page.getByRole("button", { name: "Suggest trace" }).click();
  await expect(page.locator("#selection-notices")).toContainText("No reliable suggestion");
  await expect(page.locator("#point-count")).toHaveText("2 points");
  await mark(page, [[440, 206], [440, 249], [440, 292], [440, 335]]);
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

  await target.fill("500");
  await expect(compare).toHaveValue("");
  await expect(page.locator("#simulate")).toBeDisabled();
  await expect.poll(() => plot.evaluate(element => element.data.length)).toBe(1);
  await target.fill("18");
  await page.getByRole("button", { name: "Simulate width" }).click();
  await expect(compare).toHaveValue("2");
  await compare.selectOption("1");
  await expect(target).toHaveValue("22");
  await expect(page.locator("#simulation-interval")).toContainText("target 22.0 px");
  const [olderDownload] = await Promise.all([
    page.waitForEvent("download"), page.locator("#report").click(),
  ]);
  const older = JSON.parse(await readFile(await olderDownload.path(), "utf8"));
  expect(older.selectedSimulation).toBe("1");
  expect(older.simulation.spans[0].target).toBe(22);
  expect(older.simulation.widths).toEqual(older.simulations[0].widths);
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
  expect(report.simulation.id).toBe("3");
  expect(report.simulation.spans[1].target).toBe(20);
  expect(report.frame).toBe(1);
  expect(report.measuredImage).toMatch(/^data:image\/png/);
  expect(report.simulatedImage).not.toEqual(report.measuredImage);
  expect(report.paths[0].measurementId).toBe(report.measurementId);
  const [print] = await Promise.all([page.waitForEvent("download"), page.locator("#print-research").click()]);
  const html = await readFile(await print.path(), "utf8");
  expect(html).toContain("Simulation 3");
  expect(html).toContain(report.measurementId);
  expect(report.simulations[2].spans).toHaveLength(2);
  expect(report.simulations[2].widths.some((width, i) =>
    width !== null && width > report.measuredWidths[i])).toBe(true);
  expect(clinicalMutations).toEqual([]);

  await page.getByRole("button", { name: "Remove selected stent" }).click();
  await expect(page.getByRole("combobox", { name: "Stent", exact: true })).toHaveValue("1");
  await expect(compare).toHaveValue("");
  await compare.selectOption("3");
  await expect(page.locator("#practice-stent-select option")).toHaveCount(2);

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
  await expect(simulate).toBeDisabled();
  await expect(page.locator("#landing-notices")).toContainText("Uncertain edges");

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
  await expect(simulate).toBeDisabled();
  await start.fill(String(trace.end * 0.33));
  await expect(simulate).toBeEnabled();
  await simulate.click();
  await expect(page.locator("#simulation-interval")).toContainText("target 20.0 px");
  await target.fill("2");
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
  await page.locator("#proximal").fill(String(trace.end * 0.29));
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
  await mark(page, [[287, 243]]);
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
  await expect(library.locator("#library-frame-position")).toHaveText(/23 of /);
  expect(await library.evaluate(dialog => dialog.scrollHeight <= dialog.clientHeight + 1)).toBe(true);
  await library.getByRole("button", { name: "Open workspace" }).click();
  await expect(library).toBeHidden();
  await expect(page.getByRole("heading", { name: fixtureCase, exact: true })).toBeVisible();
});

test("assisted tracing accepts endpoint marks, and local walls and landing markers are editable", async ({ page }) => {
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto("/practice");
  await mark(page, [upperVessel[0], upperVessel.at(-1)]);
  await page.getByRole("button", { name: "Suggest trace" }).click();
  await expect(page.locator("#selection-notices")).toContainText("Check the proposed path");
  await page.getByRole("button", { name: "Analyze", exact: true }).click();
  const chart = page.locator("#cine-chart");
  await expect(chart).toBeVisible();
  const widths = () => chart.evaluate(element => Array.from(element.data[0].y));
  const before = await widths();

  const editor = page.getByRole("button", { name: "Edit walls", exact: true });
  const wall = page.getByRole("button", { name: "Vessel wall 2", exact: true });
  const applyWalls = page.getByRole("button", { name: "Apply walls", exact: true });
  const zoom = page.locator("#viewer-zoom-value");
  const canvas = page.locator("#viewer");
  const transform = () => canvas.evaluate(element => element.style.transform);
  await expect(wall).toBeHidden();
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  await expect(zoom).toHaveText("125%");
  const originalView = await transform();
  const imagePane = await page.locator("#viewer-surface").boundingBox();
  await editor.click();
  await expect(zoom).toHaveText("400%");
  await expect(wall).toBeVisible();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  expect(await page.locator("#viewer-surface").boundingBox()).toEqual(imagePane);
  const closeUp = await transform();
  await page.getByRole("button", { name: "Next wall sample" }).click();
  expect(await transform()).not.toBe(closeUp);
  const box = await wall.boundingBox();
  expect(box.width).toBeGreaterThanOrEqual(40);
  expect(box.height).toBeGreaterThanOrEqual(40);
  const angle = await wall.evaluate(element => parseFloat(element.style.getPropertyValue("--wall-leader-angle")));
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 10 * Math.cos(angle), y - 10 * Math.sin(angle), { steps: 5 });
  await page.mouse.up();
  await expect(applyWalls).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(zoom).toHaveText("125%");
  await expect(wall).toBeHidden();
  expect(await transform()).toBe(originalView);
  expect(await widths()).toEqual(before);
  await editor.click();
  await wall.press("ArrowRight");
  await expect(applyWalls).toBeEnabled();
  await applyWalls.click();
  await expect(zoom).toHaveText("125%");
  await expect.poll(async () => (await widths()).filter((width, i) => width !== before[i]).length).toBeGreaterThan(0);
  expect((await widths()).filter((width, i) => width !== before[i]).length).toBeLessThanOrEqual(5);

  await page.getByRole("button", { name: "Plan stent", exact: true }).click();
  const proximal = page.getByRole("button", { name: "Proximal boundary on angiogram" });
  const distal = page.getByRole("button", { name: "Distal boundary on angiogram" });
  await expect(proximal).toBeVisible();
  await expect(distal).toBeVisible();
  const slider = page.locator("#proximal");
  const original = Number(await slider.inputValue());
  const a = await proximal.boundingBox(), b = await distal.boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x + a.width) / 2, (a.y + b.y + a.height) / 2, { steps: 8 });
  await page.mouse.up();
  expect(Number(await slider.inputValue())).toBeGreaterThan(original);
  await expect(page.locator("#practice-target-width")).toBeVisible();
  expect(errors).toEqual([]);
});

test("nested side branches share only their junction and keep separate profiles and controls", async ({ page }) => {
  await page.goto("about:blank");
  const fixture = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 512;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = "#222";
    ctx.lineWidth = 14;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(47, 300);
    ctx.lineTo(475, 300);
    ctx.moveTo(145, 300);
    ctx.lineTo(300, 145);
    ctx.moveTo(215, 230);
    ctx.lineTo(135, 135);
    ctx.moveTo(265, 300);
    ctx.lineTo(409, 444);
    ctx.stroke();
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await page.route("**/practice/frame.png", route => route.fulfill({
    body: Buffer.from(fixture, "base64"), contentType: "image/png",
  }));
  await page.goto("/practice");
  const main = Array.from({ length: 20 }, (_, i) => [65 + 20 * i, 300]);
  const branch = Array.from({ length: 10 }, (_, i) => [145 + 14 * (i + 1), 300 - 14 * (i + 1)]);
  await mark(page, main.slice(0, 5));
  await page.getByRole("button", { name: "Start branch here" }).click();
  await mark(page, branch);
  await expect(page.locator("#selected-seed option:checked")).toHaveText("Branch point 5.10");
  await page.getByLabel("Draw on").selectOption("main");
  await mark(page, main.slice(5));
  await page.locator("#selected-seed").selectOption({ label: "Branch point 5.5" });
  await page.getByRole("button", { name: "Start branch here" }).click();
  await mark(page, [[202, 213], [188, 197], [174, 180], [148, 150]]);
  await expect(page.locator("#selected-seed option:checked")).toHaveText("Branch point 5.5.4");
  await page.getByRole("button", { name: "Suggest trace" }).click();
  await expect(page.locator("#selection-notices")).toContainText("Check the proposed path");
  await page.locator("#selected-seed").selectOption({ label: "Vessel point 11" });
  await page.getByRole("button", { name: "Start branch here" }).click();
  await mark(page, [[288, 323], [318, 353], [348, 383], [388, 423]]);
  await page.getByRole("button", { name: "Analyze", exact: true }).click();
  const chart = page.getByLabel("Selected vessel width charts");
  await expect(page.getByText("Main vessel · points 1–20", { exact: true })).toBeVisible();
  await expect(page.locator("#cine-chart").getByText("Branch 1 · from 5", { exact: true })).toBeVisible();
  const { paths, lengths } = await chart.evaluate(plot => ({
    paths: plot.data.map(line => ({ x: line.xaxis, start: line.x[0], valid: line.y.some(Number.isFinite) })),
    lengths: plot.data.map(line => line.x.at(-1)),
  }));
  expect(paths).toEqual([{ x: undefined, start: 0, valid: true }, { x: "x2", start: 0, valid: true }]);
  expect(lengths[0]).toBeCloseTo(380, 0);
  expect(lengths[1]).toBeCloseTo(Math.hypot(140, 140), 0);
  await page.getByRole("button", { name: "Plan stent", exact: true }).click();
  await expect(page.getByRole("button", { name: "Proximal boundary on angiogram" })).toBeVisible();
  await expect(page.locator("#cine-chart").getByText("Branch 1 · from 5", { exact: true })).toBeVisible();
  const active = page.getByLabel("Active vessel", { exact: true });
  const compare = page.getByLabel("Compare with", { exact: true });
  await expect(active.locator("option")).toHaveCount(4);
  await active.selectOption("side-2");
  await compare.selectOption("side-3");
  await expect(page.locator("#cine-chart").getByText("Branch 2 · from 5.5", { exact: true })).toBeVisible();
  await expect(page.locator("#cine-chart").getByText("Branch 3 · from 11", { exact: true })).toBeVisible();
  expect(await chart.evaluate(plot => plot.data.filter(line => line.y.some(Number.isFinite)).length)).toBe(2);
  await page.locator("#practice-target-width").fill("21");
  await page.getByRole("button", { name: "Simulate width", exact: true }).click();
  await expect(page.locator("#simulations")).toHaveValue("1");
  await active.selectOption("main");
  await expect(page.locator("#simulations")).toBeHidden();
  await active.selectOption("side-2");
  await expect(page.locator("#simulations")).toHaveValue("1");
  await page.getByRole("button", { name: "Edit walls", exact: true }).click();
  await page.getByRole("button", { name: "Vessel wall 2" }).press("ArrowRight");
  await page.getByRole("button", { name: "Apply walls", exact: true }).click();
  await expect(page.locator("#simulations")).toBeHidden();
});

test("Back and Forward restore practice views and keep the trace", async ({ page }) => {
  await page.goto("/practice");
  const nav = page.getByRole("navigation", { name: "Page navigation" });
  const back = nav.getByRole("button", { name: "Back", exact: true });
  const forward = nav.getByRole("button", { name: "Forward", exact: true });
  await expect(back).toBeDisabled();
  await expect(forward).toBeDisabled();

  await mark(page, [...upperVessel, ...lowerExtension]);
  await page.getByRole("button", { name: "Analyze", exact: true }).click();
  const width = page.locator("#cine-chart");
  await expect(width).toBeVisible();
  const original = await chartRange(page);
  await page.getByRole("button", { name: "Plan stent", exact: true }).click();
  await page.locator("#practice-target-width").fill("18");
  await page.locator("#simulate").click();
  await page.getByRole("button", { name: "Compare images" }).click();
  const compare = page.getByRole("dialog", { name: "Stent comparison", exact: true });
  await expect(compare.getByRole("navigation", { name: "Page navigation" })).toBeVisible();
  await back.click();
  await expect(compare).toBeHidden();
  await expect(forward).toBeEnabled();
  await forward.click();
  await expect(compare).toBeVisible();
  await back.click();
  await expect(page.locator("#simulations")).toHaveValue("1");

  await chooseCase(page, fixtureCase);
  await expect(back).toBeEnabled();
  await back.click();
  await expect(page.getByRole("heading", { name: "Practice angiogram", exact: true })).toBeVisible();
  await expect(width).toBeVisible();
  await expect.poll(() => chartRange(page)).toEqual(original);
  await expect(page.locator("#simulations")).toHaveValue("1");
  await forward.click();
  await expect(page.getByRole("heading", { name: fixtureCase, exact: true })).toBeVisible();
  await expect(forward).toBeDisabled();

  await page.getByRole("button", { name: "Studies", exact: true }).click();
  const studies = page.getByRole("dialog", { name: "Studies", exact: true });
  await expect(studies.getByRole("navigation", { name: "Page navigation" })).toBeVisible();
  await back.click();
  await expect(studies).toBeHidden();
  await forward.click();
  await expect(studies).toBeVisible();
});
