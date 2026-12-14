/* Dashboard de posgrado MGPP / MCPRI — sitio estático, datos agregados en data/datos.js */
(function () {
  "use strict";
  const D = window.DATA;
  const SIN = "Sin dato";
  const NF = new Intl.NumberFormat("es-PE");
  const NF1 = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
  const NF2 = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 2, minimumFractionDigits: 2 });
  const pct = (a, b) => (b ? NF1.format((100 * a) / b) + "%" : "–");
  // Paleta categórica (orden fijo, validada para daltonismo): azul, naranja, aqua, amarillo
  // Tonos sobrios de un solo color por programa (oscuro → claro → gris)
  const RAMPS = { MGPP: ["#173f73", "#3d7cc9", "#9dc0e8", "#c9ced6"], MCPRI: ["#6b1627", "#c2475d", "#e9a8b4", "#c9ced6"] };
  const ramp = () => RAMPS[state.prog];
  const GRAY = "#b9bfc8";

  Chart.register(ChartDataLabels);
  Chart.defaults.font.family = getComputedStyle(document.documentElement).fontFamily;
  Chart.defaults.font.size = 12;
  Chart.defaults.color = "#5b6575";
  Chart.defaults.plugins.legend.display = false;
  Chart.defaults.plugins.datalabels.display = false;
  Chart.defaults.maintainAspectRatio = false;
  Chart.defaults.animation = false; // dibujo inmediato: evita gráficos en blanco al cambiar de tamaño o en pantalla completa

  const ETAPAS = D.etapas;
  const COND = [
    ["Todos", null],
    ["Interesados", ETAPAS.slice(1)],
    ["Candidatos", ETAPAS.slice(2)],
    ["Postulantes", ETAPAS.slice(3)],
    ["No admitidos", ["No admitido"]],
    ["Admitidos", ETAPAS.slice(4)],
    ["Matriculados (alguna vez)", ["Estudiante activo", "Egresado", "No matriculado (2026-2)"]],
    ["Estudiantes activos 2026-2", ["Estudiante activo"]],
    ["Egresados", ["Egresado"]],
    ["No matriculados en 2026-2", ["No matriculado (2026-2)"]],
  ];

  const savedFit = localStorage.getItem("dash-fit");
  const state = { prog: "MGPP", periodos: new Set(), mod: "", cond: 0, sec: "embudo", fit: savedFit === null ? window.innerWidth >= 1100 : savedFit === "1" };
  let charts = [];
  let mapa = null;

  const P = () => D.programas[state.prog];
  const accent = () => getComputedStyle(document.body).getPropertyValue("--accent").trim();
  const accent2 = () => getComputedStyle(document.body).getPropertyValue("--accent-2").trim();

  // ---------- filtros ----------
  function keySet(ignoreCond) {
    const p = P();
    const cond = ignoreCond ? null : COND[state.cond][1];
    const s = new Set();
    p.keys.forEach(([adm, mod, et], i) => {
      if (state.periodos.size && !state.periodos.has(adm)) return;
      if (state.mod && mod !== state.mod) return;
      if (cond && !cond.includes(et)) return;
      s.add(i);
    });
    return s;
  }
  function count(dim, ks) {
    const m = new Map();
    for (const [k, c, n] of P().dims[dim] || []) if (ks.has(k)) m.set(c, (m.get(c) || 0) + n);
    return m;
  }
  function mean(metric, ks) {
    let s = 0, n = 0;
    for (const [k, sum, c] of P().nums[metric] || []) if (ks.has(k)) { s += sum; n += c; }
    return { mean: n ? s / n : null, n };
  }
  function ordered(m, order, opts = {}) {
    let rows = [...m.entries()];
    const sd = rows.filter((r) => r[0] === SIN);
    rows = rows.filter((r) => r[0] !== SIN);
    if (order) {
      rows.sort((a, b) => {
        const ia = order.indexOf(a[0]), ib = order.indexOf(b[0]);
        return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib) || String(a[0]).localeCompare(String(b[0]), "es", { numeric: true });
      });
    } else rows.sort((a, b) => (/^Otros/.test(a[0]) - /^Otros/.test(b[0])) || b[1] - a[1]);
    if (opts.top && rows.length > opts.top) {
      const rest = rows.slice(opts.top).reduce((t, r) => t + r[1], 0);
      rows = rows.slice(0, opts.top);
      if (opts.otros !== false) rows.push(["Otros (resto)", rest]);
    }
    return { rows, sd: sd.length ? sd[0][1] : 0 };
  }

  // ---------- componentes ----------
  const el = (tag, attrs = {}, html = "") => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    if (html) e.innerHTML = html;
    return e;
  };
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  function card(parent, title, cls = "") {
    const c = el("div", { class: "card " + cls });
    c.appendChild(el("h3", {}, esc(title)));
    parent.appendChild(c);
    return c;
  }
  function kpi(parent, label, value, sub, accentTop) {
    const k = el("div", { class: "kpi" + (accentTop ? " accent" : "") });
    k.innerHTML = `<div class="k-lab">${esc(label)}</div><div class="k-val">${value}</div>${sub ? `<div class="k-sub">${sub}</div>` : ""}`;
    parent.appendChild(k);
  }
  function tableHTML(rows, valid, sd, opts = {}) {
    const max = Math.max(1, ...rows.map((r) => r[1]));
    let h = `<table class="tbl${opts.bars ? " fixed" : ""}"><thead><tr><th>${esc(opts.head || "Categoría")}</th><th>Total</th><th>%</th>${opts.bars ? '<th class="bar"></th>' : ""}</tr></thead><tbody>`;
    for (const [c, n] of rows) {
      const tag = opts.tag && opts.tag(c) ? `<span class="tag">${opts.tag(c)}</span>` : "";
      h += `<tr><td title="${esc(c)}">${esc(c)}${tag}</td><td>${NF.format(n)}</td><td>${pct(n, valid)}</td>${opts.bars ? `<td class="bar"><div class="barwrap"><div class="barfill" style="width:${(100 * n) / max}%"></div></div></td>` : ""}</tr>`;
    }
    if (sd) h += `<tr class="sd"><td>${SIN}</td><td>${NF.format(sd)}</td><td>no se incluye en %</td>${opts.bars ? `<td class="bar"><div class="barwrap"><div class="barfill" style="width:${(100 * sd) / max}%"></div></div></td>` : ""}</tr>`;
    h += `</tbody><tfoot><tr><td>Total</td><td>${NF.format(valid + sd)}</td><td>${valid ? "100%" : "–"}</td>${opts.bars ? '<td class="bar"></td>' : ""}</tr></tfoot></table>`;
    return h;
  }

  /* Gráfico de barras de una dimensión. "Sin dato" se muestra aparte, en gris, y no entra en los %. */
  function barCard(parent, title, dim, ks, o = {}) {
    const c = card(parent, title, o.cls || "");
    if (o.legend) {
      c.querySelector("h3").appendChild(el("span", { class: "info", title: o.legend.join("\n"), tabindex: "0", "aria-label": "Leyenda" }, "i"));
      c.querySelector("h3").title = o.legend.join("\n");
    }
    const m = count(dim, ks);
    const { rows, sd } = ordered(m, o.order, { top: o.top });
    const valid = rows.reduce((t, r) => t + r[1], 0);
    if (!valid && !sd) { c.appendChild(el("div", { class: "empty" }, "Sin registros para este filtro")); return c; }
    const labels = rows.map((r) => r[0]);
    const vals = rows.map((r) => r[1]);
    const colors = rows.map(() => accent2());
    const wrap = el("div", { class: "chart " + (o.size || "") });
    const cv = el("canvas", { role: "img", "aria-label": title });
    wrap.appendChild(cv);
    c.appendChild(wrap);
    const horiz = o.horizontal ?? labels.length > 6;
    charts.push(new Chart(cv, {
      type: "bar",
      data: { labels: labels.map((l) => (state.fit && horiz ? (String(l).length > 14 ? String(l).slice(0, 13) + "…" : l) : wrapLabel(l, horiz ? (/w6|w8|w12/.test(o.cls || "") ? 30 : 20) : 12))), datasets: [{ data: vals, backgroundColor: colors, borderRadius: 4, borderSkipped: "start", maxBarThickness: horiz ? 22 : 56, categoryPercentage: 0.8 }] },
      options: {
        indexAxis: horiz ? "y" : "x",
        layout: { padding: horiz ? { right: 70 } : { top: 22, right: 8 } },
        scales: {
          [horiz ? "x" : "y"]: { beginAtZero: true, grid: { color: "#eef1f5" }, border: { display: false }, ticks: { precision: 0 } },
          [horiz ? "y" : "x"]: { grid: { display: false }, ticks: { autoSkip: false } },
        },
        plugins: {
          tooltip: { callbacks: {
            title: (it) => (o.legendMap && o.legendMap[labels[it[0].dataIndex]]) || labels[it[0].dataIndex],
            label: (it) => {
              const n = it.raw, lab = labels[it.dataIndex];
              return lab === SIN ? `${NF.format(n)} sin dato (fuera del %)` : `${NF.format(n)} · ${pct(n, valid)} de quienes tienen dato`;
            } } },
          datalabels: {
            display: true, anchor: "end", align: horiz ? "right" : "top", offset: 2, color: "#1d2430", font: { size: state.fit ? 10 : 11, weight: 600 },
            formatter: (n) => (horiz ? `${NF.format(n)} (${pct(n, valid)})` : NF.format(n)),
          },
        },
      },
    }));
    if (o.legend) c.appendChild(el("div", { class: "legend-note" }, o.legend.map(esc).join(" · ")));
    const sdm = o.showSD === false ? 0 : sd;
    meta(c, valid, sdm, () => tableHTML(rows, valid, sdm, { head: o.head }), o.note);
    return c;
  }

  function meta(c, valid, sd, tableFn, note) {
    const m = el("div", { class: "meta" });
    const left = `n = ${NF.format(valid)}${sd ? ` · <b>sin dato: ${NF.format(sd)}</b> <span class="long">(${pct(sd, valid + sd)}, fuera del gráfico y de los %)</span>` : ""}${note ? ` <span class="long">· ${note}</span>` : ""}`;
    m.innerHTML = `<span>${left}</span>`;
    if (tableFn) {
      const b = el("button", { type: "button" }, "Ver tabla");
      let t = null;
      b.onclick = () => {
        const ch = c.querySelector(".chart");
        if (t) { t.remove(); t = null; if (ch) ch.style.display = ""; b.textContent = "Ver tabla"; return; }
        t = el("div", { class: "scroll" }, tableFn());
        if (ch) { ch.style.display = "none"; c.insertBefore(t, ch); } else c.appendChild(t);
        b.textContent = "Ver gráfico";
      };
      m.appendChild(b);
    }
    c.appendChild(m);
  }

  function tableCard(parent, title, dim, ks, o = {}) {
    const c = card(parent, title, o.cls || "");
    const { rows, sd } = ordered(count(dim, ks), o.order, { top: o.top });
    const valid = rows.reduce((t, r) => t + r[1], 0);
    if (!valid && !sd) { c.appendChild(el("div", { class: "empty" }, "Sin registros para este filtro")); return c; }
    c.appendChild(el("div", { class: "scroll" }, tableHTML(rows, valid, sd, { head: o.head || "Categoría", bars: true, tag: o.tag })));
    if (o.note) c.appendChild(el("div", { class: "meta" }, `<span>${o.note}</span>`));
    return c;
  }

  function wrapLabel(t, w) {
    t = String(t);
    if (t.length <= w) return t;
    const words = t.split(" "), lines = [];
    let cur = "";
    for (const x of words) {
      if ((cur + " " + x).trim().length > w && cur) { lines.push(cur); cur = x; } else cur = (cur + " " + x).trim();
    }
    if (cur) lines.push(cur);
    return lines.length > 3 ? [...lines.slice(0, 2), lines.slice(2).join(" ").slice(0, w - 1) + "…"] : lines;
  }

  function section(title, desc) {
    const main = document.getElementById("main");
    const h = el("h2", { class: "sec-title" }, esc(title));
    if (desc) h.appendChild(el("span", { class: "info", title: desc.replace(/<[^>]+>/g, ""), tabindex: "0", "aria-label": "Descripción" }, "i"));
    main.appendChild(h);
    if (desc) main.appendChild(el("p", { class: "sec-desc" }, desc));
    const g = el("div", { class: "grid" });
    return { main, g };
  }

  // ---------- secciones ----------
  function etapaCounts(ks) {
    const m = new Map(ETAPAS.map((e) => [e, 0]));
    const p = P();
    for (const [k, , n] of p.dims.embudo) if (ks.has(k)) { const e = p.keys[k][2]; m.set(e, (m.get(e) || 0) + n); }
    return m;
  }
  function funnelFrom(m) {
    const g = (e) => m.get(e) || 0;
    const leads = [...m.values()].reduce((a, b) => a + b, 0);
    const inter = leads - g("No interesado");
    const cand = inter - g("No candidato");
    const post = cand - g("No postulante");
    const adm = post - g("No admitido");
    const mat = adm - g("Admitido no matriculado");
    return [
      { et: "Leads", n: leads, no: null },
      { et: "Interesados", n: inter, no: ["No interesados", g("No interesado")] },
      { et: "Candidatos", n: cand, no: ["No candidatos", g("No candidato")] },
      { et: "Postulantes", n: post, no: ["No postulantes", g("No postulante")] },
      { et: "Admitidos", n: adm, no: ["No admitidos", g("No admitido")] },
      { et: "Matriculados (1.er semestre)", n: mat, no: ["Admitidos que no se matricularon", g("Admitido no matriculado")] },
    ];
  }

  // Árbol de descomposición del embudo (como en el Power BI)
  function funnelTree(f, ks) {
    const p = P();
    const R = ramp(), dark = accent(), light = R[2];
    const lead = f[0].n || 1;
    const per = (state.periodos.size ? p.periods.filter((x) => state.periodos.has(x)) : p.periods);
    const admOf = (set) => funnelFrom(etapaCounts(set))[4].n;
    const kp = (fn) => new Set([...ks].filter(fn));
    let groups; // [[nombre|null, [[periodo, n]]]]
    if (p.modalities) {
      const mods = p.modalities.filter((md) => !state.mod || md === state.mod);
      groups = mods.map((md) => [md, per.map((pp) => [pp, admOf(kp((k) => p.keys[k][0] === pp && p.keys[k][1] === md))]).filter((x) => x[1] > 0)]).filter((g) => g[1].length);
    } else groups = [[null, per.map((pp) => [pp, admOf(kp((k) => p.keys[k][0] === pp))]).filter((x) => x[1] > 0)]];
    const sub = groups.map((g) => (g[0] && g[1].length > 5 ? 2 : 1));
    const nRows = groups.reduce((a, g, i) => a + Math.ceil(g[1].length / sub[i]), 0);
    const ncol = p.modalities ? 7 : 6;
    const W = 1200, NW = 136, BH = 34, BG = 6, GG = 14;
    const H = Math.max(400, 34 + nRows * (BH + BG) + (groups.length - 1) * GG);
    const lastW = sub.some((x) => x > 1) ? 2 * 104 + 6 : NW;
    const cx = (j) => (j === ncol - 1 ? W - lastW - 4 : 6 + j * ((W - lastW - NW - 40) / (ncol - 2)));
    const d = (H - 200) / 4, y0 = H - 150;
    const yP = (j) => y0 - j * d, yN = (j) => yP(j - 1) + d * 1.25;
    const e = (t) => esc(String(t));
    let o = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Embudo de conversión como árbol de descomposición" font-family="inherit">`;
    for (let j = 0; j < ncol; j++) o += `<rect x="${cx(j)}" y="2" width="${NW}" height="18" fill="#fff" stroke="#1d2430" stroke-width="1"/><text x="${cx(j) + NW / 2}" y="15" text-anchor="middle" font-size="11" font-weight="700" fill="#1d2430">E${j}</text>`;
    const link = (x1, y1, x2, y2) => { const mx = (x1 + x2) / 2; o += `<path d="M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}" fill="none" stroke="${dark}" stroke-opacity=".55" stroke-width="1.4"/>`; };
    const node = (j, y, name, n, parent) => {
      const x = cx(j), w = Math.max(2, (NW * n) / lead);
      const tip = `${name}: ${NF.format(n)} · ${pct(n, lead)} de los leads${parent ? ` · ${pct(n, parent)} de la etapa anterior` : ""}`;
      o += `<g><title>${e(tip)}</title><rect x="${x}" y="${y}" width="${NW}" height="16" fill="${light}"/><rect x="${x}" y="${y}" width="${w}" height="16" fill="${dark}"/>`;
      o += `<text x="${x + NW / 2}" y="${y + 12.5}" text-anchor="middle" font-size="12" font-weight="700" fill="${n / lead >= 0.6 ? "#fff" : "#1d2430"}">${e(pct(n, lead))}</text>`;
      o += `<text x="${x + 2}" y="${y + 32}" font-size="12.5" font-weight="700" fill="#1d2430">${e(name)}</text><text x="${x + NW - 2}" y="${y + 32}" text-anchor="end" font-size="12.5" fill="#1d2430">${NF.format(n)}</text>`;
      if (parent) o += `<text x="${x + NW - 2}" y="${y + 48}" text-anchor="end" font-size="11.5" fill="#7a828e">${e(pct(n, parent))}</text>`;
      o += `</g>`;
    };
    const names = ["Lead", "Interesados", "Candidatos", "Postulantes", "Admitidos"];
    const noNames = ["", "No interesados", "No candidatos", "No postulantes", "No admitidos"];
    for (let j = 1; j <= 4; j++) { link(cx(j - 1) + NW, yP(j - 1) + 8, cx(j), yP(j) + 8); link(cx(j - 1) + NW, yP(j - 1) + 8, cx(j), yN(j) + 8); }
    for (let j = 0; j <= 4; j++) node(j, yP(j), names[j], f[j].n, j ? f[j - 1].n : 0);
    for (let j = 1; j <= 4; j++) node(j, yN(j), noNames[j], f[j].no ? f[j].no[1] : f[j - 1].n - f[j].n, f[j - 1].n);
    // E5 (+E6): admitidos por modalidad y periodo
    let yb = 28 + Math.max(0, (H - 34 - nRows * (BH + BG) - (groups.length - 1) * GG) / 2);
    const bx = cx(ncol - 1), ax = cx(4) + NW, ay = yP(4) + 8;
    groups.forEach(([gname, rows], gi) => {
      const sc = sub[gi], nr = Math.ceil(rows.length / sc), bw = sc > 1 ? 104 : NW;
      const top = yb, bot = yb + nr * (BH + BG) - BG, mid = (top + bot) / 2;
      let sx = ax, sy = ay;
      if (gname) {
        const mx = cx(5), mw = NW - 24, tot = rows.reduce((a, r) => a + r[1], 0);
        link(ax, ay, mx, mid);
        o += `<g><title>${e(`${gname}: ${NF.format(tot)} admitidos`)}</title><rect x="${mx}" y="${mid - 17}" width="${mw}" height="34" fill="#fff" stroke="#1d2430"/><text x="${mx + mw / 2}" y="${mid - 3}" text-anchor="middle" font-size="12" font-weight="700" fill="#1d2430">${e(gname)}</text><text x="${mx + mw / 2}" y="${mid + 12}" text-anchor="middle" font-size="11.5" fill="#1d2430">${NF.format(tot)}</text></g>`;
        sx = mx + mw; sy = mid;
      }
      const bk = bx - 14, t1 = top + BH / 2, b1 = bot - BH / 2;
      o += `<path d="M${sx},${sy} C${(sx + bk) / 2},${sy} ${(sx + bk) / 2},${mid} ${bk},${mid}" fill="none" stroke="${dark}" stroke-opacity=".55" stroke-width="1.4"/>`;
      o += nr > 1 ? `<path d="M${bx},${t1} H${bk + 6} Q${bk},${t1} ${bk},${t1 + 6} V${b1 - 6} Q${bk},${b1} ${bk + 6},${b1} H${bx}" fill="none" stroke="${dark}" stroke-opacity=".55" stroke-width="1.4"/>` : `<path d="M${bk},${mid} H${bx}" stroke="${dark}" stroke-opacity=".55" stroke-width="1.4"/>`;
      rows.forEach(([pp, n], r) => {
        const y = top + (r % nr) * (BH + BG), x = bx + Math.floor(r / nr) * (bw + 6);
        o += `<g><title>${e(`Admisión ${pp}${gname ? " · " + gname : ""}: ${NF.format(n)} admitidos`)}</title><rect x="${x}" y="${y}" width="${bw}" height="${BH}" fill="${light}" fill-opacity=".45" stroke="#1d2430"/><text x="${x + bw / 2}" y="${y + 14}" text-anchor="middle" font-size="${sc > 1 ? 11 : 12}" font-weight="700" fill="#1d2430">Admisión ${e(pp)}</text><text x="${x + bw / 2}" y="${y + 28}" text-anchor="middle" font-size="12" fill="#1d2430">${NF.format(n)}</text></g>`;
      });
      yb = bot + BG + GG;
    });
    return o + `</svg>`;
  }

  function secEmbudo2() { return secEmbudo(true); }
  function secEmbudo(detail) {
    const p = P();
    const ks = keySet(true);
    const { main, g } = section(detail ? "Detalle del embudo por etapa y periodo" : "Análisis del embudo de conversión",
      "Lead: todos los posibles contactos. Interesado: tuvo contacto con el programa (mailing o redes). Candidato: se inscribió en la plataforma de admisión. Postulante: pagó su derecho de admisión. Admitido: aprobó la evaluación (entrevista, expediente y examen). Matriculado: se matriculó en su primer semestre. El estado actual se mide en el semestre " + D.corte + ".");
    main.appendChild(el("p", { class: "callout" }, `El filtro <b>Condición</b> no se aplica al embudo, porque el embudo muestra todas las etapas. La etapa Lead se registra desde ${state.prog === "MGPP" ? "la admisión 2023-2" : "la admisión 2023-1"}; en las admisiones anteriores los leads equivalen a los interesados.`));
    const m = etapaCounts(ks);
    const f = funnelFrom(m);
    if (!detail) {
      const kp = el("div", { class: "kpis" });
      f.forEach((s, i) => kpi(kp, s.et, NF.format(s.n), i ? `${pct(s.n, f[i - 1].n)} de la etapa anterior` : "100%", true));
      kpi(kp, "Egresados", NF.format(m.get("Egresado")), `${pct(m.get("Egresado"), f[5].n)} de los matriculados`, true);
      main.insertBefore(kp, null);
      main.appendChild(g);

    // Embudo
    const c = card(g, "Embudo de conversión (todas las admisiones seleccionadas)", "w12 ffull");
    const wrap = el("div", { class: "chart tall tree" });
    c.appendChild(wrap);
    wrap.innerHTML = funnelTree(f, ks);
    c.appendChild(el("div", { class: "meta" }, `<span>Barra y % superior: respecto del total de leads. % gris: respecto de la etapa anterior. E5: admitidos por ${p.modalities ? "modalidad y " : ""}periodo de admisión. Lead se registra desde ${state.prog === "MGPP" ? "2023-2" : "2023-1"}; antes, leads = interesados.</span>`));
    return;
    }
    main.appendChild(g);

    // Quiénes salen en cada etapa
    const c2 = card(g, "Quiénes no pasan a la etapa siguiente", p.modalities ? "" : "fs2");
    let h = `<table class="tbl"><thead><tr><th>Etapa</th><th>Total</th><th>% de la etapa previa</th></tr></thead><tbody>`;
    f.forEach((s, i) => { if (s.no) h += `<tr><td>${esc(s.no[0])}</td><td>${NF.format(s.no[1])}</td><td>${pct(s.no[1], f[i - 1].n)}</td></tr>`; });
    h += `</tbody></table>`;
    const ac = f[5].n;
    let h2 = `<table class="tbl" style="margin-top:14px"><thead><tr><th>Estado en ${D.corte} (matriculados)</th><th>Total</th><th>%</th></tr></thead><tbody>`;
    [["Estudiante activo", "Estudiantes activos"], ["Egresado", "Egresados"], ["No matriculado (2026-2)", "No matriculados en " + D.corte]].forEach(([e, l]) => { h2 += `<tr><td>${l}</td><td>${NF.format(m.get(e))}</td><td>${pct(m.get(e), ac)}</td></tr>`; });
    h2 += `</tbody></table>`;
    c2.appendChild(el("div", {}, h + h2));

    // Embudo por modalidad (solo MGPP)
    if (p.modalities) {
      const cm = card(g, "Embudo por modalidad", "");
      const mods = p.modalities.filter((md) => !state.mod || md === state.mod);
      const fm = mods.map((md) => [md, funnelFrom(etapaCounts(new Set([...ks].filter((k) => p.keys[k][1] === md))))]);
      let hm = `<table class="tbl"><thead><tr><th>Etapa</th>${fm.map(([md]) => `<th>${esc(md)}</th>`).join("")}</tr></thead><tbody>`;
      f.forEach((s, i) => { hm += `<tr><td>${esc(s.et.replace("Matriculados (1.er semestre)", "Matric. 1.er sem."))}</td>${fm.map(([, ff]) => `<td>${NF.format(ff[i].n)}</td>`).join("")}</tr>`; });
      hm += `<tr><td>Egresados</td>${mods.map((md) => `<td>${NF.format(etapaCounts(new Set([...ks].filter((k) => p.keys[k][1] === md))).get("Egresado"))}</td>`).join("")}</tr>`;
      hm += `<tr><td>Admitidos / postulantes</td>${fm.map(([, ff]) => `<td>${pct(ff[4].n, ff[3].n)}</td>`).join("")}</tr></tbody></table>`;
      cm.appendChild(el("div", {}, hm));
    }

    // Tabla por periodo con total de todas las admisiones
    const c3 = card(g, "Embudo por periodo de admisión", "w12 fs2");
    const per = state.periodos.size ? p.periods.filter((x) => state.periodos.has(x)) : p.periods;
    const byPer = per.map((pp) => {
      const s = new Set([...ks].filter((k) => p.keys[k][0] === pp));
      return [pp, funnelFrom(etapaCounts(s)), etapaCounts(s)];
    });
    const tot = funnelFrom(m);
    let t = `<div class="scroll"><table class="tbl"><thead><tr><th>Admisión</th>${tot.map((s) => `<th>${esc(s.et.replace("Matriculados (1.er semestre)", "Matric. 1.er sem."))}</th>`).join("")}<th>Egresados</th><th>Activos</th><th>No matric.</th><th>Adm. / post.</th></tr></thead><tbody>`;
    byPer.forEach(([pp, ff, mm]) => {
      t += `<tr><td>${pp}</td>${ff.map((s) => `<td>${NF.format(s.n)}</td>`).join("")}<td>${NF.format(mm.get("Egresado"))}</td><td>${NF.format(mm.get("Estudiante activo"))}</td><td>${NF.format(mm.get("No matriculado (2026-2)"))}</td><td>${pct(ff[4].n, ff[3].n)}</td></tr>`;
    });
    t += `</tbody><tfoot><tr><td>Total</td>${tot.map((s) => `<td>${NF.format(s.n)}</td>`).join("")}<td>${NF.format(m.get("Egresado"))}</td><td>${NF.format(m.get("Estudiante activo"))}</td><td>${NF.format(m.get("No matriculado (2026-2)"))}</td><td>${pct(tot[4].n, tot[3].n)}</td></tr></tfoot></table></div>`;
    c3.appendChild(el("div", {}, t));
    c3.appendChild(el("div", { class: "meta" }, `<span>El total suma todas las admisiones seleccionadas (${per[0]} a ${per[per.length - 1]}). Activos y No matric.: situación en ${D.corte}.</span>`));

    // Estado actual de admitidos por cohorte (barras apiladas)
    const c4 = card(g, `Situación en ${D.corte} de los admitidos, por cohorte`, "w6");
    const series = [["Estudiante activo", "Activo"], ["Egresado", "Egresado"], ["No matriculado (2026-2)", "No matriculado en " + D.corte], ["Admitido no matriculado", "Nunca se matriculó"]];
    const w4 = el("div", { class: "chart tall" }); const cv4 = el("canvas", { role: "img", "aria-label": "Situación de admitidos por cohorte" }); w4.appendChild(cv4); c4.appendChild(w4);
    charts.push(new Chart(cv4, {
      type: "bar",
      data: { labels: byPer.map((b) => b[0]), datasets: series.map(([e, l], i) => ({ label: l, data: byPer.map((b) => b[2].get(e)), backgroundColor: ramp()[i], borderColor: "#fff", borderWidth: { top: 2 }, borderSkipped: "start", maxBarThickness: 46 })) },
      options: { scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, beginAtZero: true, grid: { color: "#eef1f5" }, border: { display: false }, ticks: { precision: 0 } } },
        plugins: { legend: { display: true, position: "bottom", labels: { boxWidth: 10, boxHeight: 10, padding: 8 } }, tooltip: { mode: "index", intersect: false } } },
    }));

    // Trayectoria por semestre de estudio
    const c5 = card(g, "Matrícula por semestre de estudio (admitidos)", "w6");
    const tr = new Map();
    let maxI = 0;
    for (const [k, i, st, n] of p.tray) if (ks.has(k)) { const key = i + "|" + st; tr.set(key, (tr.get(key) || 0) + n); maxI = Math.max(maxI, i); }
    const sts = [["Matriculado", ramp()[0]], ["Egresado", ramp()[1]], ["No matriculado", ramp()[2]], ["Pendiente", ramp()[3]]].filter(([s]) => [...tr.keys()].some((k) => k.endsWith("|" + s)));
    const labs = Array.from({ length: maxI + 1 }, (_, i) => `${i + 1}`);
    const w5 = el("div", { class: "chart tall" }); const cv5 = el("canvas", { role: "img", "aria-label": "Matrícula por semestre de estudio" }); w5.appendChild(cv5); c5.appendChild(w5);
    charts.push(new Chart(cv5, {
      type: "bar",
      data: { labels: labs, datasets: sts.map(([s, col]) => ({ label: s, data: labs.map((_, i) => tr.get(i + "|" + s) || 0), backgroundColor: col, borderColor: "#fff", borderWidth: { top: 2 }, borderSkipped: "start", maxBarThickness: 40 })) },
      options: { scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, beginAtZero: true, grid: { color: "#eef1f5" }, border: { display: false }, ticks: { precision: 0 } } },
        plugins: { legend: { display: true, position: "bottom", labels: { boxWidth: 10, boxHeight: 10, padding: 8 } }, tooltip: { mode: "index", intersect: false } } },
    }));
    c5.appendChild(el("div", { class: "meta" }, `<span>Semestre 1 = semestre de ingreso de cada cohorte. Eje: semestre de estudio. Solo semestres transcurridos hasta ${D.corte}.</span>`));
  }

  function secSocio() {
    const ks = keySet();
    const { main, g } = section("Perfil sociodemográfico", "Datos de la ficha socioeconómica. Montos en soles mensuales. Los montos en 0 o vacíos se tratan como «sin dato».");
    const e = mean("so_edad", ks);
    const kp = el("div", { class: "kpis" });
    const tot = [...count("so_genero", ks).values()].reduce((a, b) => a + b, 0);
    kpi(kp, "Personas con ficha", NF.format(tot), "", true);
    kpi(kp, "Edad promedio", e.mean ? NF1.format(e.mean) + " años" : "–", `con dato: ${NF.format(e.n)}`, true);
    const gm = count("so_genero", ks);
    kpi(kp, "Mujeres", pct(gm.get("Femenino") || 0, tot), NF.format(gm.get("Femenino") || 0) + " personas", true);
    main.appendChild(kp);
    main.appendChild(g);
    barCard(g, "Edades", "so_edad", ks, { order: D.orden.edad, horizontal: false });
    barCard(g, "Escala de pago", "so_escala", ks, { order: ["A", "B", "C", "D", "E"] });
    barCard(g, "Género", "so_genero", ks);
    barCard(g, "Número de hijos dependientes", "so_hijos", ks, { order: ["0", "1", "2", "3", "4", "5"] });
    barCard(g, "Tenencia de vivienda", "so_vivienda", ks, { horizontal: true });
    barCard(g, "Estado civil", "so_civil", ks, { horizontal: true });
    barCard(g, "Ingreso familiar total", "so_ingreso", ks, { order: D.orden.soles, horizontal: true, cls: "w6" });
    barCard(g, "Egreso familiar total", "so_egreso", ks, { order: D.orden.soles, horizontal: true, cls: "w6" });
    barCard(g, "Lugar de residencia", "so_region", ks, { order: ["Lima", "Callao", "Otras regiones"], cls: "w3", horizontal: false });
    // mapa
    const c = card(g, "Departamento de residencia", "w6");
    const mdiv = el("div", { id: "mapa" }); c.appendChild(mdiv);
    const dep = count("so_depto", ks);
    setTimeout(() => drawMap(mdiv, dep), 0);
    tableCard(g, "Departamentos", "so_depto", ks, { cls: "w3", head: "Departamento" });
  }

  function drawMap(div, dep) {
    if (mapa) { mapa.remove(); mapa = null; }
    mapa = L.map(div, { scrollWheelZoom: false }).setView([-9.3, -75.0], 5);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 10, attribution: "&copy; OpenStreetMap" }).addTo(mapa);
    const co = P().coords;
    const max = Math.max(1, ...[...dep.entries()].filter(([d]) => d !== SIN).map(([, n]) => n));
    for (const [d, n] of dep) {
      if (!co[d]) continue;
      L.circleMarker(co[d], { radius: (state.fit ? 4 : 5) + (state.fit ? 14 : 22) * Math.sqrt(n / max), color: "#fff", weight: 2, fillColor: accent2(), fillOpacity: 0.75 })
        .bindTooltip(`${esc(d)}: ${NF.format(n)}`).addTo(mapa);
    }
    const pts = [...dep.keys()].filter((d) => co[d]).map((d) => co[d]);
    if (pts.length) { mapa.invalidateSize(); mapa.fitBounds(pts, { padding: [16, 16], maxZoom: 7 }); }
  }

  function secAcademico() {
    const ks = keySet();
    const { main, g } = section("Perfil académico", "Formación previa de todas las personas registradas en el proceso (desde lead). Use el filtro Condición para ver, por ejemplo, solo postulantes o admitidos.");
    const gr = count("ac_grado", ks);
    const tot = [...gr.entries()].filter(([c]) => c !== SIN).reduce((a, [, n]) => a + n, 0);
    const kp = el("div", { class: "kpis" });
    ["Bachiller", "Magíster", "Doctor"].forEach((x) => kpi(kp, x, pct(gr.get(x) || 0, tot), NF.format(gr.get(x) || 0) + " personas", true));
    const pe = ["Entrevista", "Expediente", "Examen escrito", "Nota final"].map((m) => [m, mean("ac_" + m, ks)]);
    main.appendChild(kp); main.appendChild(g);
    barCard(g, "Ranking de universidad de procedencia", "ac_top", ks, { order: ["Top 1", "Top 2", "Top 3", "Top 4", "Top 5", "Otros"], horizontal: false });
    barCard(g, "Tipo de universidad", "ac_tipo", ks, { horizontal: false });
    barCard(g, "Años desde su último grado académico", "ac_anios", ks, { order: D.orden.anios, horizontal: false });
    tableCard(g, "Universidad de procedencia", "ac_univ", ks, { cls: "w6", head: "Universidad" });
    if (P().dims.ac_carrera) tableCard(g, "Carrera agrupada", "ac_carrera", ks, { cls: "w6", head: "Carrera agrupada" });
    tableCard(g, "Profesión", "ac_prof", ks, { cls: "w6", head: "Profesión" });
    const c = card(g, "Promedio ponderado del proceso de admisión", "w6");
    const w = el("div", { class: "chart" }); const cv = el("canvas", { role: "img", "aria-label": "Promedios del proceso" }); w.appendChild(cv); c.appendChild(w);
    charts.push(new Chart(cv, {
      type: "bar",
      data: { labels: pe.map((x) => x[0]), datasets: [{ data: pe.map((x) => x[1].mean), backgroundColor: accent2(), borderRadius: 4, borderSkipped: "start", maxBarThickness: 60 }] },
      options: { layout: { padding: { top: 22 } }, scales: { y: { beginAtZero: true, grid: { color: "#eef1f5" }, border: { display: false } }, x: { grid: { display: false } } },
        plugins: { datalabels: { display: true, anchor: "end", align: "top", color: "#1d2430", font: { weight: 600 }, formatter: (v) => (v == null ? "–" : NF2.format(v)) },
          tooltip: { callbacks: { label: (it) => `Promedio ${it.raw == null ? "–" : NF2.format(it.raw)} · n = ${NF.format(pe[it.dataIndex][1].n)}` } } } },
    }));
    c.appendChild(el("div", { class: "meta" }, `<span>Promedio entre quienes tienen puntaje mayor que 0. n: ${pe.map((x) => `${x[0]} ${NF.format(x[1].n)}`).join(" · ")}</span>`));
  }

  function secEstudios() {
    const ks = keySet();
    const { main, g } = section("Estudios adicionales", "Institución donde realizaron cursos, diplomaturas, especializaciones, diplomados, maestrías y doctorados (hasta dos por tipo y persona). Los nombres de instituciones se muestran como están en la base.");
    main.appendChild(g);
    ["Cursos", "Diplomaturas", "Especializaciones", "Diplomados", "Maestrías", "Doctorados"].forEach((tp) => {
      const raw = count("esy_" + tp, ks);
      const c = card(g, tp, "");
      const years = [...new Set([...raw.keys()].map((x) => x.split("¦")[0]))].filter((y) => y !== SIN).sort().reverse();
      const sel = el("select", { "aria-label": "Año de " + tp, class: "mini-sel" }, `<option value="">Todos los años</option>` + years.map((y) => `<option>${y}</option>`).join("") + (raw.size && [...raw.keys()].some((x) => x.startsWith(SIN + "¦")) ? `<option value="${SIN}">Año sin dato</option>` : ""));
      c.querySelector("h3").appendChild(sel);
      const box = el("div", { class: "scroll" });
      c.appendChild(box);
      const draw = () => {
        const m = new Map();
        for (const [key, n] of raw) { const [y, org] = key.split("¦"); if (!sel.value || y === sel.value) m.set(org, (m.get(org) || 0) + n); }
        const { rows, sd } = ordered(m, null, { top: 25 });
        const valid = rows.reduce((s, r) => s + r[1], 0);
        box.innerHTML = valid || sd ? tableHTML(rows, valid, sd, { head: "Institución", bars: true }) : '<div class="empty">Sin registros</div>';
      };
      sel.onchange = draw; draw();
    });
  }

  function secResultados() {
    const ks = keySet();
    const { main, g } = section("Resultados intermedios del proceso de admisión", "Distribución de puntajes por criterio (escala 0 a 5, donde 5 es el más alto) entre quienes tienen ese criterio evaluado. Un 0 suele indicar que no se rindió o no se calificó esa parte.");
    main.appendChild(g);
    const dims = Object.keys(P().dims).filter((d) => d.startsWith("ri_"));
    for (const d of dims) {
      const nm = d.slice(3);
      const order = nm.includes("Examen") || nm.includes("Promedio de notas") ? D.orden.nota : nm.includes("ECAP") ? D.orden.ecap : ["0", "1", "1.5", "2", "2.5", "3", "3.5", "4", "4.5", "5"];
      barCard(g, nm, d, ks, { order, horizontal: false, cls: "w3" });
    }
  }

  function secLaboral() {
    const ks = keySet();
    const p = P();
    const gen = new Set(p.genericos);
    const { main, g } = section("Perfil laboral", "Centro de trabajo y cargo declarados al postular. Sueldo mensual en soles; los sueldos en 0 o vacíos se tratan como «sin dato» y no entran en el promedio.");
    const s = mean("la_sueldo", ks);
    const kp = el("div", { class: "kpis" });
    const tot = [...count("la_org", ks).values()].reduce((a, b) => a + b, 0);
    const sd = count("la_sueldo", ks).get(SIN) || 0;
    kpi(kp, "Personas con datos laborales", NF.format(tot), "", true);
    kpi(kp, "Sueldo promedio", s.mean ? "S/ " + NF.format(Math.round(s.mean)) : "–", `con dato: ${NF.format(s.n)} · sin dato: ${NF.format(sd)}`, true);
    const og = count("la_org", ks);
    kpi(kp, "Trabaja en el sector público", pct(og.get("Pública") || 0, (og.get("Pública") || 0) + (og.get("Privada") || 0)), "entre quienes indican tipo de organización", true);
    main.appendChild(kp); main.appendChild(g);
    tableCard(g, "Centro de trabajo", "la_centro", ks, { cls: "w6", head: "Centro de trabajo", top: 30, tag: (c) => (gen.has(c) ? "genérico" : ""), note: "«genérico»: el nombre no identifica la institución. Los centros con menos de 5 personas en el programa se agrupan." });
    barCard(g, "Sueldo mensual", "la_sueldo", ks, { order: D.orden.soles, horizontal: true, cls: "w6" });
    const EXP = ["1: menos de 3 años de experiencia", "2: 3 años o más de experiencia general", "3: 3 años o más de experiencia en el Estado", "4: hasta 1 año en mandos intermedios o altos en el Estado", "5: más de 1 año en mandos intermedios o altos en el Estado"];
    barCard(g, "Experiencia profesional (puntaje)", "la_exp", ks, { order: ["0", "1", "1.5", "2", "2.5", "3", "3.5", "4", "4.5", "5"], horizontal: false, legend: EXP, legendMap: Object.fromEntries(EXP.map((x) => [x[0], x])) });
    barCard(g, "Tipo de organización", "la_org", ks, { horizontal: false });
    barCard(g, "Tipo de poder (sector público)", "la_poder", ks, { horizontal: true, showSD: false, note: "solo organizaciones públicas" });
    barCard(g, "Grupo de cargo", "la_grupo", ks, { horizontal: true, cls: "w6", legend: ["Funcionario: funcionario, fiscal y gerencia", "Profesional especializado: asesor, abogado, auditor, docente, geógrafo, consultor y médico", "Asistente: asistente, auxiliar y técnico"] });
    tableCard(g, "Nivel de cargo", "la_nivel", ks, { cls: "w6", head: "Nivel", top: 20 });
    barCard(g, "Sector económico", "la_sector", ks, { horizontal: true, cls: "w6" });
    tableCard(g, "Actividad económica", "la_actividad", ks, { cls: "w6", head: "Actividad", top: 20 });
    tableCard(g, "Tipo de organismo (sector público)", "la_organismo", ks, { cls: "w6", head: "Tipo de organismo", top: 20 });
    tableCard(g, "Ministerio / municipalidad", "la_minmuni", ks, { cls: "w6", head: "Ministerio / municipalidad", top: 20 });
  }

  function secDesempeno() {
    const ks = keySet();
    const p = P();
    const { main, g } = section("Desempeño académico", "Notas de los admitidos que se matricularon. El código 999 de la base significa «sin dato»: se muestra aparte y no entra en promedios ni porcentajes.");
    main.appendChild(el("p", { class: "callout" }, "Categorías de notas: 18 a 20 Excelente · 15 a 17 Muy bueno · 12 a 14 Bueno · 10 a 11 Regular · 1 a 9 Deficiente · 0 Muy deficiente (notas redondeadas al entero)."));
    const kp = el("div", { class: "kpis" });
    const pr = mean("de_promedio", ks), cr = mean("de_craest", ks);
    kpi(kp, "Promedio general ponderado", pr.mean ? NF2.format(pr.mean) : "–", `con dato: ${NF.format(pr.n)}`, true);
    kpi(kp, "CRAEST promedio", cr.mean ? NF2.format(cr.mean) : "–", `con dato: ${NF.format(cr.n)}`, true);
    main.appendChild(kp); main.appendChild(g);
    barCard(g, "Coeficiente de Rendimiento Académico Estándar (CRAEST)", "de_craest", ks, { order: D.orden.craest, horizontal: false, cls: "w6" });
    barCard(g, "Promedio general ponderado de cursos", "de_promedio", ks, { order: D.orden.nota, horizontal: false, cls: "w6" });
    p.notasLabels.forEach((lab, j) => barCard(g, lab, "de_nota" + j, ks, { order: D.orden.nota, horizontal: false }));
  }

  function secNotas() {
    const { main } = section("Notas sobre los datos", "");
    const p = D.programas;
    const f = (x) => NF.format(x);
    const n = el("div", { class: "notes" });
    n.innerHTML = `
      <h3>Fuente</h3>
      <ul>
        <li>Copias limpias de las bases MGPP y MCPRI 2026-2 (después de la normalización de textos registrada en el archivo de cambios). Corte de datos: semestre ${D.corte}. Sitio generado el ${D.generado}.</li>
        <li>Registros por hoja — MGPP: ${Object.entries(p.MGPP.filas).map(([k, v]) => `${k} ${f(v)}`).join(", ")}. MCPRI: ${Object.entries(p.MCPRI.filas).map(([k, v]) => `${k} ${f(v)}`).join(", ")}.</li>
      </ul>
      <h3>Correcciones respecto de los dashboards de Power BI</h3>
      <ul>
        <li>El total del embudo suma <b>todas</b> las admisiones seleccionadas (en MGPP el total anterior se detenía en 2024-2).</li>
        <li>La rama de quienes no aprobaron la admisión se rotula <b>No admitidos</b> (antes aparecía como «Admitidos»).</li>
        <li>Los rangos de sueldo, ingreso y egreso se muestran en orden ascendente, con «Sin dato» al final.</li>
        <li>El código <b>999</b> en las notas, CRAEST, promedio y créditos se trata como «sin dato»: se muestra explícitamente y no se promedia.</li>
        <li>Sueldos, ingresos y egresos en <b>0</b> se tratan como «sin dato».</li>
        <li>En ${f(p.MGPP.checks.socio_filas_desplazadas_egreso_sin_dato)} fichas de MGPP con la fila desplazada (el egreso repetía el sueldo), el egreso familiar se considera «sin dato».</li>
        <li>Las instituciones de estudios adicionales vacías ya no se cuentan como una categoría.</li>
      </ul>
      <h3>Cómo leer los filtros</h3>
      <ul>
        <li><b>Admisión</b>: periodo en que la persona entró al proceso. Sin selección se muestran todos.</li>
        <li><b>Modalidad</b> (solo MGPP): presencial o a distancia, según la hoja Datos.</li>
        <li><b>Condición</b>: hasta qué etapa llegó la persona, o su situación en ${D.corte} si fue admitida. Se cruza con las demás hojas por código y periodo de admisión.</li>
        <li>Los porcentajes se calculan sobre quienes tienen dato en esa variable.</li>
      </ul>
      <h3>Limitaciones conocidas (pendientes en la base)</h3>
      <ul>
        <li>No hay datos de graduados (la columna E6 y la hoja de perfil laboral de graduados están vacías), por eso no se incluyen.</li>
        <li>Hay centros de trabajo genéricos («Municipalidad», «Independiente», etc.) que no identifican la institución; se marcan como «genérico».</li>
        <li>Algunos valores de «Tipo de organismo» y «Tipo de poder» no corresponden a su lista; se muestran tal como están hasta que se reclasifiquen.</li>
        <li>Registros que no se pudieron cruzar con la hoja Datos (aparecen solo con «Condición: Todos»): MGPP ${f(p.MGPP.checks.academico_sin_union + p.MGPP.checks.laboral_sin_union)}, MCPRI ${f(p.MCPRI.checks.academico_sin_union + p.MCPRI.checks.laboral_sin_union)}.</li>
      </ul>
      <h3>Privacidad</h3>
      <ul>
        <li>El sitio solo contiene conteos y sumas por grupo (periodo, modalidad y condición). No incluye nombres, DNI, códigos, fechas de nacimiento ni registros individuales.</li>
        <li>Los centros de trabajo con menos de 5 personas en el programa se agrupan en «Otros centros».</li>
      </ul>`;
    main.appendChild(n);
  }

  const SECS = { embudo: secEmbudo, embudo2: secEmbudo2, socio: secSocio, academico: secAcademico, estudios: secEstudios, resultados: secResultados, laboral: secLaboral, desempeno: secDesempeno, notas: secNotas };

  // ---------- render ----------
  function render() {
    Chart.defaults.font.size = state.fit ? 11 : 12;
    charts.forEach((c) => c.destroy()); charts = [];
    if (mapa) { mapa.remove(); mapa = null; }
    document.getElementById("main").innerHTML = "";
    document.body.dataset.prog = state.prog;
    document.querySelectorAll(".prog-switch button").forEach((b) => b.classList.toggle("active", b.dataset.prog === state.prog));
    document.querySelectorAll("#nav a").forEach((a) => a.classList.toggle("active", a.dataset.sec === state.sec));
    document.getElementById("titulo").textContent = state.prog === "MGPP" ? "Dashboard MGPP" : "Dashboard MCPRI";
    document.getElementById("corte").textContent = D.corte;
    const n = [...keySet(true)].length ? etapaCounts(keySet()).values() : [];
    const tot = [...n].reduce((a, b) => a + b, 0);
    document.getElementById("f-resumen").textContent = `${NF.format(tot)} personas en el embudo con estos filtros`;
    document.body.classList.toggle("fit", state.fit);
    const fb = document.getElementById("btn-fit");
    fb.setAttribute("aria-pressed", state.fit); fb.textContent = state.fit ? "Modo pantalla: sí" : "Modo pantalla: no";
    (SECS[state.sec] || secEmbudo)();
    layoutFit();
  }

  /* Modo pantalla: reparte las tarjetas en 2 o 3 filas para que la sección quepa sin desplazarse. */
  function layoutFit() {
    const g = document.querySelector("#main .grid");
    if (!g) return;
    if (!state.fit || state.sec === "notas") { g.style.gridTemplateColumns = ""; g.style.gridTemplateRows = ""; return; }
    const cards = [...g.children];
    const full = cards.some((c) => c.classList.contains("ffull"));
    const cells = cards.reduce((s, c) => s + (c.classList.contains("ffull") ? 0 : c.classList.contains("fs2") ? 2 : 1), 0);
    if (full && !cells) { g.style.gridTemplateColumns = "minmax(0, 1fr)"; g.style.gridTemplateRows = "minmax(0, 1fr)"; return; }
    const rows = cells <= 3 ? 1 : cells <= 8 ? 2 : 3;
    const cols = Math.ceil(cells / rows);
    g.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
    g.style.gridTemplateRows = `repeat(${rows}, minmax(0, 1fr))`;
    if (mapa) setTimeout(() => mapa.invalidateSize(), 50);
    requestAnimationFrame(() => charts.forEach((c) => { c.resize(); c.update("none"); }));
  }

  function buildFilters() {
    const p = P();
    const box = document.getElementById("f-periodos");
    box.innerHTML = "";
    const all = el("button", { type: "button", class: "chip" + (state.periodos.size ? "" : " on") }, "Todas");
    all.onclick = () => { state.periodos.clear(); buildFilters(); render(); };
    box.appendChild(all);
    p.periods.forEach((x) => {
      const b = el("button", { type: "button", class: "chip" + (state.periodos.has(x) ? " on" : ""), "aria-pressed": state.periodos.has(x) }, x);
      b.onclick = () => { state.periodos.has(x) ? state.periodos.delete(x) : state.periodos.add(x); buildFilters(); render(); };
      box.appendChild(b);
    });
    const mw = document.getElementById("f-mod-wrap");
    const ms = document.getElementById("f-mod");
    mw.style.display = p.modalities ? "" : "none";
    if (p.modalities) ms.innerHTML = `<option value="">Todas</option>` + p.modalities.map((m) => `<option ${state.mod === m ? "selected" : ""}>${esc(m)}</option>`).join("");
    const cs = document.getElementById("f-cond");
    cs.innerHTML = COND.map((c, i) => `<option value="${i}" ${state.cond === i ? "selected" : ""}>${esc(c[0])}</option>`).join("");
  }

  document.getElementById("btn-fit").onclick = () => { state.fit = !state.fit; localStorage.setItem("dash-fit", state.fit ? "1" : "0"); render(); };
  document.getElementById("btn-full").onclick = () => {
    if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.();
  };
  document.addEventListener("fullscreenchange", () => {
    document.getElementById("btn-full").textContent = document.fullscreenElement ? "Salir de pantalla completa" : "Pantalla completa";
  });
  let rT = null, lastW = window.innerWidth, lastH = window.innerHeight;
  window.addEventListener("resize", () => {
    clearTimeout(rT);
    rT = setTimeout(() => {
      if (Math.abs(window.innerWidth - lastW) < 2 && Math.abs(window.innerHeight - lastH) < 2) return;
      lastW = window.innerWidth; lastH = window.innerHeight; render();
    }, 180);
  });
  document.addEventListener("fullscreenchange", () => setTimeout(render, 250));
  document.getElementById("f-mod").onchange = (e) => { state.mod = e.target.value; render(); };
  document.getElementById("f-cond").onchange = (e) => { state.cond = +e.target.value; render(); };
  document.getElementById("f-reset").onclick = () => { state.periodos.clear(); state.mod = ""; state.cond = 0; buildFilters(); render(); };
  document.querySelectorAll(".prog-switch button").forEach((b) => (b.onclick = () => {
    state.prog = b.dataset.prog; state.periodos.clear(); state.mod = ""; buildFilters(); render(); syncHash();
  }));
  document.querySelectorAll("#nav a").forEach((a) => (a.onclick = (e) => { e.preventDefault(); state.sec = a.dataset.sec; render(); syncHash(); window.scrollTo({ top: 0 }); }));

  function syncHash() { history.replaceState(null, "", `#${state.prog.toLowerCase()}/${state.sec}`); }
  function readHash() {
    const [pr, sec] = location.hash.replace("#", "").split("/");
    if (pr && D.programas[pr.toUpperCase()]) state.prog = pr.toUpperCase();
    if (sec && SECS[sec]) state.sec = sec;
  }
  readHash();
  buildFilters();
  render();
})();
