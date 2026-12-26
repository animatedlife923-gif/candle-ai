export const config = { maxDuration: 20 };

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "GET") {
    return res.status(405).json({
      ok: false,
      error: "Method not allowed"
    });
  }

  const sourceUrl = "https://farside.co.uk/btc/";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);

  try {
    const response = await fetch(sourceUrl, {
      signal: controller.signal,
      redirect: "follow",
      cache: "no-store",
      headers: {
        "Accept": "text/html,application/xhtml+xml",
        "User-Agent": "Mozilla/5.0"
      }
    });

    const html = await response.text();
    const hasTable = /<table[\s>]/i.test(html);
    const hasEtfNames = /IBIT|FBTC/i.test(html);
    const blocked =
      /just a moment|cf-chl|captcha|access denied/i.test(html);

    return res.status(200).json({
      ok: response.ok && hasTable && hasEtfNames && !blocked,
      source: "Farside Investors",
      sourceUrl,
      httpStatus: response.status,
      hasTable,
      hasEtfNames,
      blockedOrChallenge: blocked,
      htmlLength: html.length,
      checkedAt: new Date().toISOString(),
      note: "Ye sirf source-access test hai. ETF flows abhi app mein connected nahi hain."
    });
  } catch (error) {
    return res.status(200).json({
      ok: false,
      source: "Farside Investors",
      sourceUrl,
      error: error.name === "AbortError"
        ? "Source timeout"
        : "Source request failed",
      detail: String(error.message || error).slice(0, 160),
      checkedAt: new Date().toISOString()
    });
  } finally {
    clearTimeout(timer);
  }
}
