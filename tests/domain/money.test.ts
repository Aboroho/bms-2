import { describe, expect, it } from "vitest";
import { allocateProportionally, calculateOrderTotals, formatMoney, money, multiplyMoney, percentage, weightedAverage } from "@/backend/shared/money";
describe("exact BDT calculations",()=>{
 it("parses and formats integer paisa without floating point",()=>{expect(formatMoney(money("12500.09"))).toBe("12500.09");expect(money("0.01")).toBe(1n);expect(formatMoney(money("-2.05"))).toBe("-2.05")});
 it("rejects more than two decimal places",()=>expect(()=>money("1.005")).toThrow());
 it("multiplies money by whole quantities",()=>{expect(formatMoney(multiplyMoney(money("149.99"),3))).toBe("449.97");expect(()=>multiplyMoney(1n,1.5)).toThrow()});
 it("rounds percentage discounts to paisa",()=>{expect(formatMoney(percentage(money("12.35"),"10"))).toBe("1.24")});
 it("calculates totals and preserves exact currency",()=>{expect(calculateOrderTotals([{unitPrice:"100.00",quantity:2},{unitPrice:"49.95",quantity:1}],"10.00","60.00")).toEqual({gross:"249.95",lineDiscount:"0.00",orderDiscount:"10.00",net:"239.95",total:"299.95"});expect(()=>calculateOrderTotals([{unitPrice:"10",quantity:1}],"11","0")).toThrow()});
 it("allocates order discounts deterministically in paisa",()=>{expect(allocateProportionally(101n,[100n,100n])).toEqual([51n,50n]);expect(allocateProportionally(3n,[1n,1n,1n])).toEqual([1n,1n,1n]);expect(()=>allocateProportionally(5n,[2n,2n])).toThrow()});
 it("calculates a rounded weighted average",()=>{expect(weightedAverage(4,"100.00",2,"130.00")).toBe("110.00");expect(weightedAverage(1,"1.00",1,"1.01")).toBe("1.01")});
});
