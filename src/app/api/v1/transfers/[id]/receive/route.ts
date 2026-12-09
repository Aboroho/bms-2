import { NextRequest } from "next/server";
import { requireUser } from "@/backend/modules/auth/application/session";
import { receiveTransfer } from "@/backend/modules/inventory/application/transfers";
import { api } from "@/backend/shared/http";
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) { return api(request, async () => { const user = await requireUser("transfers.receive"); const { id } = await context.params; return receiveTransfer(user, id); }); }
