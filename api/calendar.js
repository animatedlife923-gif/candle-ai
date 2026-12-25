export const config = { maxDuration: 20 };

const FEED =
  "https://nfs.faireconomy.media/ff_calendar_thisweek.json";

const PROVIDER_URL = "https://www.forexfactory.com/calendar";

const CURRENCIES = new Set([
  "USD", "EUR", "GBP", "JPY", "AUD",
  "NZD", "CAD", "CHF", "CNY", "ALL"
]);

const IMPORTANT = new Set(["High", "Medium", "Holiday"]);

function clean(value, limit = 180) {
  return String(value ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limit);
}

function verificationUrl(currency, title) {
  if (/crude oil inventories|natural gas storage/i.test(title)) {
    return "https://www.eia.gov/reports/upcoming.php";
  }

  if (currency === "USD") {
    if (/fomc|federal reserve|\bfed\b|powell|beige book/i.test(title)) {
      return "https://www.federalreserve.gov/newsevents/calendar.htm";
    }

    if (
      /cpi|ppi|employment|unemployment|non-farm|jolts|average hourly|import prices|export prices/i
        .test(title)
    ) {
      return "https://www.bls.gov/schedule/news_release/";
    }

    if (/gdp|pce|personal income|personal spending/i.test(title)) {
      return "https://www.bea.gov/news/schedule";
    }

    if (
      /retail sales|building permits|housing starts|durable goods|new home sales|factory orders/i
        .test(title)
    ) {
      return "https://www.census.gov/economic-indicators/";
    }
  }

  if (currency === "EUR") {
    return /ecb|lagarde|interest rate|monetary|deposit facility/i.test(title)
      ? "https://www.ecb.europa.eu/press/calendars/html/index.en.html"
      : "https://ec.europa.eu/eurostat/news/release-calendar";
  }

  if (currency === "GBP") {
    return /boe|bank of england|bailey|interest rate|monetary policy/i
      .test(title)
      ? "https://www.bankofengland.co.uk/news/upcoming"
      : "https://www.ons.gov.uk/releasecalendar";
  }

  if (currency === "JPY" && /boj|bank of japan|ueda/i.test(title)) {
    return "https://www.boj.or.jp/en/about/calendar/index.htm";
  }

  return null;
}

function normalize(item) {
  if (!item || typeof item !== "object") return null;

  const title = clean(item.title);
  const currency = clean(item.country, 10).toUpperCase();
  const impact = clean(item.impact, 20);
  const parsedDate = new Date(item.date);

  if (
    !title ||
    !CURRENCIES.has(currency) ||
    !IMPORTANT.has(impact) ||
    currency === "INR" ||
    Number.isNaN(parsedDate.getTime())
  ) {
    return null;
  }

  const date = parsedDate.toISOString();
  const id = Buffer
    .from(date + "|" + currency + "|" + title)
    .toString("base64url")
    .slice(0, 100);

  return {
    id,
    title,
    currency,
    impact,
    date,
    forecast: clean(item.forecast, 80) || null,
    previous: clean(item.previous, 80) || null,
    provider: "Forex Factory public calendar feed",
    providerUrl: PROVIDER_URL,
    verificationUrl: verificationUrl(currency, title),
    verification:
      "Calendar helper data hai; event time aur release official source se verify karein."
  };
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Sirf GET allowed hai." });
  }

  try {
    const response = await fetch(FEED, {
      headers: {
        Accept: "application/json",
        "User-Agent": "Mozilla/5.0 CANDLE-Calendar-Reader/1.0"
      },
      signal: AbortSignal.timeout(12000)
    });

    if (!response.ok) {
      throw new Error("Calendar HTTP " + response.status);
    }

    const raw = await response.json();

    if (!Array.isArray(raw)) {
      throw new Error("Calendar format invalid");
    }

    const seen = new Set();
    const events = raw
      .map(normalize)
      .filter(event => {
        if (!event || seen.has(event.id)) return false;
        seen.add(event.id);
        return true;
      })
      .sort((a, b) => Date.parse(a.date) - Date.parse(b.date))
      .slice(0, 80);

    res.setHeader(
      "Cache-Control",
      "public, s-maxage=600, stale-while-revalidate=1800"
    );

    return res.status(200).json({
      ok: true,
      checkedAt: new Date().toISOString(),
      count: events.length,
      events,
      notice:
        "Yeh unofficial public calendar helper feed hai. Event times badal sakte hain. Forecast estimate hai, guarantee nahi. Important release official source se verify karein."
    });
  } catch (error) {
    res.setHeader("Cache-Control", "no-store");

    return res.status(502).json({
      ok: false,
      events: [],
      error:
        "Economic calendar abhi uplabdh nahi hai. Thodi der baad koshish karein.",
      detail: clean(error.message, 100)
    });
  }
}
