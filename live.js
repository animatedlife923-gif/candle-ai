(() => {
  "use strict";

  const state = {
    markets: [],
    news: [],
    brief: "",
    loading: false,
    aiLoading: false
  };

  const supported = new Set([
    "XAUUSD", "SILVER", "XAGUSD", "BTCUSD", "ETHUSD"
  ]);

  function el(tag, className, text) {
    const item = document.createElement(tag);
    if (className) item.className = className;
    if (text !== undefined) item.textContent = text;
    return item;
  }

  function formatTime(value) {
    const date = new Date(value);
    if (!value || Number.isNaN(date.getTime())) return "Time unavailable";
    return date.toLocaleString("hi-IN", {
      day: "2-digit",
      month: "short",
      hour: "numeric",
      minute: "2-digit"
    });
  }

  function formatPrice(value) {
    const price = Number(value);
    if (!Number.isFinite(price)) return "—";
    return new Intl.NumberFormat("en-US", {
      maximumFractionDigits: Math.abs(price) < 10 ? 4 : 2
    }).format(price);
  }

  function cleanBriefText(value) {
    return String(value || "")
      .replace(/\r\n?/g, "\n")
      .replace(/^\s{0,3}#{1,6}\s+/gm, "")
      .replace(/^\s*[-*+]\s+/gm, "• ")
      .replace(/\*\*/g, "")
      .replace(/\*/g, "")
      .replace(/__/g, "")
      .replace(/`/g, "")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function watchlist() {
    try {
      const saved = JSON.parse(
        localStorage.getItem("candle.localMemory.v1") || "{}"
      );
      const list = Array.isArray(saved.watchlist)
        ? saved.watchlist
        : [];
      const valid = list
        .map(item => String(item).toUpperCase().trim())
        .filter(item => supported.has(item))
        .slice(0, 6);

      return valid.length
        ? [...new Set(valid)]
        : ["XAUUSD", "SILVER", "BTCUSD"];
    } catch {
      return ["XAUUSD", "SILVER", "BTCUSD"];
    }
  }

  function filterNews(items) {
    const relevant =
      /gold|bullion|silver price|silver futures|bitcoin|crypto|federal reserve|fomc|interest rate|inflation|\bcpi\b|payrolls|\bgdp\b|crude|oil price|forex|dollar|treasury|yield|central bank|nasdaq|market/i;

    return items
      .filter(item =>
        item &&
        item.title &&
        !/\b(nifty|sensex|nse|bse)\b/i.test(item.title) &&
        (item.type === "official" || relevant.test(item.title))
      )
      .slice(0, 8);
  }

  async function getJSON(url) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 22000);

    try {
      const response = await fetch(url, {
        cache: "no-store",
        signal: controller.signal
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok || data.ok === false) {
        throw new Error(data.error || "Data unavailable");
      }
      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  function sourceLink(url, text) {
    const link = el("a", "cl-link", text);
    if (/^https?:\/\//i.test(url || "")) {
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    }
    return link;
  }

  function render() {
    const marketRoot = document.getElementById("liveMarkets");
    const newsRoot = document.getElementById("liveNews");
    marketRoot.textContent = "";
    newsRoot.textContent = "";

    if (!state.markets.length) {
      marketRoot.append(
        el("div", "cl-muted", "Prices abhi uplabdh nahi hain.")
      );
    }

    state.markets.forEach(market => {
      const card = el("div", "cl-card");
      card.append(
        el("b", "", market.symbol + " • " + market.label),
        el(
          "div",
          "cl-price",
          formatPrice(market.price) + " " + (market.currency || "")
        )
      );

      if (market.changePercent !== null) {
        const change = Number(market.changePercent);
        if (Number.isFinite(change)) {
          card.append(el(
            "div",
            change >= 0 ? "cl-up" : "cl-down",
            (change >= 0 ? "▲ +" : "▼ ") + change.toFixed(2) + "%"
          ));
        }
      }

      card.append(
        el(
          "small",
          "cl-muted",
          "Source time: " + formatTime(market.marketTime)
        ),
        sourceLink(market.sourceUrl, "Yahoo Finance source ↗")
      );

      if (market.note) {
        card.append(el("small", "cl-muted", market.note));
      }
      marketRoot.append(card);
    });

    if (!state.news.length) {
      newsRoot.append(
        el(
          "div",
          "cl-muted",
          "Relevant headlines abhi uplabdh nahi hain."
        )
      );
    }

    state.news.forEach(news => {
      const card = el("div", "cl-news");
      card.append(sourceLink(news.url, news.title));
      card.append(el(
        "small",
        "cl-muted",
        (news.source || "Source") + " • " +
        (news.type === "official" ? "Official" : "Aggregated • verify") +
        " • " + formatTime(news.publishedAt)
      ));
      newsRoot.append(card);
    });
  }

  async function loadLive() {
    if (state.loading) return;
    state.loading = true;

    const refresh = document.getElementById("liveRefresh");
    const status = document.getElementById("liveStatus");
    refresh.disabled = true;
    refresh.textContent = "Loading…";
    status.textContent = "Latest reference data aa raha hai…";

    const query = encodeURIComponent(watchlist().join(","));
    const results = await Promise.allSettled([
      getJSON("/api/market?symbols=" + query),
      getJSON("/api/news")
    ]);

    let errors = 0;

    if (results[0].status === "fulfilled") {
      state.markets = results[0].value.markets || [];
    } else {
      state.markets = [];
      errors++;
    }

    if (results[1].status === "fulfilled") {
      state.news = filterNews(results[1].value.news || []);
    } else {
      state.news = [];
      errors++;
    }

    render();
    state.brief = "";
    document.getElementById("liveBriefText").textContent =
      "AI Brief dabakar is data ka simple analysis lein.";

    status.textContent = errors === 2
      ? "Data nahi mil saka. Dobara Refresh karein."
      : "Updated: " + formatTime(new Date()) +
        (errors ? " • Ek service unavailable" : "");

    state.loading = false;
    refresh.disabled = false;
    refresh.textContent = "↻ Refresh";
  }

  async function makeBrief() {
    if (state.aiLoading || state.loading) return;

    const output = document.getElementById("liveBriefText");
    const button = document.getElementById("liveBrief");

    if (!state.markets.length && !state.news.length) {
      output.textContent = "Boss, pehle Refresh karke data laaiye.";
      return;
    }

    state.aiLoading = true;
    button.disabled = true;
    button.textContent = "Soch rahi hoon…";
    output.textContent = "CANDLE prices aur headlines dekh rahi hai…";

    const payload = {
      checkedAt: new Date().toISOString(),
      markets: state.markets.map(item => ({
        symbol: item.symbol,
        label: item.label,
        price: item.price,
        currency: item.currency,
        changePercent: item.changePercent,
        marketTime: item.marketTime,
        note: item.note,
        source: item.source
      })),
      headlines: state.news.slice(0, 6).map(item => ({
        title: item.title,
        source: item.source,
        publishedAt: item.publishedAt,
        type: item.type
      }))
    };

    const instruction = [
      "Boss ke liye simple Hindi/Hinglish mein maximum 180 words ki briefing do.",
      "Sirf neeche diya DATA use karo; price, news ya event invent mat karo.",
      "Prices delayed/reference/proxy ho sakte hain.",
      "Agar marketTime purana hai to use latest live price guarantee mat karo.",
      "Official releases aur aggregated headlines ko alag treat karo.",
      "Aggregated headline ko poori verified news mat kaho.",
      "Format: Prices, Important headlines, Possible impact scenarios, Risk.",
      "Buy/sell guarantee ya big players ki intent ka claim mat karo.",
      "",
      "DATA:",
      JSON.stringify(payload)
    ].join("\n");

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: instruction, history: [] })
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok || !data.reply) {
        throw new Error(data.error || "AI brief unavailable");
      }

      state.brief = cleanBriefText(data.reply);
      output.textContent = state.brief;
    } catch (error) {
      output.textContent =
        "Boss, AI Brief nahi ban saka: " + error.message;
    } finally {
      state.aiLoading = false;
      button.disabled = false;
      button.textContent = "✦ AI Brief";
    }
  }

  function speakBrief() {
    if (!("speechSynthesis" in window)) return;

    let text = state.brief;

    if (!text && state.markets.length) {
      text = "Boss, latest reference update. " +
        state.markets.map(item =>
          item.label + ", " + formatPrice(item.price) +
          " " + (item.currency || "")
        ).join(". ") +
        ". Prices delayed ya proxy ho sakti hain.";
    }

    if (!text) {
      text = "Boss, pehle Refresh ya AI Brief dabaiye.";
    }

    text = text
      .replace(/https?:\/\/\S+/g, "")
      .replace(/[*_#`>~]/g, "")
      .slice(0, 1800);

    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    const voices = window.speechSynthesis.getVoices();
    const savedVoice = localStorage.getItem("candle.voice");
    const selected =
      voices.find(voice => voice.voiceURI === savedVoice) ||
      voices.find(voice => /^hi[-_]/i.test(voice.lang));

    if (selected) utterance.voice = selected;
    utterance.lang = selected ? selected.lang : "hi-IN";
    utterance.rate = 0.95;
    window.speechSynthesis.speak(utterance);
  }

  function init() {
    if (document.getElementById("candleLive")) return;

    const style = el("style");
    style.textContent = `
      #candleLive{background:#11161b;border:1px solid #66552d;
        border-radius:20px;padding:16px;margin:0 0 16px}
      #candleLive .cl-head{display:flex;justify-content:space-between;
        align-items:center;gap:8px;color:#ffd572}
      #candleLive button{padding:10px 12px;font-size:14px}
      #candleLive .cl-grid{display:grid;gap:10px;margin:12px 0}
      #candleLive .cl-card,#candleLive .cl-news{background:#191f26;
        border-radius:12px;padding:12px;display:grid;gap:6px}
      #candleLive .cl-price{font-size:25px;font-weight:bold;color:#fff}
      #candleLive .cl-up{color:#72e5b1}
      #candleLive .cl-down{color:#ff9d91}
      #candleLive .cl-muted{display:block;color:#aab2bd;
        font-size:12px;line-height:1.5}
      #candleLive .cl-link{color:#ffe09a;line-height:1.45;
        text-decoration:none;overflow-wrap:anywhere}
      #candleLive .cl-actions{display:flex;gap:8px;margin:12px 0}
      #candleLive .cl-actions button{flex:1}
      #candleLive .cl-secondary{background:#272c34;color:#fff}
      #candleLive .cl-brief{white-space:pre-wrap;line-height:1.6;
        color:#e8ecf2;font-size:14px}
      #candleLive h3{color:#ffd572;margin-bottom:8px}
      #candleLive .cl-news{margin-bottom:8px}
      #liveStatus{color:#8fc8ae;font-size:12px;margin-top:10px}
    `;
    document.head.appendChild(style);

    const panel = el("section");
    panel.id = "candleLive";
    panel.innerHTML = `
      <div class="cl-head">
        <b>📡 LIVE MARKET & NEWS</b>
        <button id="liveRefresh" type="button">↻ Refresh</button>
      </div>
      <div id="liveStatus">Data load hoga…</div>
      <div id="liveMarkets" class="cl-grid"></div>
      <div class="cl-actions">
        <button id="liveBrief" type="button">✦ AI Brief</button>
        <button id="liveSpeak" class="cl-secondary" type="button">
          🔊 Speak
        </button>
      </div>
      <div id="liveBriefText" class="cl-brief">
        AI Brief dabakar simple analysis lein.
      </div>
      <h3>Latest headlines</h3>
      <div id="liveNews"></div>
      <small class="cl-muted">
        Reference/delayed data; broker price alag ho sakta hai.
        Headlines source se verify karein.<br>
        Smart Alerts sirf app khuli aur screen par hone par kaam karte hain;
        app band/background mein alerts ki guarantee nahi.
      </small>
    `;

    const header = document.querySelector("header");
    if (header) header.insertAdjacentElement("afterend", panel);
    else document.body.prepend(panel);

    document.getElementById("liveRefresh")
      .addEventListener("click", loadLive);
    document.getElementById("liveBrief")
      .addEventListener("click", makeBrief);
    document.getElementById("liveSpeak")
      .addEventListener("click", speakBrief);

    loadLive();

    setInterval(() => {
      if (!document.hidden && !state.loading) loadLive();
    }, 300000);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
