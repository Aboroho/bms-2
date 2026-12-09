export const ORDER_STATUSES = ["pending","on_hold","pre_order","confirmed","ready_to_dispatch","dispatched","delivered","partially_delivered","return_processing","returned","damaged","exchange_processing","partially_exchanged","exchanged","cancelled"] as const;
export type OrderStatus=typeof ORDER_STATUSES[number];
export type LineStatus="dispatched"|"delivered"|"return_processing"|"returned"|"exchange_processing"|"exchanged";
export type InspectionStatus="pending"|"restocked"|"damaged";
const transitions:Record<OrderStatus,readonly OrderStatus[]>={
 pending:["confirmed","on_hold","cancelled"],pre_order:["pending","cancelled"],on_hold:["pending","cancelled"],confirmed:["ready_to_dispatch","on_hold","cancelled"],ready_to_dispatch:["dispatched","confirmed","cancelled"],dispatched:["delivered","partially_delivered","return_processing"],delivered:["return_processing","exchange_processing"],partially_delivered:["return_processing","delivered"],return_processing:["returned"],returned:["damaged"],damaged:[],exchange_processing:["exchanged","delivered"],partially_exchanged:["exchanged","exchange_processing"],exchanged:[],cancelled:[],
};
export function canTransition(from:OrderStatus,to:OrderStatus):boolean{return transitions[from].includes(to)}
export function assertTransition(from:OrderStatus,to:OrderStatus){if(!canTransition(from,to))throw new Error(`Order cannot transition from ${from} to ${to}.`)}
/** Derives post-dispatch status from line states in policy BP-48. */
export function derivePostDispatchStatus(lines:Array<{status:LineStatus;inspection?:InspectionStatus}>):OrderStatus{
 if(!lines.length)throw new Error("An order must have at least one line.");
 const states=lines.map(l=>l.status),all=(s:LineStatus)=>states.every(x=>x===s),any=(...s:LineStatus[])=>states.some(x=>s.includes(x));
 if(any("exchange_processing","exchanged")){
  if(all("exchanged"))return"exchanged";
  if(any("exchanged"))return"partially_exchanged";
  return"exchange_processing";
 }
 if(all("returned"))return lines.every(l=>l.inspection==="damaged")?"damaged":"returned";
 if(any("return_processing","returned"))return states.every(s=>s==="return_processing"||s==="returned")?"return_processing":"partially_delivered";
 if(all("delivered"))return"delivered";
 if(all("dispatched"))return"dispatched";
 return"partially_delivered";
}
