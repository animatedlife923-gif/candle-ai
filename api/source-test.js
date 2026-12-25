export const config = { maxDuration: 20 };

const tests = {
  bybitOfficial:
    "https://api.bybit.com/v5/market/tickers?category=linear&symbol=BTCUSDT",

  okxTicker:
    "https://www.okx.com/api/v5/market/ticker?instId=BTC-USDT-SWAP",

  okxFunding:
    "https://www.okx.com/api/v5/public/funding-rate?instId=BTC-USDT-SWAP",

  okxOpenInterest:
    "https://www.okx.com/api/v5/public/open-interest?instType=SWAP&instId=BTC-USDT-SWAP"
};

export default async function handler(req, res) {
  const results = await Promise.all(
    Object.entries(tests).map(async ([name, url]) => {
      try {
        const response = await fetch(url, {
          headers: {
            Accept: "application/json",
            "User-Agent": "Mozilla/5.0 CANDLE-Public-Data/1.0"
          },
          signal: AbortSignal.timeout(7000)
        });

        const text = await response.text();

        return [
          name,
          {
            status: response.status,
            body: text.slice(0, 1200)
          }
        ];
      } catch (error) {
        return [
          name,
          {
            error:
              error instanceof Error
                ? error.message
                : String(error)
          }
        ];
      }
    })
  );

  res.setHeader("Cache-Control", "no-store");
  return res.status(200).json(Object.fromEntries(results));
}
