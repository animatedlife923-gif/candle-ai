export const config = { maxDuration: 25 };

const FEEDS = [
  {
    name: "Federal Reserve",
    url: "https://www.federalreserve.gov/feeds/press_all.xml",
    official: true
  },
  {
    name: "European Central Bank",
    url: "https://www.ecb.europa.eu/rss/press.html",
    official: true
  },
  {
    name: "US Bureau of Labor Statistics",
    url: "https://www.bls.gov/feed/bls_latest.rss",
    official: true
  },
  {
    name: "Global Market Headlines",
    url: "https://news.google.com/rss/search?" + new URLSearchParams({
      q: '(gold OR silver OR bitcoin OR "Federal Reserve" OR "oil prices" OR forex) -NSE -BSE -Sensex -Nifty when:2d',
      hl: "en-US",
      gl: "US",
      ceid: "US:en"
    }),
    official: false
  }
];

function clean(value = "") {
  const entities = {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
    nbsp: " "
  };

  return String(value)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(
      /&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi,
      (match, entity) => {
        if (entity[0] === "#") {
          const hex = entity[1].toLowerCase() === "x";
          const number = parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
          return Number.isFinite(number)
            ? String.fromCodePoint(number)
            : match;
        }
        return entities[entity.toLowerCase()] || match;
      }
    )
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 400);
}

function tag(block, names) {
  for (const name of names) {
    const match = block.match(
      new RegExp(
        "<" + name + "[^>]*>([\\s\\S]*?)</" + name + ">",
        "i"
      )
    );
    if (match) return clean(match[1]);
  }
  return "";
}

function parseNews(xml, feed) {
  const blocks =
    xml.match(/<item\b[\s\S]*?<\/item>/gi) ||
    xml.match(/<entry\b[\s\S]*?<\/entry>/gi) ||
    [];

  return blocks.slice(0, 12).map(block => {
    const title = tag(block, ["title"]);
    let url = tag(block, ["link"]);

    if (!url) {
      const atomLink = block.match(
        /<link\b[^>]*\bhref=["']([^"']+)["'][^>]*>/i
      );
      url = atomLink ? clean(atomLink[1]) : "";
    }

    const rawDate = tag(block, [
      "pubDate",
      "published",
      "updated",
      "dc:date"
    ]);
    const timestamp = Date.parse(rawDate);

    if (!title || !/^https?:\/\//i.test(url)) return null;

    if (
      !feed.official &&
      /\b(nifty|sensex|nse|bse)\b/i.test(title)
    ) {
      return null;
    }

    const publisher = tag(block, ["source"]);

    return {
      title,
      url,
      publishedAt: Number.isFinite(timestamp)
        ? new Date(timestamp).toISOString()
        : null,
      source: feed.official
        ? feed.name
        : publisher || "Publisher via Google News",
      type: feed.official ? "official" : "aggregated",
      importance:
        /interest rates?|rate decision|inflation|\bcpi\b|fomc|payrolls|gdp|emergency|war|attack|sanctions?/i
          .test(title)
          ? "high"
          : "normal",
      verification: feed.official
        ? "Official source headline"
        : "Headline only; original publisher se cross-check karein"
    };
  }).filter(Boolean);
}

async function fetchFeed(feed) {
  const response = await fetch(feed.url, {
    headers: {
      Accept: "application/rss+xml, application/xml, text/xml",
      "User-Agent": "Mozilla/5.0 CANDLE-News-Reader/1.0"
    },
    signal: AbortSignal.timeout(10000)
  });

  if (!response.ok) {
    throw new Error("HTTP " + response.status);
  }

  return parseNews(await response.text(), feed);
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Sirf GET allowed hai." });
  }

  const results = await Promise.allSettled(
    FEEDS.map(fetchFeed)
  );

  const allNews = [];
  const errors = [];

  results.forEach((result, index) => {
    if (result.status === "fulfilled") {
      allNews.push(...result.value);
    } else {
      errors.push({
        source: FEEDS[index].name,
        error: "Is source ki headlines abhi uplabdh nahi hain."
      });
    }
  });

  allNews.sort((a, b) =>
    (Date.parse(b.publishedAt) || 0) -
    (Date.parse(a.publishedAt) || 0)
  );

  const seen = new Set();
  const news = allNews.filter(item => {
    const key = item.title
      .toLowerCase()
      .replace(/\s+-\s+[^-]{2,60}$/, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();

    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 20);

  res.setHeader(
    "Cache-Control",
    news.length
      ? "public, s-maxage=300, stale-while-revalidate=900"
      : "no-store"
  );

  return res.status(news.length ? 200 : 502).json({
    ok: news.length > 0,
    checkedAt: new Date().toISOString(),
    news,
    errors,
    notice:
      "Official aur aggregated headlines hain. Aggregated headline ko verified fact na samjhein; source aur timestamp check karein."
  });
}
