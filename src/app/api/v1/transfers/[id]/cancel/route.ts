import { NextRequest } from "next/server";
import { requireUser } from "@/backend/modules/auth/application/session";
import { cancelTransfer } from "@/backend/modules/inventory/application/transfers";
import { api, bodyOf } from "@/backend/shared/http";
import { transferReasonSchema } from "@/shared/contracts/transfers";
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) { return api(request, async () => { const user = await requireUser("transfers.create"); const input = await bodyOf(request, transferReasonSchema); const { id } = await context.params; return cancelTransfer(user, id, input.reason); }); }
