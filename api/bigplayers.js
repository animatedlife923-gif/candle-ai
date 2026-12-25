export const config = { maxDuration: 25 };

async function fetchJSON(url, label) {
  const response = await fetch(url, {
    headers: {
      Accept: "application/json",
      "User-Agent": "Mozilla/5.0 CANDLE-Public-Data/1.0"
    },
    signal: AbortSignal.timeout(7000)
  });

  if (!response.ok) {
    throw new Error(label + " HTTP " + response.status);
  }

  return response.json();
}

function number(value) {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function round(value, digits = 2) {
  return Number.isFinite(value)
    ? Number(value.toFixed(digits))
    : null;
}

function isoDate(value) {
  const timestamp = number(value);
  if (timestamp === null) return null;

  const date = new Date(timestamp);

  return Number.isNaN(date.getTime())
    ? null
    : date.toISOString();
}

function fundingPercent(value) {
  const rate = number(value);

  return rate === null
    ? null
    : round(rate * 100, 6);
}

function percentChange(current, previous) {
  return current !== null &&
    previous !== null &&
    previous !== 0
    ? round(((current - previous) / previous) * 100, 4)
    : null;
}

async function getOKXBitcoinFutures() {
  const base = "https://www.okx.com";
  const instId = "BTC-USDT-SWAP";

  const [
    tickerPayload,
    fundingPayload,
    openInterestPayload
  ] = await Promise.all([
    fetchJSON(
      base + "/api/v5/market/ticker?" +
        new URLSearchParams({ instId }),
      "OKX ticker"
    ),
    fetchJSON(
      base + "/api/v5/public/funding-rate?" +
        new URLSearchParams({ instId }),
      "OKX funding"
    ),
    fetchJSON(
      base + "/api/v5/public/open-interest?" +
        new URLSearchParams({
          instType: "SWAP",
          instId
        }),
      "OKX open interest"
    )
  ]);

  function firstRow(payload, label) {
    if (
      payload?.code !== "0" ||
      !Array.isArray(payload?.data) ||
      !payload.data[0]
    ) {
      throw new Error(
        label + ": " +
          (payload?.msg || "data unavailable")
      );
    }

    return payload.data[0];
  }

  const ticker = firstRow(
    tickerPayload,
    "OKX ticker"
  );

  const funding = firstRow(
    fundingPayload,
    "OKX funding"
  );

  const openInterest = firstRow(
    openInterestPayload,
    "OKX open interest"
  );

  const price = number(ticker.last);
  const volumeBTC = number(ticker.volCcy24h);

  return {
    instrument: "BTC-USDT-SWAP • OKX Perpetual Futures",
    price,

    fundingRatePercent:
      fundingPercent(funding.fundingRate),

    nextFundingTime:
      isoDate(funding.nextFundingTime) ||
      isoDate(funding.fundingTime),

    openInterestBTC:
      number(openInterest.oiCcy),

    openInterestUSD:
      number(openInterest.oiUsd),

    // Historical OI abhi connected nahi hai.
    openInterestChange5mPercent: null,

    // OKX BTC volume deta hai; USD value approximate hai.
    quoteVolume24hUSD:
      price !== null && volumeBTC !== null
        ? round(price * volumeBTC, 2)
        : null,

    observedAt:
      isoDate(openInterest.ts) ||
      isoDate(ticker.ts) ||
      new Date().toISOString(),

    source:
      "OKX Public API • BTC-USDT Perpetual Swap",

    sourceUrl:
      "https://www.okx.com/trade-swap/btc-usdt-swap",

    limitations:
      "Ye sirf OKX BTC-USDT perpetual swap ka snapshot hai, poori crypto market ya whales ka proof nahi. 24h USD volume current price se approximate hai. 5-minute OI change aur 24h liquidations abhi connected nahi hain."
  };
}

async function getBinanceBitcoinFutures() {
  const base = "https://fapi.binance.com";

  const [premium, history, ticker] =
    await Promise.all([
      fetchJSON(
        base + "/fapi/v1/premiumIndex?symbol=BTCUSDT",
        "Binance funding"
      ),
      fetchJSON(
        base + "/futures/data/openInterestHist?" +
          new URLSearchParams({
            symbol: "BTCUSDT",
            period: "5m",
            limit: "2"
          }),
        "Binance open interest"
      ),
      fetchJSON(
        base + "/fapi/v1/ticker/24hr?symbol=BTCUSDT",
        "Binance ticker"
      )
    ]);

  if (
    !premium ||
    !ticker ||
    !Array.isArray(history)
  ) {
    throw new Error(
      "Binance response format invalid"
    );
  }

  const current = history.at(-1) || null;

  const previous = history.length > 1
    ? history.at(-2)
    : null;

  const currentOI =
    number(current?.sumOpenInterest);

  const previousOI =
    number(previous?.sumOpenInterest);

  return {
    instrument:
      "BTCUSDT Binance USD-M Futures",

    price: number(premium.markPrice),

    fundingRatePercent:
      fundingPercent(premium.lastFundingRate),

    nextFundingTime:
      isoDate(premium.nextFundingTime),

    openInterestBTC: currentOI,

    openInterestUSD:
      number(current?.sumOpenInterestValue),

    openInterestChange5mPercent:
      percentChange(currentOI, previousOI),

    quoteVolume24hUSD:
      number(ticker.quoteVolume),

    observedAt:
      isoDate(premium.time) ||
      isoDate(ticker.closeTime) ||
      new Date().toISOString(),

    source: "Binance Public Futures API",

    sourceUrl:
      "https://www.binance.com/en/futures/BTCUSDT",

    limitations:
      "Sirf Binance BTCUSDT futures ka snapshot hai, poori crypto market ya whales ka proof nahi. USD values USDT-denominated approximations ho sakti hain. 24h liquidations is public snapshot se available nahi hain."
  };
}

function bybitRows(payload, label) {
  if (payload?.retCode !== 0) {
    throw new Error(
      label + ": " +
        (payload?.retMsg || "Bybit API error")
    );
  }

  const rows = payload?.result?.list;

  if (!Array.isArray(rows)) {
    throw new Error(
      label + ": response list unavailable"
    );
  }

  return rows;
}

async function getBybitBitcoinFutures() {
  const base = "https://api.bybit.com";

  const [tickerPayload, historyPayload] =
    await Promise.all([
      fetchJSON(
        base + "/v5/market/tickers?" +
          new URLSearchParams({
            category: "linear",
            symbol: "BTCUSDT"
          }),
        "Bybit ticker"
      ),
      fetchJSON(
        base + "/v5/market/open-interest?" +
          new URLSearchParams({
            category: "linear",
            symbol: "BTCUSDT",
            intervalTime: "5min",
            limit: "2"
          }),
        "Bybit open interest"
      )
    ]);

  const tickerRows = bybitRows(
    tickerPayload,
    "Bybit ticker"
  );

  const historyRows = bybitRows(
    historyPayload,
    "Bybit open interest"
  );

  const ticker = tickerRows[0];

  if (!ticker) {
    throw new Error(
      "Bybit BTCUSDT ticker unavailable"
    );
  }

  const history = [...historyRows]
    .filter(
      (row) => number(row?.timestamp) !== null
    )
    .sort(
      (a, b) =>
        Number(a.timestamp) -
        Number(b.timestamp)
    );

  const current = history.at(-1) || null;

  const previous = history.length > 1
    ? history.at(-2)
    : null;

  const currentOI =
    number(current?.openInterest) ??
    number(ticker.openInterest);

  const previousOI =
    number(previous?.openInterest);

  const price =
    number(ticker.markPrice) ??
    number(ticker.lastPrice);

  const openInterestUSD =
    number(ticker.openInterestValue) ??
    (
      currentOI !== null && price !== null
        ? currentOI * price
        : null
    );

  return {
    instrument:
      "BTCUSDT Bybit Linear Perpetual",

    price,

    fundingRatePercent:
      fundingPercent(ticker.fundingRate),

    nextFundingTime:
      isoDate(ticker.nextFundingTime),

    openInterestBTC: currentOI,
    openInterestUSD,

    openInterestChange5mPercent:
      percentChange(currentOI, previousOI),

    quoteVolume24hUSD:
      number(ticker.turnover24h),

    observedAt:
      isoDate(tickerPayload.time) ||
      isoDate(current?.timestamp) ||
      new Date().toISOString(),

    source:
      "Bybit Public Linear Futures API",

    sourceUrl:
      "https://www.bybit.com/trade/usdt/BTCUSDT",

    limitations:
      "Ye sirf Bybit BTCUSDT linear futures ka snapshot hai, poori crypto market ya whales ka proof nahi. USD values USDT-denominated approximations hain. 24h liquidations is public snapshot se available nahi hain."
  };
}

async function getBitcoinFutures() {
  const providers = [
    ["OKX", getOKXBitcoinFutures],
    ["Binance", getBinanceBitcoinFutures],
    ["Bybit", getBybitBitcoinFutures]
  ];

  const failures = [];

  for (const [name, getData] of providers) {
    try {
      return await getData();
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : String(error);

      failures.push(name + ": " + message);

      console.warn(
        "[bigplayers] " +
          name +
          " failed: " +
          message
      );
    }
  }

  throw new Error(
    failures.join(" | ") ||
      "Bitcoin futures sources unavailable"
  );
}

async function getCFTCGold() {
  const url =
    "https://publicreporting.cftc.gov/resource/6dca-aqww.json?" +
    new URLSearchParams({
      $where:
        "cftc_contract_market_code='088691'",
      $order:
        "report_date_as_yyyy_mm_dd DESC",
      $limit: "1"
    });

  const rows = await fetchJSON(url, "CFTC");
  const row = Array.isArray(rows)
    ? rows[0]
    : null;

  if (!row) {
    throw new Error(
      "CFTC Gold row unavailable"
    );
  }

  const nonCommercialLong = number(
    row.noncomm_positions_long_all
  );

  const nonCommercialShort = number(
    row.noncomm_positions_short_all
  );

  const managedMoneyLong = number(
    row.m_money_positions_long_all
  );

  const managedMoneyShort = number(
    row.m_money_positions_short_all
  );

  return {
    instrument:
      "Gold Futures • CFTC Commitments of Traders",

    reportDate:
      row.report_date_as_yyyy_mm_dd,

    market:
      row.market_and_exchange_names,

    openInterestContracts:
      number(row.open_interest_all),

    nonCommercialLong,
    nonCommercialShort,

    nonCommercialNet:
      nonCommercialLong !== null &&
      nonCommercialShort !== null
        ? nonCommercialLong -
          nonCommercialShort
        : null,

    managedMoneyLong,
    managedMoneyShort,

    managedMoneyNet:
      managedMoneyLong !== null &&
      managedMoneyShort !== null
        ? managedMoneyLong -
          managedMoneyShort
        : null,

    source:
      "CFTC Public Reporting • Futures-Only COT",

    sourceUrl:
      "https://www.cftc.gov/MarketReports/CommitmentsofTraders/index.htm",

    limitations:
      "COT weekly delayed report hai. Positioning dikhata hai, current price, future direction ya institution ki intention guarantee nahi karta."
  };
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");

    return res.status(405).json({
      error: "Sirf GET allowed hai."
    });
  }

  const [bitcoin, gold] =
    await Promise.allSettled([
      getBitcoinFutures(),
      getCFTCGold()
    ]);

  const data = {
    ok: false,
    checkedAt: new Date().toISOString(),

    bitcoin:
      bitcoin.status === "fulfilled"
        ? bitcoin.value
        : null,

    goldCOT:
      gold.status === "fulfilled"
        ? gold.value
        : null,

    errors: [],

    disclaimer:
      "Public exchange/CFTC indicators hain. Ye buy/sell signal, real-time institutional feed ya big players ki intention ka proof nahi hain."
  };

  if (bitcoin.status === "rejected") {
    const reason = bitcoin.reason;

    data.errors.push({
      section: "bitcoin",

      error:
        "Bitcoin futures data abhi uplabdh nahi hai. OKX, Binance aur Bybit sources try kiye gaye.",

      details:
        reason instanceof Error
          ? reason.message
          : String(reason)
    });
  }

  if (gold.status === "rejected") {
    data.errors.push({
      section: "goldCOT",

      error:
        "CFTC Gold positioning abhi uplabdh nahi hai."
    });
  }

  data.ok = Boolean(
    data.bitcoin || data.goldCOT
  );

  res.setHeader(
    "Cache-Control",
    data.ok
      ? "public, s-maxage=60, stale-while-revalidate=300"
      : "no-store"
  );

  return res
    .status(data.ok ? 200 : 502)
    .json(data);
}
