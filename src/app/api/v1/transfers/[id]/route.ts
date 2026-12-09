import { NextRequest } from "next/server";
import { requireUser } from "@/backend/modules/auth/application/session";
import { getTransfer } from "@/backend/modules/inventory/application/transfers";
import { api } from "@/backend/shared/http";
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) { return api(request, async () => { const user = await requireUser("transfers.view"); const { id } = await context.params; return getTransfer(user, id); }); }
