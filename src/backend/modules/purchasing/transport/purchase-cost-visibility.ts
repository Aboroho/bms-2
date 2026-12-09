export function redactPurchaseCosts(purchase:Record<string,unknown>):Record<string,unknown> {
 const safe={...purchase};delete safe.orderedTotal;delete safe.purchaseValue;
 if(Array.isArray(safe.lines))safe.lines=safe.lines.map((line)=>{if(typeof line!=="object"||line===null)return line;const visible={...(line as Record<string,unknown>)};delete visible.unitCost;delete visible.lineTotal;return visible;});
 return safe;
}
export function redactReceiptCosts(response:Record<string,unknown>):Record<string,unknown> {
 const receipt=response.receipt;if(typeof receipt!=="object"||receipt===null)return response;
 const receiptRecord={...(receipt as Record<string,unknown>)},lines=receiptRecord.lines;
 if(!Array.isArray(lines))return response;
 receiptRecord.lines=lines.map((line)=>{if(typeof line!=="object"||line===null)return line;const visible={...(line as Record<string,unknown>)};delete visible.actualUnitCost;delete visible.averageCostBefore;delete visible.averageCostAfter;return visible;});
 return {...response,receipt:receiptRecord};
}
