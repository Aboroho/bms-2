import { describe, expect, it } from "vitest";
import { calculateWeightedAverageCost, toMoney } from "@/backend/shared/domain/money";

describe("exact BDT money calculations", () => {
  it("rounds half-up to two decimal places using decimal arithmetic", () => {
    expect(toMoney("12.345").toFixed(2)).toBe("12.35");
    expect(toMoney("0.1").plus("0.2").toFixed(2)).toBe("0.30");
  });

  it("calculates weighted average cost from eligible stock", () => {
    const average = calculateWeightedAverageCost({
      existingEligibleQuantity: 3,
      currentAverageCost: "1234.56",
      receivedQuantity: 2,
      actualUnitCost: "789.12",
    });
    expect(average.toFixed(2)).toBe("1056.38");
  });

  it("floors negative existing quantity to zero and requires a positive whole receipt", () => {
    expect(calculateWeightedAverageCost({
      existingEligibleQuantity: -4,
      currentAverageCost: "500.00",
      receivedQuantity: 1,
      actualUnitCost: "79.95",
    }).toFixed(2)).toBe("79.95");

    expect(() => calculateWeightedAverageCost({
      existingEligibleQuantity: 0,
      currentAverageCost: "0.00",
      receivedQuantity: 1.5,
      actualUnitCost: "3.00",
    })).toThrow(RangeError);
  });
});
