import { getPurchase, PurchaseCommandError } from "@/backend/modules/purchasing/application/purchase-service";
import { purchaseApiError } from "@/backend/modules/purchasing/transport/purchase-api-errors";
import { redactPurchaseCosts } from "@/backend/modules/purchasing/transport/purchase-cost-visibility";
import { requireStoreAccess, withPermissionApi } from "@/backend/shared/transport/authenticated-api";
import { apiSuccessResponse } from "@/backend/shared/transport/api-handler";
export const runtime="nodejs";
export const GET=withPermissionApi("purchases.view",async(req,ctx)=>{const id=new URL(req.url).pathname.split("/").at(-1)??"";try{const purchase=await getPurchase(id);requireStoreAccess(ctx.user,purchase.defaultStore.id);const visible=ctx.user.permissions.includes("costs.view")?purchase:redactPurchaseCosts(purchase as Record<string,unknown>);return apiSuccessResponse({purchase:visible},ctx.requestId);}catch(e){if(e instanceof PurchaseCommandError)throw purchaseApiError(e);throw e;}});
