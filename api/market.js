export const config = { maxDuration: 20 };

const MARKETS = {
  XAUUSD: {
    yahoo: "GC=F",
    label: "Gold Futures (XAUUSD proxy)",
    note: "Gold futures price; broker ka spot XAUUSD alag ho sakta hai."
  },
  SILVER: {
    yahoo: "SI=F",
    label: "Silver Futures",
    note: "Silver futures price; broker ka spot silver alag ho sakta hai."
  },
  XAGUSD: {
    yahoo: "SI=F",
    label: "Silver Futures (XAGUSD proxy)",
    note: "Silver futures price; broker ka spot XAGUSD alag ho sakta hai."
  },
  BTCUSD: {
    yahoo: "BTC-USD",
    label: "Bitcoin / US Dollar",
    note: "Exchange ke hisaab se BTC price thoda alag ho sakta hai."
  },
  ETHUSD: {
    yahoo: "ETH-USD",
    label: "Ethereum / US Dollar",
    note: "Exchange ke hisaab se ETH price thoda alag ho sakta hai."
  }
};

async function getMarket(symbol, definition) {
  let lastError = null;

  for (const host of [
    "query1.finance.yahoo.com",
    "query2.finance.yahoo.com"
  ]) {
    try {
      const endpoint =
        "https://" + host +
        "/v8/finance/chart/" +
        encodeURIComponent(definition.yahoo) +
        "?interval=1m&range=1d";

      const response = await fetch(endpoint, {
        headers: {
          "Accept": "application/json",
          "User-Agent": "Mozilla/5.0 CANDLE-Market-Reader/1.0"
        },
        signal: AbortSignal.timeout(8000)
      });

      if (!response.ok) {
        throw new Error("Yahoo HTTP " + response.status);
      }

      const json = await response.json();
      const result = json?.chart?.result?.[0];
      const meta = result?.meta;
      const price = Number(meta?.regularMarketPrice);

      if (!result || !meta || !Number.isFinite(price)) {
        throw new Error("Price data unavailable");
      }

      const previous = Number(
        meta.chartPreviousClose ?? meta.previousClose
      );

      const changePercent =
        Number.isFinite(previous) && previous !== 0
          ? Number((((price - previous) / previous) * 100).toFixed(2))
          : null;

      const seconds = Number(meta.regularMarketTime);

      return {
        symbol,
        label: definition.label,
        price,
        currency: meta.currency || "USD",
        changePercent,
        marketTime:
          Number.isFinite(seconds) && seconds > 0
            ? new Date(seconds * 1000).toISOString()
            : null,
        marketState: meta.marketState || null,
        note: definition.note,
        source: "Yahoo Finance",
        sourceUrl:
          "https://finance.yahoo.com/quote/" +
          encodeURIComponent(definition.yahoo)
      };
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError || new Error("Market fetch failed");
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Sirf GET allowed hai." });
  }

  try {
    const url = new URL(req.url, "https://candle.local");
    const requested = (
      url.searchParams.get("symbols") ||
      "XAUUSD,SILVER,BTCUSD"
    )
      .toUpperCase()
      .split(",")
      .map(item => item.trim())
      .filter(Boolean)
      .slice(0, 6);

    const symbols = [...new Set(requested)];
    const valid = symbols.filter(symbol => MARKETS[symbol]);
    const unknown = symbols.filter(symbol => !MARKETS[symbol]);

    if (!valid.length) {
      return res.status(400).json({
        ok: false,
        error: "Valid symbol nahi mila.",
        supported: Object.keys(MARKETS)
      });
    }

    const settled = await Promise.allSettled(
      valid.map(symbol => getMarket(symbol, MARKETS[symbol]))
    );

    const markets = [];
    const errors = unknown.map(symbol => ({
      symbol,
      error: "Symbol abhi supported nahi hai."
    }));

    settled.forEach((result, index) => {
      if (result.status === "fulfilled") {
        markets.push(result.value);
      } else {
        errors.push({
          symbol: valid[index],
          error: "Is samay price uplabdh nahi hai."
        });
      }
    });

    res.setHeader(
      "Cache-Control",
      markets.length
        ? "public, s-maxage=45, stale-while-revalidate=120"
        : "no-store"
    );

    return res.status(markets.length ? 200 : 502).json({
      ok: markets.length > 0,
      checkedAt: new Date().toISOString(),
      markets,
      errors,
      disclaimer:
        "Prices delayed ho sakte hain aur broker quotes se alag ho sakte hain. Trading se pehle source aur timestamp verify karein."
    });
  } catch {
    res.setHeader("Cache-Control", "no-store");
    return res.status(500).json({
      ok: false,
      error: "Market service abhi uplabdh nahi hai."
    });
  }
}
