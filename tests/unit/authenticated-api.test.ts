import { beforeEach, describe, expect, it, vi } from "vitest";

const authMocks = vi.hoisted(() => ({ getSessionUser: vi.fn() }));
vi.mock("@/backend/modules/access-control/application/auth-service", () => authMocks);

import { withPermissionApi } from "@/backend/shared/transport/authenticated-api";
import { apiSuccessResponse } from "@/backend/shared/transport/api-handler";
import type { AuthenticatedUser } from "@/backend/modules/access-control/application/auth-service";

const user: AuthenticatedUser = {
  id: "usr_public",
  name: "Staff",
  role: { id: "role_public", name: "Sales" },
  assignedStores: [],
  permissions: ["orders.view"],
  mustChangePassword: false,
};

beforeEach(() => vi.clearAllMocks());

describe("protected API wrapper", () => {
  it("rejects a missing session before invoking the route", async () => {
    authMocks.getSessionUser.mockResolvedValue(null);
    const route = vi.fn(async (_request: Request, context: { user: AuthenticatedUser; requestId: string }) =>
      apiSuccessResponse({ id: context.user.id }, context.requestId));
    const protectedRoute = withPermissionApi("orders.view", route);

    const response = await protectedRoute(new Request("https://app.example.test/api/v1/orders"));
    expect(response.status).toBe(401);
    expect(route).not.toHaveBeenCalled();
  });

  it("requires forced-password users to update credentials before protected actions", async () => {
    authMocks.getSessionUser.mockResolvedValue({ ...user, mustChangePassword: true });
    const route = vi.fn(async () => new Response("ok"));
    const response = await withPermissionApi("orders.view", route)(new Request("https://app.example.test/api/v1/orders", {
      headers: { cookie: "bms_session=session-token" },
    }));
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "PASSWORD_CHANGE_REQUIRED" } });
    expect(route).not.toHaveBeenCalled();
  });

  it("enforces permissions and passes authenticated context to the handler", async () => {
    authMocks.getSessionUser.mockResolvedValue(user);
    const route = vi.fn(async (_request: Request, context: { user: AuthenticatedUser; requestId: string }) =>
      apiSuccessResponse({ userId: context.user.id }, context.requestId));

    const denied = await withPermissionApi("orders.cancel", route)(new Request("https://app.example.test/api/v1/orders", {
      headers: { cookie: "bms_session=session-token" },
    }));
    expect(denied.status).toBe(403);
    expect(route).not.toHaveBeenCalled();

    const allowed = await withPermissionApi("orders.view", route)(new Request("https://app.example.test/api/v1/orders", {
      headers: { cookie: "bms_session=session-token" },
    }));
    expect(allowed.status).toBe(200);
    await expect(allowed.json()).resolves.toMatchObject({ data: { userId: "usr_public" } });
    expect(route).toHaveBeenCalledOnce();
  });
});
