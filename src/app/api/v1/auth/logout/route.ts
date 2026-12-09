import { NextRequest } from "next/server";
import { api } from "@/backend/shared/http";
import { requireUser, destroySession } from "@/backend/modules/auth/application/session";
export async function POST(request: NextRequest) { return api(request, async () => { await requireUser(); await destroySession(); return { loggedOut: true }; }); }
