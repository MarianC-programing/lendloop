export const CATEGORIES = [
  "power tools",
  "hand tools",
  "garden",
  "kitchen",
  "camping",
  "cleaning",
  "other",
] as const;

export const CONDITIONS = ["like new", "good", "fair", "worn"] as const;

export const LIMITS = {
  name: 80,
  description: 400,
  maxLoanDays: 30,
} as const;
