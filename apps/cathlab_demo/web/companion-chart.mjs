import { sampledValues } from './extraction-display.mjs';

export function createCompanionChart(chart, { owns, onArc }) {
  let current = null, rendered = null, renderedPrecision = null, rendering = false, disposed = false, installed = false, signature = '';
  function shapes() {
    if (!current || chart.hidden || !rendered || rendering) return;
    const items = [];
    for (const [interval, simulated] of [[current.interval, false], [current.simulated, true]]) {
      if (interval) items.push({ type: 'rect', xref: 'x', yref: 'paper', y0: 0, y1: 1,
        x0: interval.proximal_arc_mm, x1: interval.distal_arc_mm,
        fillcolor: simulated ? '#8a4eab0a' : '#ec740014',
        line: { color: simulated ? '#8a4eab' : '#c46000', width: 1, dash: simulated ? 'dash' : 'solid' }, layer: 'below' });
    }
    if (current.position) items.push({ name: 'linked-position', type: 'line', xref: 'x', yref: 'paper', y0: 0, y1: 1,
      x0: current.position.arc, x1: current.position.arc, line: { color: '#125891', width: 2, dash: current.persistent ? 'solid' : 'dot' } });
    const next = JSON.stringify(items);
    if (next !== signature) { signature = next; void Plotly.relayout(chart, { shapes: items }); }
  }
  async function render() {
    if (rendering || disposed || !current) return;
    const snapshot = current;
    const g = snapshot.geometry;
    const diameter = sampledValues(g?.arc_length_mm, g?.diameter_mm);
    chart.hidden = !snapshot.visible || !diameter;
    if (chart.hidden || !owns(snapshot.context) || !globalThis.Plotly) return;
    if (rendered === g && renderedPrecision === snapshot.full) { shapes(); return; }
    rendering = true;
    try {
      await Plotly.react(chart, [{ name: 'Diameter', x: g.arc_length_mm, y: diameter,
        type: 'scatter', mode: 'lines', connectgaps: false, line: { color: '#315d99', width: 2 },
        hovertemplate: snapshot.full ? '%{x} mm · %{y} mm<extra></extra>' : '%{x:.2f} mm · %{y:.2f} mm<extra></extra>' }], {
        height: chart.clientHeight || 260, margin: { l: 61, r: 18, t: 10, b: 42 }, showlegend: false,
        paper_bgcolor: '#fff', plot_bgcolor: '#f5fafa', font: { color: '#365460', size: 11 },
        xaxis: { title: { text: 'Distance along vessel (mm)' }, fixedrange: true, range: [g.arc_length_mm[0], g.arc_length_mm.at(-1)] },
        yaxis: { title: { text: 'Diameter (mm)' }, fixedrange: true }, shapes: [],
      }, { displayModeBar: false, responsive: true, displaylogo: false });
      if (disposed || !owns(snapshot.context) || current?.geometry !== g) { chart.hidden = true; if (disposed) Plotly.purge(chart); return; }
      rendered = g; renderedPrecision = snapshot.full; signature = '';
      if (!installed) {
        chart.on('plotly_hover', event => onArc(event.points[0]?.x, false));
        chart.on('plotly_unhover', () => onArc(null, false));
        chart.on('plotly_click', event => onArc(event.points[0]?.x, true));
        installed = true;
      }
    } finally {
      rendering = false;
      if (current && current !== snapshot) void render();
      else shapes();
    }
  }
  return {
    sync(props) { current = props; void render().catch(() => { chart.hidden = true; }); },
    resize(height) {
      chart.style.height = height + 'px';
      if (chart.data && !disposed) void Plotly.relayout(chart, { height, width: chart.clientWidth }).catch(() => {});
    },
    clear() { current = null; rendered = null; chart.hidden = true; signature = ''; },
    dispose() { disposed = true; current = rendered = null; renderedPrecision = null; signature = ''; globalThis.Plotly?.purge(chart); },
  };
}
