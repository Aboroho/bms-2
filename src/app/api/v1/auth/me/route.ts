import { NextRequest } from "next/server";
import { api } from "@/backend/shared/http";
import { requireUser } from "@/backend/modules/auth/application/session";
export async function GET(request: NextRequest) { return api(request, () => requireUser()); }
