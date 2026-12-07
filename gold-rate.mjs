const TROY_OUNCE_GRAMS = 31.1034768;
const RATE_CACHE_MS = 5 * 60 * 1000;

let cachedRate;
let pendingRate;

export function parsePurityFraction(purity) {
  const match = String(purity).match(/(\d+(?:\.\d+)?)(\s*k\b)?/i);
  if (!match) {
    throw new TypeError("Enter purity as karat (22K), percentage, or fineness (916).");
  }

  const value = Number(match[1]);
  if (match[2] && value > 24) {
    throw new TypeError("Gold purity in karats cannot exceed 24K.");
  }
  const fraction = value <= 24 ? value / 24 : value <= 100 ? value / 100 : value / 1000;
  if (!Number.isFinite(fraction) || fraction <= 0 || fraction > 1) {
    throw new TypeError("Gold purity must be between 1K and 24K, or an equivalent percentage/fineness.");
  }
  return fraction;
}

export function calculateGoldValue(netWeight, purity, ratePerGram) {
  const weight = Number(netWeight);
  const rate = Number(ratePerGram);
  if (!Number.isFinite(weight) || weight <= 0 || !Number.isFinite(rate) || rate <= 0) {
    throw new TypeError("Gold weight and rate must be positive numbers.");
  }
  return weight * parsePurityFraction(purity) * rate;
}

export async function fetchGoldSpotRate() {
  if (cachedRate && Date.now() - cachedRate.fetchedAt < RATE_CACHE_MS) {
    return cachedRate;
  }
  if (pendingRate) {
    return pendingRate;
  }

  pendingRate = (async () => {
    const options = { signal: AbortSignal.timeout(10000) };
    const [goldResponse, exchangeResponse] = await Promise.all([
      fetch("https://api.gold-api.com/price/XAU", options),
      fetch("https://open.er-api.com/v6/latest/USD", options),
    ]);
    if (!goldResponse.ok || !exchangeResponse.ok) {
      throw new Error("The live gold rate is temporarily unavailable.");
    }

    const [gold, exchange] = await Promise.all([goldResponse.json(), exchangeResponse.json()]);
    const usdPerOunce = Number(gold.price);
    const rupeesPerUsd = Number(exchange.rates?.INR);
    if (!Number.isFinite(usdPerOunce) || usdPerOunce <= 0 || !Number.isFinite(rupeesPerUsd) || rupeesPerUsd <= 0) {
      throw new Error("The live gold rate response was invalid.");
    }

    cachedRate = {
      rupeesPerGram: usdPerOunce * rupeesPerUsd / TROY_OUNCE_GRAMS,
      updatedAt: gold.updatedAt,
      fetchedAt: Date.now(),
    };
    return cachedRate;
  })();

  try {
    return await pendingRate;
  } finally {
    pendingRate = undefined;
  }
}