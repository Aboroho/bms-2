import { NextRequest } from "next/server";
import { requireUser } from "@/backend/modules/auth/application/session";
import { createTransfer, listTransfers } from "@/backend/modules/inventory/application/transfers";
import { api, bodyOf } from "@/backend/shared/http";
import { transferCreateSchema } from "@/shared/contracts/transfers";
export async function GET(request: NextRequest) { return api(request, async () => { const user = await requireUser("transfers.view"); return listTransfers(user); }); }
export async function POST(request: NextRequest) { return api(request, async () => { const user = await requireUser("transfers.create"); const input = await bodyOf(request, transferCreateSchema); return createTransfer(user, input); }); }
