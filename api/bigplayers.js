export const config = { maxDuration: 25 };

async function fetchJSON(url, label) {
  const response = await fetch(url, {
    headers: {
      Accept: "application/json",
      "User-Agent": "Mozilla/5.0 CANDLE-Public-Data/1.0"
    },
    signal: AbortSignal.timeout(10000)
  });

  if (!response.ok) {
    throw new Error(label + " HTTP " + response.status);
  }

  return response.json();
}

function number(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function round(value, digits = 2) {
  return Number.isFinite(value)
    ? Number(value.toFixed(digits))
    : null;
}

async function getBitcoinFutures() {
  const base = "https://fapi.binance.com";

  const [premium, openInterest, history, ticker] = await Promise.all([
    fetchJSON(
      base + "/fapi/v1/premiumIndex?symbol=BTCUSDT",
      "Funding"
    ),
    fetchJSON(
      base + "/futures/data/openInterestHist?" + new URLSearchParams({
        symbol: "BTCUSDT",
        period: "5m",
        limit: "2"
      }),
      "Open interest"
    ),
    fetchJSON(
      base + "/fapi/v1/ticker/24hr?symbol=BTCUSDT",
      "Ticker"
    )
  ]);

  const current = Array.isArray(openInterest)
    ? openInterest.at(-1)
    : null;
  const previous = Array.isArray(openInterest) && openInterest.length > 1
    ? openInterest.at(-2)
    : null;

  const currentOI = number(current?.sumOpenInterest);
  const previousOI = number(previous?.sumOpenInterest);

  return {
    instrument: "BTCUSDT Binance USD-M Futures",
    price: number(premium.markPrice),
    fundingRatePercent: round(
      number(premium.lastFundingRate) * 100,
      6
    ),
    nextFundingTime: premium.nextFundingTime
      ? new Date(Number(premium.nextFundingTime)).toISOString()
      : null,
    openInterestBTC: currentOI,
    openInterestUSD: number(current?.sumOpenInterestValue),
    openInterestChange5mPercent:
      currentOI !== null && previousOI
        ? round(((currentOI - previousOI) / previousOI) * 100, 4)
        : null,
    quoteVolume24hUSD: number(ticker.quoteVolume),
    observedAt: premium.time
      ? new Date(Number(premium.time)).toISOString()
      : new Date().toISOString(),
    source: "Binance Public Futures API",
    sourceUrl: "https://www.binance.com/en/futures/BTCUSDT",
    limitations:
      "Sirf Binance BTCUSDT futures ka snapshot hai, poori crypto market ya whales ka proof nahi. 24h liquidations is public snapshot se available nahi hain."
  };
}

async function getCFTCGold() {
  const url =
    "https://publicreporting.cftc.gov/resource/6dca-aqww.json?" +
    new URLSearchParams({
      $where: "cftc_contract_market_code='088691'",
      $order: "report_date_as_yyyy_mm_dd DESC",
      $limit: "1"
    });

  const rows = await fetchJSON(url, "CFTC");
  const row = Array.isArray(rows) ? rows[0] : null;

  if (!row) throw new Error("CFTC Gold row unavailable");

  const nonCommercialLong = number(row.noncomm_positions_long_all);
  const nonCommercialShort = number(row.noncomm_positions_short_all);
  const managedMoneyLong = number(row.m_money_positions_long_all);
  const managedMoneyShort = number(row.m_money_positions_short_all);

  return {
    instrument: "Gold Futures • CFTC Commitments of Traders",
    reportDate: row.report_date_as_yyyy_mm_dd,
    market: row.market_and_exchange_names,
    openInterestContracts: number(row.open_interest_all),
    nonCommercialLong,
    nonCommercialShort,
    nonCommercialNet:
      nonCommercialLong !== null && nonCommercialShort !== null
        ? nonCommercialLong - nonCommercialShort
        : null,
    managedMoneyLong,
    managedMoneyShort,
    managedMoneyNet:
      managedMoneyLong !== null && managedMoneyShort !== null
        ? managedMoneyLong - managedMoneyShort
        : null,
    source: "CFTC Public Reporting • Futures-Only COT",
    sourceUrl:
      "https://www.cftc.gov/MarketReports/CommitmentsofTraders/index.htm",
    limitations:
      "COT weekly delayed report hai. Positioning dikhata hai, current price, future direction ya institution ki intention guarantee nahi karta."
  };
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Sirf GET allowed hai." });
  }

  const [bitcoin, gold] = await Promise.allSettled([
    getBitcoinFutures(),
    getCFTCGold()
  ]);

  const data = {
    ok: false,
    checkedAt: new Date().toISOString(),
    bitcoin: bitcoin.status === "fulfilled" ? bitcoin.value : null,
    goldCOT: gold.status === "fulfilled" ? gold.value : null,
    errors: [],
    disclaimer:
      "Public exchange/CFTC indicators hain. Ye buy/sell signal, real-time institutional feed ya big players ki intention ka proof nahi hain."
  };

  if (bitcoin.status === "rejected") {
    data.errors.push({
      section: "bitcoin",
      error: "Binance futures data abhi uplabdh nahi hai."
    });
  }

  if (gold.status === "rejected") {
    data.errors.push({
      section: "goldCOT",
      error: "CFTC Gold positioning abhi uplabdh nahi hai."
    });
  }

  data.ok = Boolean(data.bitcoin || data.goldCOT);

  res.setHeader(
    "Cache-Control",
    data.ok
      ? "public, s-maxage=60, stale-while-revalidate=300"
      : "no-store"
  );

  return res.status(data.ok ? 200 : 502).json(data);
}
