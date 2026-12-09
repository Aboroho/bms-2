import { NextRequest } from "next/server";
import { requireUser } from "@/backend/modules/auth/application/session";
import { confirmTransfer } from "@/backend/modules/inventory/application/transfers";
import { api } from "@/backend/shared/http";
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) { return api(request, async () => { const user = await requireUser("transfers.create"); const { id } = await context.params; return confirmTransfer(user, id); }); }
