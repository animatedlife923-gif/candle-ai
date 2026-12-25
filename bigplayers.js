(() => {
  "use strict";

  const state = {
    data: null,
    loading: false,
    aiLoading: false
  };

  function node(tag, className, text) {
    const item = document.createElement(tag);

    if (className) item.className = className;
    if (text !== undefined) item.textContent = text;

    return item;
  }

  function number(value) {
    if (value === null || value === undefined) {
      return "Unavailable";
    }

    const parsed = Number(value);

    return Number.isFinite(parsed)
      ? new Intl.NumberFormat("en-US", {
          maximumFractionDigits: 6
        }).format(parsed)
      : "Unavailable";
  }

  function time(value) {
    const date = new Date(value);

    return value && !Number.isNaN(date.getTime())
      ? date.toLocaleString("hi-IN", {
          day: "2-digit",
          month: "short",
          year: "numeric",
          hour: "numeric",
          minute: "2-digit"
        })
      : "Unavailable";
  }

  function link(url, label) {
    const item = node("a", "bp-link", label);

    if (/^https?:\/\//i.test(url || "")) {
      item.href = url;
      item.target = "_blank";
      item.rel = "noopener noreferrer";
    }

    return item;
  }

  function metric(label, value) {
    const row = node("div", "bp-metric");

    row.append(
      node("span", "", label),
      node("b", "", value)
    );

    return row;
  }

  function render() {
    const root = document.getElementById("bigPlayerData");

    if (!root) return;

    root.textContent = "";

    const data = state.data;

    if (!data) {
      root.append(
        node(
          "div",
          "bp-muted",
          "Big-player data abhi uplabdh nahi hai."
        )
      );

      return;
    }

    if (data.bitcoin) {
      const btc = data.bitcoin;
      const card = node("div", "bp-card");

      card.append(
        node(
          "b",
          "",
          "₿ Bitcoin Futures • " +
            (btc.instrument || "Public Exchange")
        ),

        // OKX last price deta hai; isliye generic "Price" label sahi hai.
        metric(
          "Price",
          number(btc.price) + " USD"
        ),

        metric(
          "Funding rate",
          number(btc.fundingRatePercent) + "%"
        ),

        metric(
          "Open interest",
          number(btc.openInterestBTC) + " BTC"
        ),

        metric(
          "OI change • 5 min",
          btc.openInterestChange5mPercent === null ||
            btc.openInterestChange5mPercent === undefined
            ? "Unavailable"
            : number(
                btc.openInterestChange5mPercent
              ) + "%"
        ),

        metric(
          "24h volume",
          number(btc.quoteVolume24hUSD) +
            " USD" +
            (/OKX/i.test(btc.source || "")
              ? " (approx.)"
              : "")
        ),

        node(
          "small",
          "bp-muted",
          "Observed: " + time(btc.observedAt)
        ),

        link(
          btc.sourceUrl,
          (btc.source || "Public exchange source") +
            " ↗"
        ),

        node(
          "small",
          "bp-muted",
          btc.limitations
        )
      );

      root.append(card);
    } else {
      const card = node("div", "bp-card");

      card.append(
        node("b", "", "₿ Bitcoin Futures"),

        node(
          "div",
          "bp-warning",
          "Bitcoin futures data abhi available nahi hai. Baaki indicators kaam kar sakte hain."
        )
      );

      root.append(card);
    }

    if (data.goldCOT) {
      const gold = data.goldCOT;
      const card = node("div", "bp-card");

      card.append(
        node(
          "b",
          "",
          "🥇 Gold • Official CFTC COT"
        ),

        metric(
          "Report date",
          gold.reportDate || "Unavailable"
        ),

        metric(
          "Open interest",
          number(gold.openInterestContracts) +
            " contracts"
        ),

        metric(
          "Non-commercial long",
          number(gold.nonCommercialLong)
        ),

        metric(
          "Non-commercial short",
          number(gold.nonCommercialShort)
        ),

        metric(
          "Non-commercial NET",
          number(gold.nonCommercialNet)
        ),

        node(
          "small",
          "bp-muted",
          "NET = Long − Short. Positive net matlab is report mein long positions zyada hain; future rise ki guarantee nahi."
        ),

        link(
          gold.sourceUrl,
          "Official CFTC source ↗"
        ),

        node(
          "small",
          "bp-muted",
          gold.limitations
        )
      );

      root.append(card);
    }
  }

  async function loadData() {
    if (state.loading) return;

    state.loading = true;

    const status =
      document.getElementById("bigPlayerStatus");

    const button =
      document.getElementById("bigPlayerRefresh");

    button.disabled = true;
    button.textContent = "Loading…";

    status.textContent =
      "Public positioning data aa raha hai…";

    try {
      const response = await fetch(
        "/api/bigplayers",
        {
          cache: "no-store"
        }
      );

      const data = await response
        .json()
        .catch(() => ({}));

      if (!response.ok || data.ok === false) {
        throw new Error(
          data.error || "Data unavailable"
        );
      }

      state.data = data;
      render();

      status.textContent =
        "Checked: " +
        time(data.checkedAt) +
        (data.errors?.length
          ? " • Kuch sources unavailable"
          : " • Sources connected");

      document.getElementById(
        "bigPlayerAnalysis"
      ).textContent =
        "Explain dabakar data ka simple meaning aur limitations samjhein.";
    } catch (error) {
      status.textContent = error.message;
    } finally {
      state.loading = false;
      button.disabled = false;
      button.textContent = "↻ Refresh";
    }
  }

  async function explainData() {
    if (state.aiLoading || !state.data) return;

    state.aiLoading = true;

    const button =
      document.getElementById("bigPlayerExplain");

    const output =
      document.getElementById("bigPlayerAnalysis");

    button.disabled = true;
    button.textContent = "Soch rahi hoon…";

    output.textContent =
      "CANDLE positioning samajh rahi hai…";

    const instruction = [
      "Boss ko simple Hindi/Hinglish mein maximum 200 words mein samjhao.",
      "Sirf diye gaye DATA ka use karo.",
      "Non-commercial NET ka simple matlab batao.",
      "Gold COT weekly delayed report hai.",
      "Bitcoin ka provider sirf DATA ke source field se pehchano; khud se Binance, Bybit ya OKX assume mat karo.",
      "Agar bitcoin null hai to funding/OI unavailable kaho, estimate mat banao.",
      "Agar openInterestChange5mPercent null hai to use unavailable kaho.",
      "OKX ka 24h USD volume approximate hai.",
      "Possible bullish/bearish/risk scenarios de sakte ho, lekin prediction guarantee nahi.",
      "Institution ya whale ki intention ka claim mat karo.",
      "Format: Facts, Possible meaning, Risk.",
      "",
      "DATA:",
      JSON.stringify(state.data)
    ].join("\n");

    try {
      const response = await fetch("/api/chat", {
        method: "POST",

        headers: {
          "Content-Type": "application/json"
        },

        body: JSON.stringify({
          message: instruction,
          history: []
        })
      });

      const data = await response
        .json()
        .catch(() => ({}));

      if (!response.ok || !data.reply) {
        throw new Error(
          data.error ||
            "AI explanation unavailable"
        );
      }

      output.textContent = data.reply
        .replace(/\*\*/g, "")
        .replace(/^#{1,6}\s*/gm, "")
        .trim();
    } catch (error) {
      output.textContent =
        "Boss, explanation nahi mil saka: " +
        error.message;
    } finally {
      state.aiLoading = false;
      button.disabled = false;
      button.textContent = "✦ Explain";
    }
  }

  function speak() {
    if (!("speechSynthesis" in window)) {
      return;
    }

    const analysis = document
      .getElementById("bigPlayerAnalysis")
      .textContent.trim();

    let text = analysis;

    if (
      !state.data?.goldCOT &&
      !state.data?.bitcoin
    ) {
      text =
        "Boss, pehle big player data refresh kijiye.";
    } else if (
      !analysis ||
      analysis.startsWith("Explain dabakar")
    ) {
      const gold = state.data.goldCOT;

      text = gold
        ? "Boss, CFTC Gold report mein non commercial net positioning " +
          number(gold.nonCommercialNet) +
          " contracts hai. Yeh weekly delayed positioning report hai, future price guarantee nahi."
        : "Boss, Bitcoin futures snapshot available hai. Detail ke liye Explain dabaiye.";
    }

    window.speechSynthesis.cancel();

    const utterance =
      new SpeechSynthesisUtterance(
        text
          .replace(/[*_#`>~]/g, "")
          .slice(0, 1800)
      );

    const voices =
      window.speechSynthesis.getVoices();

    const saved =
      localStorage.getItem("candle.voice");

    const selected =
      voices.find(
        (voice) => voice.voiceURI === saved
      ) ||
      voices.find(
        (voice) => /^hi[-_]/i.test(voice.lang)
      );

    if (selected) {
      utterance.voice = selected;
    }

    utterance.lang = selected
      ? selected.lang
      : "hi-IN";

    utterance.rate = 0.95;

    window.speechSynthesis.speak(utterance);
  }

  function init() {
    if (document.getElementById("bigPlayers")) {
      return;
    }

    const style = node("style");

    style.textContent = `
      #bigPlayers{background:#11161b;border:1px solid #66552d;
        border-radius:20px;padding:16px;margin:0 0 16px}
      #bigPlayers .bp-head{display:flex;justify-content:space-between;
        align-items:center;gap:8px;color:#ffd572}
      #bigPlayers button{padding:10px 12px;font-size:14px}
      #bigPlayers .bp-card{background:#191f26;border-radius:12px;
        padding:12px;margin:12px 0;display:grid;gap:9px}
      #bigPlayers .bp-metric{display:flex;justify-content:space-between;
        gap:12px;font-size:13px;line-height:1.5}
      #bigPlayers .bp-metric b{text-align:right;color:#ffe09a}
      #bigPlayers .bp-muted{display:block;color:#aab2bd;
        font-size:12px;line-height:1.5}
      #bigPlayers .bp-warning{color:#ffbf91;line-height:1.5}
      #bigPlayers .bp-link{color:#ffe09a;font-size:13px;
        text-decoration:none;overflow-wrap:anywhere}
      #bigPlayers .bp-actions{display:flex;gap:8px;margin:12px 0}
      #bigPlayers .bp-actions button{flex:1}
      #bigPlayers .bp-secondary{background:#272c34;color:#fff}
      #bigPlayerAnalysis{white-space:pre-wrap;line-height:1.6;
        color:#e8ecf2;font-size:14px}
      #bigPlayerStatus{color:#8fc8ae;font-size:12px;
        line-height:1.5;margin-top:8px}
    `;

    document.head.appendChild(style);

    const panel = node("section");
    panel.id = "bigPlayers";

    panel.innerHTML = `
      <div class="bp-head">
        <b>🏦 BIG-PLAYER INDICATORS</b>
        <button id="bigPlayerRefresh" type="button">
          ↻ Refresh
        </button>
      </div>

      <div id="bigPlayerStatus">
        Data load hoga…
      </div>

      <div id="bigPlayerData"></div>

      <div class="bp-actions">
        <button id="bigPlayerExplain" type="button">
          ✦ Explain
        </button>

        <button
          id="bigPlayerSpeak"
          class="bp-secondary"
          type="button"
        >
          🔊 Speak
        </button>
      </div>

      <div id="bigPlayerAnalysis">
        Explain dabakar simple meaning samjhein.
      </div>

      <small class="bp-muted">
        Positioning intention ya buy/sell signal ka proof nahi hai.
        COT weekly delayed hai. Liquidations/ETF flows abhi connected nahi hain.
      </small>
    `;

    const calendar =
      document.getElementById("candleCalendar");

    if (calendar) {
      calendar.insertAdjacentElement(
        "afterend",
        panel
      );
    } else {
      document.body.prepend(panel);
    }

    document
      .getElementById("bigPlayerRefresh")
      .addEventListener("click", loadData);

    document
      .getElementById("bigPlayerExplain")
      .addEventListener("click", explainData);

    document
      .getElementById("bigPlayerSpeak")
      .addEventListener("click", speak);

    loadData();
  }

  if (document.readyState === "loading") {
    document.addEventListener(
      "DOMContentLoaded",
      init
    );
  } else {
    init();
  }
})();
