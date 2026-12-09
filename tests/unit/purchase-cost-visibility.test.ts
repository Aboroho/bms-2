import { describe, expect, it } from "vitest";
import { redactPurchaseCosts, redactReceiptCosts } from "@/backend/modules/purchasing/transport/purchase-cost-visibility";

describe("purchase cost visibility",()=>{
 it("removes order totals and line costs without mutating the source",()=>{const input={id:"po_1",orderedTotal:"50.00",purchaseValue:"48.00",lines:[{sku:"SKU",unitCost:"5.00",lineTotal:"50.00"}]};expect(redactPurchaseCosts(input)).toEqual({id:"po_1",lines:[{sku:"SKU"}]});expect(input.orderedTotal).toBe("50.00");});
 it("removes actual and average costs from receipt responses",()=>{expect(redactReceiptCosts({purchaseStatus:"received",receipt:{id:"receipt_1",lines:[{variantId:"var_1",actualUnitCost:"8.00",averageCostBefore:"6.00",averageCostAfter:"7.00"}]}})).toEqual({purchaseStatus:"received",receipt:{id:"receipt_1",lines:[{variantId:"var_1"}]}});});
});
