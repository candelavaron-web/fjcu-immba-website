/* =========================================================
   FJCU imMBA — Management dashboard (class #14, part 2)
   =========================================================
   Three layers, in the order a manager reads them:

     1. KPI cards     — the three-second pulse.
     2. Charts        — bar, pie and line: compare, split, trend.
     3. Action alerts — the queues that need somebody today.

   Nothing is calculated here. The page sends two dates and the
   database sends back the finished figures, because the rule that
   decides who may see platform-wide money has to live somewhere a
   browser cannot reach. rpc_dashboard() is security definer and
   raises 42501 for anybody who is not an administrator, so hiding
   this tab is a courtesy and not the protection.

   The charts are hand-drawn SVG. This site has no build step and
   no bundler, and a charting library would be the single heaviest
   thing on the page for three small pictures.
   ========================================================= */

(function () {
  "use strict";

  var API = window.DB;
  if (!API || typeof API.dashboard !== "function") return;

  var root = document.getElementById("tab-dashboard");
  if (!root) return;

  var $ = function (id) { return document.getElementById(id); };
  var body = $("dash-body");
  var fromInput = $("dash-from");
  var toInput = $("dash-to");
  var errorEl = $("dash-error");
  var generatedEl = $("dash-generated");

  var loaded = false;
  var inFlight = null;

  /* ---------- Formatting ---------- */

  function ntd(n) {
    return "NT$" + Math.round(Number(n) || 0).toLocaleString("en-US");
  }
  function num(n) {
    return (Number(n) || 0).toLocaleString("en-US");
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  /* Formatted from the local date parts, never with toISOString().
     Taipei is eight hours ahead of UTC, so local midnight on the 1st
     is 16:00 on the previous day in UTC — "this month" was starting
     on 30 November. The date the person picked is a local date and
     has to stay one all the way to the database. */
  function iso(d) {
    return d.getFullYear() + "-" +
      String(d.getMonth() + 1).padStart(2, "0") + "-" +
      String(d.getDate()).padStart(2, "0");
  }

  var STATUS_LABEL = {
    awaiting_payment: "Awaiting payment",
    ready_to_ship: "Ready to ship",
    shipped: "Shipped",
    completed: "Completed",
    cancelled: "Cancelled"
  };

  /* The status colours are the ones the marketplace already uses, so
     a slice in the pie and a badge in the table mean the same thing. */
  var STATUS_COLOUR = {
    completed: "#2f8f6b",
    shipped: "#1f5fa8",
    ready_to_ship: "#5b7fae",
    awaiting_payment: "#c49a3a",
    cancelled: "#b4553f"
  };

  var SERIES = ["#1f5fa8", "#2f8f6b", "#c49a3a", "#5b7fae", "#b4553f", "#7a6ca8", "#3f8fa0", "#9a7b4f"];

  /* ---------- Chart 1: bar — compare categories ---------- */

  function barChart(rows) {
    if (!rows.length) return empty("No completed sales in this period.");

    var max = Math.max.apply(null, rows.map(function (r) { return Number(r.value); }));
    var W = 680, H = 260, padL = 54, padR = 12, padT = 14, padB = 64;
    var plotW = W - padL - padR, plotH = H - padT - padB;
    var step = plotW / rows.length;
    var barW = Math.min(64, step * 0.6);

    /* Four gridlines, rounded so the axis reads in human numbers. */
    var ticks = 4, grid = "", i;
    for (i = 0; i <= ticks; i++) {
      var v = (max / ticks) * i;
      var y = padT + plotH - (plotH * i / ticks);
      grid += '<line x1="' + padL + '" y1="' + y + '" x2="' + (W - padR) + '" y2="' + y +
        '" class="ax-grid"/>' +
        '<text x="' + (padL - 8) + '" y="' + (y + 4) + '" class="ax-label" text-anchor="end">' +
        (v >= 1000 ? Math.round(v / 1000) + "k" : Math.round(v)) + "</text>";
    }

    var bars = rows.map(function (r, n) {
      var h = max ? (plotH * Number(r.value)) / max : 0;
      var x = padL + step * n + (step - barW) / 2;
      var y = padT + plotH - h;
      return '<g class="bar">' +
        '<rect x="' + x + '" y="' + y + '" width="' + barW + '" height="' + Math.max(h, 1) +
          '" rx="4" fill="' + SERIES[n % SERIES.length] + '"><title>' +
          esc(r.label) + ": " + ntd(r.value) + "</title></rect>" +
        '<text x="' + (x + barW / 2) + '" y="' + (y - 6) + '" class="bar-value" text-anchor="middle">' +
          (Number(r.value) >= 1000 ? Math.round(r.value / 1000) + "k" : Math.round(r.value)) + "</text>" +
        '<text x="' + (padL + step * n + step / 2) + '" y="' + (padT + plotH + 18) +
          '" class="ax-label" text-anchor="middle">' + esc(wrapLabel(r.label)) + "</text>" +
        "</g>";
    }).join("");

    return svg(W, H, grid +
      '<line x1="' + padL + '" y1="' + (padT + plotH) + '" x2="' + (W - padR) +
      '" y2="' + (padT + plotH) + '" class="ax-line"/>' + bars);
  }

  function wrapLabel(s) {
    return s.length > 13 ? s.slice(0, 12) + "…" : s;
  }

  /* ---------- Chart 2: pie — parts of a whole ---------- */

  function pieChart(rows) {
    if (!rows.length) return empty("No orders were placed in this period.");

    var total = rows.reduce(function (a, r) { return a + Number(r.value); }, 0);
    if (!total) return empty("No orders were placed in this period.");

    var cx = 130, cy = 130, r = 104, inner = 58;
    var angle = -Math.PI / 2;
    var slices = rows.map(function (row, n) {
      var share = Number(row.value) / total;
      var end = angle + share * Math.PI * 2;
      var colour = STATUS_COLOUR[row.label] || SERIES[n % SERIES.length];
      /* A single slice covering the whole circle cannot be drawn as an
         arc — the start and end points coincide. Draw a ring instead. */
      var d;
      if (share > 0.999) {
        d = "M " + (cx - r) + " " + cy + " a " + r + " " + r + " 0 1 1 " + (r * 2) + " 0 a " +
            r + " " + r + " 0 1 1 " + (-r * 2) + " 0 Z " +
            "M " + (cx - inner) + " " + cy + " a " + inner + " " + inner + " 0 1 0 " + (inner * 2) +
            " 0 a " + inner + " " + inner + " 0 1 0 " + (-inner * 2) + " 0 Z";
      } else {
        d = arc(cx, cy, r, inner, angle, end);
      }
      angle = end;
      return { d: d, colour: colour, row: row, share: share };
    });

    var paths = slices.map(function (s) {
      return '<path d="' + s.d + '" fill="' + s.colour + '" fill-rule="evenodd"><title>' +
        esc(STATUS_LABEL[s.row.label] || s.row.label) + ": " + num(s.row.value) +
        " (" + Math.round(s.share * 100) + "%)</title></path>";
    }).join("");

    var centre = '<text x="' + cx + '" y="' + (cy - 2) + '" class="pie-total" text-anchor="middle">' +
      num(total) + "</text>" +
      '<text x="' + cx + '" y="' + (cy + 18) + '" class="pie-total-label" text-anchor="middle">orders</text>';

    var legend = '<ul class="chart-legend">' + slices.map(function (s) {
      return '<li><span class="swatch" style="background:' + s.colour + '"></span>' +
        esc(STATUS_LABEL[s.row.label] || s.row.label) +
        '<b>' + num(s.row.value) + "</b>" +
        '<span class="muted">' + Math.round(s.share * 100) + "%</span></li>";
    }).join("") + "</ul>";

    return '<div class="pie-wrap">' + svg(260, 260, paths + centre) + legend + "</div>";
  }

  function arc(cx, cy, r, inner, a0, a1) {
    var large = a1 - a0 > Math.PI ? 1 : 0;
    var x0 = cx + r * Math.cos(a0), y0 = cy + r * Math.sin(a0);
    var x1 = cx + r * Math.cos(a1), y1 = cy + r * Math.sin(a1);
    var xi1 = cx + inner * Math.cos(a1), yi1 = cy + inner * Math.sin(a1);
    var xi0 = cx + inner * Math.cos(a0), yi0 = cy + inner * Math.sin(a0);
    return "M " + x0 + " " + y0 +
      " A " + r + " " + r + " 0 " + large + " 1 " + x1 + " " + y1 +
      " L " + xi1 + " " + yi1 +
      " A " + inner + " " + inner + " 0 " + large + " 0 " + xi0 + " " + yi0 + " Z";
  }

  /* ---------- Chart 3: line — change over time ---------- */

  function lineChart(rows) {
    if (rows.length < 2) return empty("Choose a range of at least two days to see a trend.");

    var max = Math.max.apply(null, rows.map(function (r) { return Number(r.value); }));
    if (!max) return empty("No completed sales in this period.");

    var W = 680, H = 260, padL = 54, padR = 16, padT = 16, padB = 46;
    var plotW = W - padL - padR, plotH = H - padT - padB;
    var stepX = rows.length > 1 ? plotW / (rows.length - 1) : plotW;

    var pts = rows.map(function (r, n) {
      return {
        x: padL + stepX * n,
        y: padT + plotH - (plotH * Number(r.value)) / max,
        row: r
      };
    });

    var ticks = 4, grid = "", i;
    for (i = 0; i <= ticks; i++) {
      var v = (max / ticks) * i;
      var y = padT + plotH - (plotH * i / ticks);
      grid += '<line x1="' + padL + '" y1="' + y + '" x2="' + (W - padR) + '" y2="' + y + '" class="ax-grid"/>' +
        '<text x="' + (padL - 8) + '" y="' + (y + 4) + '" class="ax-label" text-anchor="end">' +
        (v >= 1000 ? Math.round(v / 1000) + "k" : Math.round(v)) + "</text>";
    }

    var line = pts.map(function (p, n) { return (n ? "L" : "M") + p.x + " " + p.y; }).join(" ");
    var area = line + " L " + pts[pts.length - 1].x + " " + (padT + plotH) +
               " L " + pts[0].x + " " + (padT + plotH) + " Z";

    /* Labelling every day would be unreadable, so thin them out. */
    var every = Math.max(1, Math.ceil(rows.length / 9));
    var labels = pts.map(function (p, n) {
      if (n % every && n !== pts.length - 1) return "";
      return '<text x="' + p.x + '" y="' + (padT + plotH + 20) + '" class="ax-label" text-anchor="middle">' +
        esc(p.row.label) + "</text>";
    }).join("");

    var dots = pts.map(function (p) {
      return '<circle cx="' + p.x + '" cy="' + p.y + '" r="3.5" class="dot"><title>' +
        esc(p.row.label) + ": " + ntd(p.row.value) + "</title></circle>";
    }).join("");

    return svg(W, H,
      '<defs><linearGradient id="dash-fade" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="#1f5fa8" stop-opacity=".22"/>' +
      '<stop offset="1" stop-color="#1f5fa8" stop-opacity="0"/></linearGradient></defs>' +
      grid +
      '<path d="' + area + '" fill="url(#dash-fade)"/>' +
      '<path d="' + line + '" class="trend"/>' +
      dots + labels);
  }

  /* ---------- Shared pieces ---------- */

  function svg(w, h, inner) {
    return '<svg class="chart" viewBox="0 0 ' + w + " " + h + '" role="img" ' +
      'preserveAspectRatio="xMidYMid meet">' + inner + "</svg>";
  }

  function empty(msg) {
    return '<p class="chart-empty">' + esc(msg) + "</p>";
  }

  function card(title, note, inner) {
    return '<div class="panel chart-panel"><div class="panel-head"><div>' +
      "<h2>" + esc(title) + "</h2>" +
      '<p class="muted mb-0">' + esc(note) + "</p>" +
      "</div></div>" + inner + "</div>";
  }

  /* ---------- Rendering ---------- */

  function render(d) {
    var k = d.kpi, a = d.alerts;

    var kpis = [
      { label: "Completed orders", value: num(k.completed_orders),
        note: "Orders that reached completed, counted on the day they completed." },
      { label: "Transaction value", value: ntd(k.transaction_value),
        note: "Sum of those completed orders. This is trade, not our money." },
      { label: "Average order value", value: ntd(k.average_order_value),
        note: "Value ÷ completed orders. Shows 0, not an error, on an empty range." },
      { label: "Platform revenue at 5%", value: ntd(k.platform_revenue),
        note: "What a 5% fee on the above would earn. The figure that pays for the site." }
    ];

    var cards = '<div class="dash-kpis">' + kpis.map(function (x) {
      return '<div class="kpi-card"><p class="kpi-label">' + esc(x.label) + "</p>" +
        '<p class="kpi-value">' + x.value + "</p>" +
        '<p class="kpi-note">' + esc(x.note) + "</p></div>";
    }).join("") + "</div>";

    var alerts = [
      { n: a.pending_sellers, one: "account is waiting to be approved as a seller",
        many: "accounts are waiting to be approved as sellers", tab: "tab-market" },
      { n: a.stuck_orders, one: "order is stuck (unpaid over 3 days, or shipped over 7 days ago)",
        many: "orders are stuck (unpaid over 3 days, or shipped over 7 days ago)", tab: "tab-market" },
      { n: a.low_stock, one: "active listing has one item left or none",
        many: "active listings have one item left or none", tab: "tab-market" }
    ].filter(function (x) { return x.n > 0; });

    var alertsHTML = alerts.length
      ? '<ul class="dash-alerts">' + alerts.map(function (x) {
          return '<li><span class="alert-n">' + x.n + "</span>" +
            esc(x.n === 1 ? x.one : x.many) + "</li>";
        }).join("") + "</ul>"
      : '<p class="muted mb-0">Nothing is waiting. No unapproved sellers, no stuck orders, no empty listings.</p>';

    var period = d.range.from + " → " + d.range.to;

    body.innerHTML =
      cards +
      card("Needs attention now",
           "These three ignore the date filter on purpose: a queue does not care which month you are looking at.",
           alertsHTML) +
      card("Where the money comes from · " + period,
           "Completed sales by product category, read from the order lines — one order can hold several categories.",
           barChart(d.bar)) +
      '<div class="dash-two">' +
        card("How orders placed in this period ended up",
             "Counted on the day the order was placed, so the proportions describe this period's own orders.",
             pieChart(d.pie)) +
        card("Transaction value over time",
             "Completed sales per " + d.range.bucket + ". Quiet " + d.range.bucket +
             "s are kept in: a gap is information.",
             lineChart(d.line)) +
      "</div>";

    generatedEl.textContent = "Read from the database at " +
      new Date(d.generated_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) +
      " · " + d.range.days + " days, bucketed by " + d.range.bucket;
  }

  /* ---------- Loading ---------- */

  function showError(msg) {
    errorEl.hidden = false;
    errorEl.textContent = msg;
  }

  function load() {
    var from = fromInput.value, to = toInput.value;
    if (!from || !to) return;
    if (to < from) { showError("The end date is before the start date."); return; }

    errorEl.hidden = true;
    body.innerHTML = '<div class="panel"><p class="muted mb-0">Reading the database…</p></div>';

    var token = {};
    inFlight = token;

    return API.dashboard(from, to).then(function (res) {
      if (inFlight !== token) return;      /* a newer range won the race */
      if (res.error) {
        body.innerHTML = "";
        showError(res.error.message || "The dashboard could not be loaded.");
        return;
      }
      render(res.data);
    }).catch(function (err) {
      if (inFlight !== token) return;
      body.innerHTML = "";
      showError(err.message || "The dashboard could not be loaded.");
    });
  }

  /* ---------- Date range ---------- */

  function setRange(from, to) {
    fromInput.value = iso(from);
    toInput.value = iso(to);
  }

  function preset(kind) {
    var now = new Date();
    if (kind === "month") {
      setRange(new Date(now.getFullYear(), now.getMonth(), 1), now);
    } else {
      var days = Number(kind);
      var start = new Date(now);
      start.setDate(start.getDate() - (days - 1));
      setRange(start, now);
    }
    load();
  }

  /* Default view: the last 90 days, which is about a semester and is
     long enough for the trend line to say something. */
  (function defaults() {
    var now = new Date();
    var start = new Date(now);
    start.setDate(start.getDate() - 89);
    setRange(start, now);
  })();

  fromInput.addEventListener("change", load);
  toInput.addEventListener("change", load);
  $("dash-refresh").addEventListener("click", load);

  root.querySelectorAll("[data-preset]").forEach(function (btn) {
    btn.addEventListener("click", function () { preset(btn.getAttribute("data-preset")); });
  });

  /* Load the first time the tab is actually opened, and once on start
     if it is already the visible one. */
  function maybeLoad() {
    if (loaded || root.hidden) return;
    loaded = true;
    load();
  }

  var adminView = document.getElementById("view-admin");
  if (adminView) {
    new MutationObserver(maybeLoad).observe(adminView, { attributes: true, attributeFilter: ["hidden"] });
  }
  new MutationObserver(maybeLoad).observe(root, { attributes: true, attributeFilter: ["hidden"] });
  maybeLoad();
})();
