import "server-only";
import { getDatabase } from "@/backend/shared/infrastructure/database";
import type { AuthenticatedUser } from "@/backend/modules/access-control/application/auth-service";

export async function listVisibleStores(user: AuthenticatedUser) {
  const assignedStoreIds = user.assignedStores.map(({ id }) => id);
  const stores = await getDatabase().store.findMany({
    where: {
      status: "active",
      ...(user.role.name === "Administrator" ? {} : { publicId: { in: assignedStoreIds } }),
    },
    orderBy: { name: "asc" },
    select: {
      publicId: true,
      name: true,
      code: true,
      type: true,
      address: true,
      phone: true,
      status: true,
      version: true,
    },
  });
  return stores.map(({ publicId, ...store }) => ({ id: publicId, ...store }));
}
