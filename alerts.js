(() => {
  "use strict";

  const STORAGE_KEY = "candle.smartAlerts.v1";
  const REFRESH_MS = 300000;

  const defaults = {
    enabled: false,
    btcThreshold: 2,
    goldThreshold: 1,
    fundingThreshold: 0.03,
    seenNews: [],
    sent: {},
    quotes: {},
    newsReady: false
  };

  function loadMemory() {
    try {
      const saved = JSON.parse(
        localStorage.getItem(STORAGE_KEY) || "{}"
      );

      return {
        ...defaults,
        ...saved,
        seenNews: Array.isArray(saved.seenNews)
          ? saved.seenNews
          : [],
        sent: saved.sent || {},
        quotes: saved.quotes || {}
      };
    } catch {
      return {
        ...defaults,
        seenNews: [],
        sent: {},
        quotes: {}
      };
    }
  }

  const memory = loadMemory();

  const state = {
    data: null,
    loading: false,
    briefLoading: false,
    lastPoll: 0
  };

  function saveMemory() {
    try {
      const cutoff = Date.now() - 30 * 86400000;

      for (const [key, value] of Object.entries(memory.sent)) {
        if (Number(value) < cutoff) delete memory.sent[key];
      }

      memory.seenNews = memory.seenNews.slice(-250);

      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify(memory)
      );
    } catch {
      // App storage unavailable ho tab bhi chalti rahegi.
    }
  }

  function stored(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  function byId(id) {
    return document.getElementById(id);
  }

  function cleanText(value) {
    return String(value || "")
      .replace(/\*\*/g, "")
      .replace(/^#{1,6}\s*/gm, "")
      .replace(/[*_#`>~]/g, "")
      .trim();
  }

  async function getJSON(url) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);

    try {
      const response = await fetch(url, {
        cache: "no-store",
        signal: controller.signal
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.error || ("HTTP " + response.status));
      }

      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  function walk(value, visit, depth = 0) {
    if (value === null || value === undefined || depth > 7) return;

    if (Array.isArray(value)) {
      value.slice(0, 100).forEach((item) => {
        walk(item, visit, depth + 1);
      });
      return;
    }

    if (typeof value !== "object") return;

    visit(value);

    Object.values(value).slice(0, 80).forEach((item) => {
      if (item && typeof item === "object") {
        walk(item, visit, depth + 1);
      }
    });
  }

  function normalizeSymbol(value) {
    const symbol = String(value || "").toUpperCase();

    if (
      ["XAUUSD", "XAU/USD", "GC=F", "GOLD"].includes(symbol)
    ) {
      return "XAUUSD";
    }

    if (
      ["BTCUSD", "BTC/USD", "BTC-USD", "BTC", "BITCOIN"]
        .includes(symbol)
    ) {
      return "BTCUSD";
    }

    return null;
  }

  function readPrice(item) {
    const value =
      item.price ??
      item.regularMarketPrice ??
      item.lastPrice ??
      item.last ??
      item.close;

    if (value === "" || value === null || value === undefined) {
      return null;
    }

    const price = Number(value);
    return Number.isFinite(price) && price > 0 ? price : null;
  }

  function extractQuotes(payload) {
    const found = {};

    function add(symbolValue, item) {
      const symbol = normalizeSymbol(symbolValue);
      if (!symbol || found[symbol]) return;

      const price = readPrice(item);
      if (price === null) return;

      found[symbol] = {
        price,
        observedAt:
          item.observedAt ||
          item.regularMarketTime ||
          item.timestamp ||
          item.updatedAt ||
          null
      };
    }

    walk(payload, (item) => {
      add(
        item.symbol ||
          item.requestedSymbol ||
          item.querySymbol ||
          item.id,
        item
      );

      for (const [key, value] of Object.entries(item)) {
        if (
          value &&
          typeof value === "object" &&
          !Array.isArray(value)
        ) {
          add(key, value);
        }
      }
    });

    return found;
  }

  function extractNews(payload) {
    const items = [];
    const unique = new Set();

    walk(payload, (item) => {
      const title = String(
        item.title || item.headline || ""
      ).trim();

      if (title.length < 12) return;

      const sourceValue = item.source;
      const source =
        typeof sourceValue === "string"
          ? sourceValue
          : sourceValue?.name ||
            item.publisher ||
            item.feed ||
            "";

      const url = item.url || item.link || item.guid || "";

      const publishedAt =
        item.publishedAt ||
        item.pubDate ||
        item.published ||
        item.date ||
        item.time ||
        null;

      const id = String(
        item.id || url || (publishedAt + "|" + title)
      );

      if (unique.has(id)) return;
      unique.add(id);

      items.push({
        id,
        title,
        url,
        publishedAt,
        source,
        official:
          item.official === true ||
          /official|federal reserve|ecb/i.test(source)
      });
    });

    return items.slice(0, 60);
  }

  function importantHeadline(title) {
    return /fomc|federal reserve|\bfed\b|powell|ecb|rate decision|interest rate|\bcpi\b|inflation|\bpce\b|payroll|\bnfp\b|jobs report|\bgdp\b|central bank|emergency meeting|missile|military attack|ceasefire|war escalation|sanctions|etf approval|etf flow/i.test(
      title
    );
  }

  function eventTimestamp(item) {
    let value =
      item.timestamp ??
      item.datetime ??
      item.dateTime ??
      item.releaseAt ??
      item.start ??
      item.date;

    if (value === null || value === undefined || value === "") {
      return null;
    }

    if (typeof value === "string" && /^\d+$/.test(value)) {
      value = Number(value);
    }

    if (typeof value === "number") {
      if (value < 100000000000) value *= 1000;
      return Number.isFinite(value) ? value : null;
    }

    const parsed = new Date(value).getTime();
    return Number.isFinite(parsed) ? parsed : null;
  }

  function extractEvents(payload) {
    const events = [];
    const unique = new Set();

    walk(payload, (item) => {
      const title = String(
        item.title || item.event || item.name || ""
      ).trim();

      const impact = item.impact ?? item.importance;
      const high =
        /high/i.test(String(impact || "")) ||
        Number(impact) === 3;

      const timestamp = eventTimestamp(item);

      if (!title || !high || timestamp === null) return;

      const id = String(
        item.id ||
          (title + "|" + timestamp + "|" +
            (item.currency || item.country || ""))
      );

      if (unique.has(id)) return;
      unique.add(id);

      events.push({
        ...item,
        id,
        title,
        timestamp
      });
    });

    return events.sort((a, b) => a.timestamp - b.timestamp);
  }

  function speak(text, manual = false) {
    if (!("speechSynthesis" in window)) return;
    if (!manual && !memory.enabled) return;
    if (document.visibilityState !== "visible") return;

    window.speechSynthesis.cancel();

    const utterance = new SpeechSynthesisUtterance(
      cleanText(text).slice(0, 1800)
    );

    const voices = window.speechSynthesis.getVoices();
    const saved = stored("candle.voice");

    const selected =
      voices.find((voice) => voice.voiceURI === saved) ||
      voices.find((voice) => /^hi[-_]/i.test(voice.lang));

    if (selected) utterance.voice = selected;

    utterance.lang = selected ? selected.lang : "hi-IN";
    utterance.rate = 0.95;

    window.speechSynthesis.speak(utterance);
  }

  function oldCalendarReminderOn() {
    const value = stored("candle.remindersOn");
    return ["true", '"true"', "1", "on"].includes(value);
  }

  function processAlerts(bundle, allowAlerts) {
    const now = Date.now();
    const messages = [];

    const active =
      allowAlerts &&
      memory.enabled &&
      document.visibilityState === "visible";

    const market = bundle.market;

    if (market?.ok) {
      const quotes = extractQuotes(market.value);

      for (const [symbol, quote] of Object.entries(quotes)) {
        const previous = memory.quotes[symbol];

        if (active && previous?.price > 0) {
          const change =
            ((quote.price - previous.price) / previous.price) * 100;

          const threshold =
            symbol === "XAUUSD"
              ? Number(memory.goldThreshold)
              : Number(memory.btcThreshold);

          const sentKey = "price:" + symbol;
          const cooledDown =
            now - Number(memory.sent[sentKey] || 0) > 7200000;

          if (
            Number.isFinite(change) &&
            Math.abs(change) >= threshold &&
            cooledDown
          ) {
            const name =
              symbol === "XAUUSD"
                ? "Gold futures proxy"
                : "Bitcoin reference price";

            messages.push(
              "Boss, " +
                name +
                " pichhli check se " +
                Math.abs(change).toFixed(2) +
                " percent " +
                (change >= 0 ? "upar" : "neeche") +
                " hai. Reference price " +
                quote.price +
                " USD hai."
            );

            memory.sent[sentKey] = now;
          }
        }

        memory.quotes[symbol] = {
          price: quote.price,
          observedAt: quote.observedAt,
          checkedAt: now
        };
      }
    }

    const bitcoin = bundle.bigplayers?.ok
      ? bundle.bigplayers.value?.bitcoin
      : null;

    const funding = Number(bitcoin?.fundingRatePercent);

    if (active && Number.isFinite(funding)) {
      const threshold = Number(memory.fundingThreshold);

      const fundingKey =
        "funding:" +
        (bitcoin.nextFundingTime ||
          new Date().toISOString().slice(0, 10));

      if (
        Math.abs(funding) >= threshold &&
        !memory.sent[fundingKey]
      ) {
        messages.push(
          "Boss, OKX Bitcoin funding rate " +
            funding +
            " percent hai. Ye aapke alert level " +
            threshold +
            " percent ko cross kar raha hai. Ye positioning indicator hai, trade signal nahi."
        );

        memory.sent[fundingKey] = now;
      }
    }

    if (bundle.news?.ok) {
      const items = extractNews(bundle.news.value);
      const seen = new Set(memory.seenNews);

      const fresh = items.filter((item) => !seen.has(item.id));

      if (active && memory.newsReady) {
        const important = fresh.find((item) =>
          importantHeadline(item.title)
        );

        if (important) {
          messages.push(
            "Boss, nayi important headline: " +
              important.title.slice(0, 240) +
              ". Full article aur official source se verify kijiye."
          );
        }
      }

      memory.seenNews = [
        ...new Set([
          ...memory.seenNews,
          ...items.map((item) => item.id)
        ])
      ].slice(-250);

      memory.newsReady = true;
    }

    if (
      active &&
      bundle.calendar?.ok &&
      !oldCalendarReminderOn()
    ) {
      const events = extractEvents(bundle.calendar.value);

      for (const event of events) {
        const key = "event:" + event.id;

        if (
          event.timestamp >= now - 120000 &&
          event.timestamp <= now + 1800000 &&
          !memory.sent[key]
        ) {
          messages.push(
            "Boss, high impact event " +
              event.title +
              " agle 30 minute ke andar hai. Time official source se verify kijiye."
          );

          memory.sent[key] = now;
          break;
        }
      }
    }

    saveMemory();

    if (messages.length) {
      byId("caOutput").textContent = messages
        .slice(0, 3)
        .join("\n\n");

      speak(messages.slice(0, 2).join(" "));
    }
  }

  async function poll(allowAlerts = true) {
    if (state.loading) return state.data;

    state.loading = true;
    byId("caStatus").textContent = "Market sources check ho rahe hain…";

    const endpoints = {
      market: "/api/market",
      news: "/api/news",
      calendar: "/api/calendar",
      bigplayers: "/api/bigplayers"
    };

    const entries = await Promise.all(
      Object.entries(endpoints).map(async ([name, url]) => {
        try {
          return [name, { ok: true, value: await getJSON(url) }];
        } catch (error) {
          return [
            name,
            {
              ok: false,
              error:
                error instanceof Error
                  ? error.message
                  : String(error)
            }
          ];
        }
      })
    );

    const bundle = Object.fromEntries(entries);
    state.data = bundle;
    state.lastPoll = Date.now();

    processAlerts(bundle, allowAlerts);

    const connected = entries.filter(([, item]) => item.ok).length;

    byId("caStatus").textContent =
      "Checked " +
      new Date().toLocaleTimeString("hi-IN", {
        hour: "numeric",
        minute: "2-digit"
      }) +
      " • " +
      connected +
      "/4 sources • Alerts " +
      (memory.enabled ? "ON" : "OFF");

    state.loading = false;
    return bundle;
  }

  function sourceValue(bundle, name) {
    return bundle[name]?.ok ? bundle[name].value : null;
  }

  async function dailyBrief() {
    if (state.briefLoading) return;

    state.briefLoading = true;

    const button = byId("caBrief");
    const output = byId("caOutput");

    button.disabled = true;
    button.textContent = "Brief ban raha hai…";
    output.textContent = "CANDLE latest data samajh rahi hai…";

    try {
      const bundle = await poll(false);
      const bigplayers = sourceValue(bundle, "bigplayers");

      const headlines = bundle.news?.ok
        ? extractNews(bundle.news.value).slice(0, 10)
        : [];

      const now = Date.now();

      const events = bundle.calendar?.ok
        ? extractEvents(bundle.calendar.value)
            .filter(
              (event) =>
                event.timestamp >= now - 7200000 &&
                event.timestamp <= now + 7 * 86400000
            )
            .slice(0, 6)
            .map((event) => ({
              ...event,
              timestamp: new Date(event.timestamp).toISOString(),
              deviceLocalTime: new Date(
                event.timestamp
              ).toLocaleString("hi-IN", {
                timeZoneName: "short"
              })
            }))
        : [];

      const unavailable = Object.entries(bundle)
        .filter(([, value]) => !value.ok)
        .map(([name, value]) => ({
          source: name,
          error: value.error
        }));

      const payload = {
        checkedAt: new Date().toISOString(),
        market: sourceValue(bundle, "market"),
        bitcoinFutures: bigplayers?.bitcoin || null,
        goldCOT: bigplayers?.goldCOT || null,
        headlines,
        upcomingHighImpactEvents: events,
        unavailableSources: unavailable
      };

      const instruction = [
        "Tum CANDLE ho. Boss ke liye natural, simple Hindi/Hinglish mein 30–45 second ka spoken daily market brief likho.",
        "Length 90–115 words. Do chhote paragraphs, bullets/markdown/URLs nahi.",
        "Sirf DATA ka use karo. Koi price, news, event, time ya value invent mat karo.",
        "Gold available ho to use Yahoo Gold futures proxy/reference kaho, guaranteed live spot XAUUSD nahi.",
        "Bitcoin futures data ka provider source field se batao. Funding percentage ko as-is use karo.",
        "Sabse relevant ek headline do. Aggregated headline ko verified full article mat kaho.",
        "Agla high-impact event available ho to title aur provided time batao; warna event skip karo.",
        "Unavailable data ko estimate mat karo. Big players ki intention ya profit guarantee mat do.",
        "Ant mein kaho: Ye information hai, buy/sell signal nahi.",
        "",
        "DATA:",
        JSON.stringify(payload)
      ].join("\n");

      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: instruction,
          history: []
        })
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok || !data.reply) {
        throw new Error(data.error || "AI brief unavailable");
      }

      const reply = cleanText(data.reply);
      output.textContent = reply;
      speak(reply, true);
    } catch (error) {
      output.textContent =
        "Boss, Daily Brief nahi ban saka: " + error.message;
    } finally {
      state.briefLoading = false;
      button.disabled = false;
      button.textContent = "✦ Daily Brief";
    }
  }

  function updateToggle() {
    const button = byId("caToggle");
    button.textContent = memory.enabled
      ? "🔔 Alerts ON"
      : "🔕 Alerts OFF";

    button.setAttribute(
      "aria-pressed",
      memory.enabled ? "true" : "false"
    );
  }

  function init() {
    if (byId("candleSmartAlerts")) return;

    const style = document.createElement("style");

    style.textContent = `
      #candleSmartAlerts{background:#11161b;border:1px solid #66552d;
        border-radius:20px;padding:16px;margin:0 0 16px;color:#e8ecf2}
      #candleSmartAlerts .ca-head{display:flex;justify-content:space-between;
        align-items:center;gap:8px;color:#ffd572}
      #candleSmartAlerts button{padding:10px 12px;font-size:14px}
      #candleSmartAlerts .ca-actions{display:flex;gap:8px;margin:12px 0}
      #candleSmartAlerts .ca-actions button{flex:1}
      #candleSmartAlerts .ca-secondary{background:#272c34;color:#fff}
      #candleSmartAlerts .ca-status{color:#8fc8ae;font-size:12px;
        line-height:1.5;margin-top:8px}
      #candleSmartAlerts .ca-output{white-space:pre-wrap;line-height:1.6;
        font-size:14px;margin:12px 0}
      #candleSmartAlerts .ca-muted{display:block;color:#aab2bd;
        font-size:12px;line-height:1.5;margin-top:8px}
      #candleSmartAlerts details{margin:10px 0;color:#d9dee6}
      #candleSmartAlerts label{display:flex;justify-content:space-between;
        align-items:center;gap:12px;margin:10px 0;font-size:13px}
      #candleSmartAlerts input{width:90px;padding:7px;border-radius:8px;
        border:1px solid #59616d;background:#191f26;color:#fff}
      #candleSmartAlerts a{color:#ffe09a;text-decoration:none}
    `;

    document.head.appendChild(style);

    const panel = document.createElement("section");
    panel.id = "candleSmartAlerts";

    panel.innerHTML = `
      <div class="ca-head">
        <b>🔔 CANDLE SMART ALERTS</b>
        <button id="caToggle" type="button">🔕 Alerts OFF</button>
      </div>

      <div id="caStatus" class="ca-status">
        Sources load honge…
      </div>

      <div class="ca-actions">
        <button id="caBrief" type="button">✦ Daily Brief</button>
        <button id="caTest" class="ca-secondary" type="button">
          🔊 Test Voice
        </button>
      </div>

      <details>
        <summary>Alert settings</summary>

        <label>
          BTC move since previous check (%)
          <input id="caBTC" type="number" min="0.1" max="50" step="0.1">
        </label>

        <label>
          Gold move since previous check (%)
          <input id="caGold" type="number" min="0.1" max="50" step="0.1">
        </label>

        <label>
          OKX funding alert (% absolute)
          <input id="caFunding" type="number"
            min="0.001" max="5" step="0.001">
        </label>

        <button id="caSave" class="ca-secondary" type="button">
          Save settings
        </button>
