export const portfolioSummary = {
  change: 4.18,
  totalValue: 17_842_300,
} as const;

export const allocations = [
  { color: "#fcd535", label: "삼성전자", weight: 35 },
  { color: "#3fe397", label: "Apple", weight: 30 },
  { color: "#3b82f6", label: "NVIDIA", weight: 20 },
  { color: "#ffb4ab", label: "현금", weight: 15 },
] as const;

export const movers = [
  {
    change: 3.84,
    currency: "USD",
    name: "NVIDIA",
    price: "184.42",
    symbol: "NVDA",
  },
  {
    change: 1.42,
    currency: "USD",
    name: "Apple",
    price: "219.80",
    symbol: "AAPL",
  },
  {
    change: 0.76,
    currency: "KRW",
    name: "삼성전자",
    price: "78,400",
    symbol: "005930",
  },
] as const;

export const holdings = [
  {
    allocation: "₩6,244,805",
    estimatedShares: "79.65주",
    name: "삼성전자",
    price: "₩78,400",
    symbol: "005930",
    weight: "35%",
  },
  {
    allocation: "₩5,352,690",
    estimatedShares: "17.74주",
    name: "Apple",
    price: "$219.80",
    symbol: "AAPL",
    weight: "30%",
  },
  {
    allocation: "₩3,568,460",
    estimatedShares: "14.05주",
    name: "NVIDIA",
    price: "$184.42",
    symbol: "NVDA",
    weight: "20%",
  },
] as const;
