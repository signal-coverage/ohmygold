const NAMES: Record<string, string> = {
  ARS: "Peso argentino",
  USD: "Dólar estadounidense",
  EUR: "Euro",
  BRL: "Real brasileño",
  USDC: "USD Coin",
  USDT: "Tether",
  BTC: "Bitcoin",
  ETH: "Ether",
};

export function currencyName(code: string, stored: string): string {
  return NAMES[code] ?? stored;
}
