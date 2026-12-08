import Decimal from "decimal.js";

export type MoneyInput = Decimal.Value;

/** Parse and round BDT amounts explicitly, never through binary floating-point math. */
export function toMoney(value: MoneyInput): Decimal {
  return new Decimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

/** BP-19: weighted average cost across eligible stock, excluding damaged units. */
export function calculateWeightedAverageCost(input: {
  existingEligibleQuantity: number;
  currentAverageCost: MoneyInput;
  receivedQuantity: number;
  actualUnitCost: MoneyInput;
}): Decimal {
  const existingQuantity = Math.max(0, input.existingEligibleQuantity);
  if (!Number.isSafeInteger(existingQuantity)) {
    throw new RangeError("Existing eligible quantity must be a safe whole number.");
  }
  if (!Number.isSafeInteger(input.receivedQuantity) || input.receivedQuantity <= 0) {
    throw new RangeError("Received quantity must be a positive whole number.");
  }

  const currentAverageCost = toMoney(input.currentAverageCost);
  const actualUnitCost = toMoney(input.actualUnitCost);
  if (currentAverageCost.isNegative() || actualUnitCost.isNegative()) {
    throw new RangeError("Unit costs cannot be negative.");
  }

  const weightedValue = new Decimal(existingQuantity).mul(currentAverageCost)
    .plus(new Decimal(input.receivedQuantity).mul(actualUnitCost));
  return weightedValue.div(existingQuantity + input.receivedQuantity)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}
