import { createStoreStatusHandler } from "@/backend/modules/settings/transport/store-status-handler";

export const runtime = "nodejs";
export const POST = createStoreStatusHandler("inactive");
