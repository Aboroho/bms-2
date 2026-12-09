import { NextRequest } from "next/server";
import { requireUser } from "@/backend/modules/auth/application/session";
import { dispatchOrder } from "@/backend/modules/orders/application/workflow";
import { api, bodyOf } from "@/backend/shared/http";
import { orderActionSchema } from "@/shared/contracts/orders";
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return api(request, async () => {
    const user = await requireUser("orders.dispatch");
    const input = await bodyOf(request, orderActionSchema);
    return dispatchOrder(user, (await context.params).id, input.version);
  });
}
