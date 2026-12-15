/* =========================================================
   FJCU imMBA — Live data from external APIs
   =========================================================
   Two keyless public APIs, each answering a question a real
   visitor asks before they ever write to us:

   1. Open-Meteo  — "what is it like on campus right now?"
      Asked by applicants planning a visit and by students
      deciding whether to come in for a seminar.
      https://api.open-meteo.com/v1/forecast
      Keyless. Refreshed every 15 minutes, which is also the
      interval at which the provider itself updates the
      current conditions (the response says interval: 900).

   2. Exchange rates — "can I afford this, in my money?"
      The fee cards are in New Taiwan dollars. Nobody decides
      whether they can afford a master's degree in a currency
      they do not earn.
      https://open.er-api.com/v6/latest/TWD
      Keyless. The provider publishes once a day, so asking
      more often than hourly would be wasted traffic.

      Note on the API choice: Frankfurter was the obvious
      candidate and it is not used here, because it serves
      European Central Bank reference rates and the ECB does
      not publish a New Taiwan dollar rate. The documentation
      had to be read before the integration, not after.

   Neither API takes a key, so both are called straight from
   the browser. Nothing about a visitor is sent to either one:
   the weather request carries the campus coordinates, and the
   rates request carries no parameters at all.

   Every widget built here has four states — loading, ok,
   error with a retry button, and stale — because a card that
   shows a number and nothing else cannot be trusted.
   ========================================================= */

(function () {
  "use strict";

  var MIN = 60 * 1000;

  /* ---------- The two sources ---------- */

  var CAMPUS = { lat: 25.0357, lon: 121.4341 }; /* Fu Jen, Xinzhuang */

  var WEATHER_URL =
    "https://api.open-meteo.com/v1/forecast" +
    "?latitude=" + CAMPUS.lat +
    "&longitude=" + CAMPUS.lon +
    "&current=temperature_2m,relative_humidity_2m,apparent_temperature," +
    "wind_speed_10m,precipitation,weather_code" +
    "&timezone=Asia%2FTaipei";

  var FX_URL = "https://open.er-api.com/v6/latest/TWD";

  var WEATHER_REFRESH = 15 * MIN;
  var FX_REFRESH = 60 * MIN;

  /* ---------- Small helpers ---------- */

  function bi(en, zh) {
    return '<span lang="en">' + en + '</span><span lang="zh-Hant">' + zh + "</span>";
  }

  function $(sel, root) { return (root || document).querySelector(sel); }

  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }

  /* fetch() with a timeout, because "slow" and "broken" look the
     same to a visitor and both have to end in a visible state. */
  function request(url, timeoutMs) {
    var ctrl = typeof AbortController === "function" ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, timeoutMs || 9000);
    var opts = ctrl ? { signal: ctrl.signal, cache: "no-store" } : { cache: "no-store" };

    return fetch(url, opts)
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(
        function (data) { clearTimeout(timer); return data; },
        function (err) { clearTimeout(timer); throw err; }
      );
  }

  /* Time of day in Taipei, however the visitor's own clock is set. */
  function taipeiClock(d) {
    try {
      return new Intl.DateTimeFormat("en-GB", {
        hour: "2-digit", minute: "2-digit", timeZone: "Asia/Taipei"
      }).format(d);
    } catch (e) {
      return d.toISOString().slice(11, 16);
    }
  }

  function minutesAgo(then) {
    return Math.max(0, Math.round((Date.now() - then) / MIN));
  }

  /* The freshness line every widget carries: when the provider made
     the data, when we last got it, and how often we ask again. */
  function freshness(state) {
    var parts = [];
    if (state.sourceLabel) {
      parts.push(bi("Source " + esc(state.sourceLabel), "資料時間 " + esc(state.sourceLabel)));
    }
    var ago = minutesAgo(state.fetchedAt);
    parts.push(ago < 1
      ? bi("fetched just now", "剛剛取得")
      : bi("fetched " + ago + " min ago", ago + " 分鐘前取得"));
    parts.push(bi("refreshes every " + Math.round(state.refreshMs / MIN) + " min",
                  "每 " + Math.round(state.refreshMs / MIN) + " 分鐘更新"));

    var stale = Date.now() - state.fetchedAt > state.refreshMs * 2;
    return '<p class="live-meta' + (stale ? " is-stale" : "") + '">' +
      (stale ? '<span class="live-dot"></span>' : "") +
      parts.join(' <span class="live-sep">·</span> ') +
      (stale ? " " + bi("— this may be out of date", "— 可能已過時") : "") +
      "</p>";
  }

  function loadingHTML(label) {
    return '<div class="live-state live-loading" role="status">' +
      '<span class="live-spinner" aria-hidden="true"></span>' +
      "<span>" + label + "</span></div>";
  }

  function errorHTML(label) {
    return '<div class="live-state live-error" role="alert">' +
      "<p>" + label + "</p>" +
      '<button type="button" class="btn btn-ghost btn-sm" data-live-retry>' +
      bi("Try again", "重新載入") + "</button></div>";
  }

  /* Wires one widget: first paint, auto refresh, retry, and a
     refresh when the tab comes back to the front. */
  function mount(host, opts) {
    var state = { fetchedAt: 0, sourceLabel: "", refreshMs: opts.refreshMs, data: null };
    var timer = null;

    function paintLoading() { host.innerHTML = loadingHTML(opts.loadingLabel); }

    function paintError() {
      host.innerHTML = errorHTML(opts.errorLabel);
      var btn = $("[data-live-retry]", host);
      if (btn) btn.addEventListener("click", load);
    }

    function load() {
      if (!state.data) paintLoading();
      return request(opts.url, opts.timeoutMs)
        .then(function (data) {
          state.data = data;
          state.fetchedAt = Date.now();
          state.sourceLabel = opts.sourceLabel(data) || "";
          host.innerHTML = opts.render(data, state);
          if (opts.afterRender) opts.afterRender(host, data, state);
        })
        .catch(function (err) {
          /* A stale card beats an empty one: only wipe the screen
             if there was never anything on it. */
          if (window.console) console.warn("[live] " + opts.name + ":", err.message || err);
          if (!state.data) paintError();
        });
    }

    function schedule() {
      clearInterval(timer);
      timer = setInterval(load, opts.refreshMs);
    }

    load();
    schedule();

    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - state.fetchedAt > opts.refreshMs) load();
    });

    return { reload: load, state: state };
  }

  /* =========================================================
     1. Campus weather — Open-Meteo
     ========================================================= */

  /* WMO weather codes, grouped the way a person would describe them. */
  var WMO = [
    { max: 0,  en: "Clear",             zh: "晴朗",     icon: "sun" },
    { max: 2,  en: "Partly cloudy",     zh: "多雲時晴", icon: "cloud-sun" },
    { max: 3,  en: "Overcast",          zh: "陰天",     icon: "cloud" },
    { max: 48, en: "Fog",               zh: "有霧",     icon: "cloud" },
    { max: 57, en: "Drizzle",           zh: "毛毛雨",   icon: "rain" },
    { max: 67, en: "Rain",              zh: "下雨",     icon: "rain" },
    { max: 77, en: "Snow",              zh: "下雪",     icon: "snow" },
    { max: 82, en: "Rain showers",      zh: "陣雨",     icon: "rain" },
    { max: 86, en: "Snow showers",      zh: "陣雪",     icon: "snow" },
    { max: 99, en: "Thunderstorm",      zh: "雷雨",     icon: "storm" }
  ];

  function describeCode(code) {
    for (var i = 0; i < WMO.length; i++) if (code <= WMO[i].max) return WMO[i];
    return WMO[WMO.length - 1];
  }

  var SKY = {
    "sun":       '<circle cx="12" cy="12" r="4.4"/><path d="M12 2.6v2.2M12 19.2v2.2M2.6 12h2.2M19.2 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6"/>',
    "cloud-sun": '<path d="M8 6.2V4.4M4.3 8H2.5M5.6 5.6 4.3 4.3M11.7 5.6 13 4.3"/><circle cx="8" cy="9.4" r="2.6"/><path d="M8.6 19.4h8.8a3.3 3.3 0 0 0 .3-6.6 4.6 4.6 0 0 0-8.8-1 3.8 3.8 0 0 0-.3 7.6Z"/>',
    "cloud":     '<path d="M7.6 19.4h9.8a3.5 3.5 0 0 0 .3-7 4.9 4.9 0 0 0-9.4-1.1 3.9 3.9 0 0 0-.7 8.1Z"/>',
    "rain":      '<path d="M7.6 15.4h9.8a3.5 3.5 0 0 0 .3-7 4.9 4.9 0 0 0-9.4-1.1 3.9 3.9 0 0 0-.7 8.1Z"/><path d="M9 18.4 8.2 21M13 18.4 12.2 21M17 18.4 16.2 21"/>',
    "snow":      '<path d="M7.6 15.4h9.8a3.5 3.5 0 0 0 .3-7 4.9 4.9 0 0 0-9.4-1.1 3.9 3.9 0 0 0-.7 8.1Z"/><path d="M9 19.2h.01M13 20.4h.01M17 19.2h.01"/>',
    "storm":     '<path d="M7.6 14.6h9.8a3.5 3.5 0 0 0 .3-7 4.9 4.9 0 0 0-9.4-1.1 3.9 3.9 0 0 0-.7 8.1Z"/><path d="m13 16-3 4h3.4l-1 3"/>'
  };

  function skyIcon(name) {
    return '<svg class="live-sky" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
      'stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      SKY[name] + "</svg>";
  }

  function renderWeather(data, state) {
    var c = data && data.current;
    if (!c || typeof c.temperature_2m !== "number") throw new Error("unexpected payload");

    var sky = describeCode(c.weather_code);
    var u = data.current_units || {};

    function cell(en, zh, value, unit) {
      return '<div class="live-cell"><dt>' + bi(en, zh) + "</dt>" +
        "<dd>" + esc(value) + '<span class="live-unit">' + esc(unit || "") + "</span></dd></div>";
    }

    return '' +
      '<div class="live-now">' +
        '<div class="live-now-main">' +
          skyIcon(sky.icon) +
          '<p class="live-temp">' + esc(c.temperature_2m) + '<span class="live-unit">' +
            esc(u.temperature_2m || "°C") + "</span></p>" +
          '<p class="live-sky-label">' + bi(sky.en, sky.zh) + "</p>" +
        "</div>" +
        '<dl class="live-grid">' +
          cell("Feels like", "體感溫度", c.apparent_temperature, u.apparent_temperature || "°C") +
          cell("Humidity", "相對濕度", c.relative_humidity_2m, u.relative_humidity_2m || "%") +
          cell("Wind", "風速", c.wind_speed_10m, " " + (u.wind_speed_10m || "km/h")) +
          cell("Rain", "降雨量", c.precipitation, " " + (u.precipitation || "mm")) +
        "</dl>" +
      "</div>" +
      freshness(state);
  }

  function weatherSourceLabel(data) {
    var t = data && data.current && data.current.time;
    if (!t) return "";
    /* Open-Meteo already returns campus local time when a timezone
       is requested, so the clock on the card is the clock on campus. */
    return String(t).slice(11, 16);
  }

  /* =========================================================
     2. Fees in your own currency — exchange rates
     ========================================================= */

  /* The currencies our applicants actually come from, plus the ones
     a scholarship is quoted in. Kept short on purpose: a list of 160
     is not a choice, it is a search problem. */
  var CURRENCIES = [
    { code: "USD", en: "US dollar",        zh: "美元",       symbol: "US$" },
    { code: "EUR", en: "Euro",             zh: "歐元",       symbol: "€" },
    { code: "JPY", en: "Japanese yen",     zh: "日圓",       symbol: "¥" },
    { code: "KRW", en: "Korean won",       zh: "韓圓",       symbol: "₩" },
    { code: "CNY", en: "Chinese yuan",     zh: "人民幣",     symbol: "CN¥" },
    { code: "HKD", en: "Hong Kong dollar", zh: "港幣",       symbol: "HK$" },
    { code: "VND", en: "Vietnamese dong",  zh: "越南盾",     symbol: "₫" },
    { code: "IDR", en: "Indonesian rupiah", zh: "印尼盾",    symbol: "Rp" },
    { code: "PHP", en: "Philippine peso",  zh: "菲律賓披索", symbol: "₱" },
    { code: "THB", en: "Thai baht",        zh: "泰銖",       symbol: "฿" },
    { code: "MYR", en: "Malaysian ringgit", zh: "馬來西亞令吉", symbol: "RM" },
    { code: "INR", en: "Indian rupee",     zh: "印度盧比",   symbol: "₹" },
    { code: "MNT", en: "Mongolian tugrik", zh: "蒙古圖格里克", symbol: "₮" },
    { code: "GBP", en: "Pound sterling",   zh: "英鎊",       symbol: "£" },
    { code: "AUD", en: "Australian dollar", zh: "澳幣",      symbol: "A$" },
    { code: "SGD", en: "Singapore dollar", zh: "新加坡幣",   symbol: "S$" },
    { code: "MXN", en: "Mexican peso",     zh: "墨西哥披索", symbol: "MX$" },
    { code: "BRL", en: "Brazilian real",   zh: "巴西雷亞爾", symbol: "R$" }
  ];

  var STORE_KEY = "immba-fx-currency";

  function savedCurrency() {
    try { return localStorage.getItem(STORE_KEY) || "USD"; } catch (e) { return "USD"; }
  }
  function saveCurrency(code) {
    try { localStorage.setItem(STORE_KEY, code); } catch (e) { /* private window */ }
  }

  function money(amount, code) {
    try {
      /* Fixed locale on purpose: the fee cards above are written
         "NT$123,000", and the converted column has to line up with
         them however the visitor's own device is configured. */
      return new Intl.NumberFormat("en-US", {
        style: "currency", currency: code, maximumFractionDigits: amount >= 1000 ? 0 : 2
      }).format(amount);
    } catch (e) {
      return Math.round(amount).toLocaleString() + " " + code;
    }
  }

  /* The fee amounts are not written here: they are read from the fee
     cards on the page, so the figures have one home and the converter
     can never drift away from them. */
  function readPlans() {
    return Array.prototype.map.call(
      document.querySelectorAll("[data-twd]"),
      function (el) {
        return {
          twd: Number(el.getAttribute("data-twd")),
          en: el.getAttribute("data-plan-en") || "",
          zh: el.getAttribute("data-plan-zh") || ""
        };
      }
    ).filter(function (p) { return p.twd > 0; });
  }

  function renderFx(data, state) {
    if (!data || data.result !== "success" || !data.rates) throw new Error("unexpected payload");

    var plans = readPlans();
    var code = savedCurrency();
    if (!data.rates[code]) code = "USD";

    var options = CURRENCIES.filter(function (c) { return data.rates[c.code]; })
      .map(function (c) {
        return '<option value="' + c.code + '"' + (c.code === code ? " selected" : "") + ">" +
          c.code + " · " + esc(c.en) + "</option>";
      }).join("");

    var rows = plans.map(function (p) {
      return '<tr><th scope="row">' + bi(esc(p.en), esc(p.zh)) + "</th>" +
        '<td class="live-twd">NT$' + p.twd.toLocaleString("en-US") + "</td>" +
        '<td class="live-converted" data-twd-amount="' + p.twd + '"></td></tr>';
    }).join("");

    return '' +
      '<div class="live-fx-head">' +
        '<label for="fx-currency">' +
          bi("Show these fees in", "以下列幣別顯示學雜費") +
        "</label>" +
        '<select id="fx-currency" class="live-select">' + options + "</select>" +
      "</div>" +
      '<div class="table-wrap"><table class="live-fx-table"><thead><tr>' +
        "<th>" + bi("Plan", "方案") + "</th>" +
        "<th>" + bi("Per semester", "每學期") + "</th>" +
        '<th class="live-converted-head"></th>' +
      "</tr></thead><tbody>" + rows + "</tbody></table></div>" +
      '<p class="live-note">' +
        bi("Reference rates, for planning only — not a quote. The university bills in New Taiwan dollars, and your bank will apply its own rate and fees.",
           "此為參考匯率，僅供規劃試算，非正式報價。學校以新臺幣收費，實際金額依銀行匯率與手續費為準。") +
      "</p>" +
      freshness(state);
  }

  function fxSourceLabel(data) {
    var t = data && data.time_last_update_utc;
    if (!t) return "";
    var d = new Date(t);
    if (isNaN(d)) return "";
    try {
      return new Intl.DateTimeFormat("en-GB", {
        day: "numeric", month: "short", timeZone: "Asia/Taipei"
      }).format(d);
    } catch (e) { return t.slice(5, 16); }
  }

  /* Paints the converted column and keeps it in step with the select. */
  function wireFx(host, data) {
    var select = $("#fx-currency", host);
    if (!select) return;

    function paint() {
      var code = select.value;
      var rate = data.rates[code];
      if (!rate) return;
      saveCurrency(code);

      var head = $(".live-converted-head", host);
      if (head) head.textContent = code;

      Array.prototype.forEach.call(host.querySelectorAll("[data-twd-amount]"), function (cell) {
        var twd = Number(cell.getAttribute("data-twd-amount"));
        cell.textContent = money(twd * rate, code);
      });
    }

    select.addEventListener("change", paint);
    paint();
  }

  /* =========================================================
     Start
     ========================================================= */

  function start() {
    var weatherHost = $("[data-live='weather']");
    if (weatherHost) {
      mount(weatherHost, {
        name: "weather",
        url: WEATHER_URL,
        refreshMs: WEATHER_REFRESH,
        loadingLabel: bi("Reading the campus weather…", "正在讀取校園天氣…"),
        errorLabel: bi("The weather service did not answer. Everything else on this page still works.",
                       "天氣服務目前沒有回應，本頁其他內容不受影響。"),
        sourceLabel: weatherSourceLabel,
        render: renderWeather
      });
    }

    var fxHost = $("[data-live='fx']");
    if (fxHost) {
      mount(fxHost, {
        name: "fx",
        url: FX_URL,
        refreshMs: FX_REFRESH,
        loadingLabel: bi("Fetching today's exchange rates…", "正在取得今日匯率…"),
        errorLabel: bi("Exchange rates are unavailable right now. The fees in New Taiwan dollars above are the official ones.",
                       "目前無法取得匯率，上方新臺幣金額為正式收費標準。"),
        sourceLabel: fxSourceLabel,
        render: renderFx,
        afterRender: function (host, data) { wireFx(host, data); }
      });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
})();
