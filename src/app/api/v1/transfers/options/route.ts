import { NextRequest } from "next/server";
import { requireUser } from "@/backend/modules/auth/application/session";
import { getTransferOptions } from "@/backend/modules/inventory/application/transfers";
import { api } from "@/backend/shared/http";
import { validationError } from "@/backend/shared/errors";
export async function GET(request: NextRequest) { return api(request, async () => { const user = await requireUser("transfers.create"); const storeId = request.nextUrl.searchParams.get("storeId"); if (!storeId) throw validationError("A source store is required."); return getTransferOptions(user, storeId); }); }
