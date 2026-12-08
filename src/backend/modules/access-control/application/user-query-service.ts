import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { getDatabase } from "@/backend/shared/infrastructure/database";
import type { ListQuery } from "@/backend/shared/transport/list-query";

export interface UserListQuery extends ListQuery {
  status?: "active" | "inactive";
  rolePublicId?: string;
  storePublicId?: string;
}

export async function getUserDetail(userPublicId: string) {
  const user = await getDatabase().user.findUnique({
    where: { publicId: userPublicId },
    select: {
      publicId: true,
      name: true,
      username: true,
      email: true,
      phone: true,
      status: true,
      mustChangePassword: true,
      lastLoginAt: true,
      version: true,
      primaryStore: { select: { publicId: true } },
      employee: { select: { publicId: true } },
      role: { select: { publicId: true, name: true } },
      storeAssignments: { select: { isPrimary: true, store: { select: { id: true, publicId: true, name: true } } } },
    },
  });
  if (!user) return null;
  return {
    id: user.publicId,
    name: user.name,
    username: user.username,
    email: user.email,
    phone: user.phone,
    role: { id: user.role.publicId, name: user.role.name },
    assignedStores: user.storeAssignments.map(({ isPrimary, store }) => ({
      id: store.publicId,
      name: store.name,
      isPrimary: isPrimary || user.primaryStore?.publicId === store.publicId,
    })),
    primaryStoreId: user.primaryStore?.publicId ?? null,
    employeeId: user.employee?.publicId ?? null,
    status: user.status,
    mustChangePassword: user.mustChangePassword,
    lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
    version: user.version,
  };
}

export async function listUsers(query: UserListQuery) {
  const where: Prisma.UserWhereInput = {
    ...(query.status ? { status: query.status } : {}),
    ...(query.rolePublicId ? { role: { publicId: query.rolePublicId } } : {}),
    ...(query.storePublicId ? { storeAssignments: { some: { store: { publicId: query.storePublicId } } } } : {}),
    ...(query.search ? { OR: [
      { name: { contains: query.search } },
      { username: { contains: query.search } },
      { email: { contains: query.search } },
      { phone: { contains: query.search } },
    ] } : {}),
  };
  const db = getDatabase();
  const skip = (query.page - 1) * query.perPage;
  const orderBy: Prisma.UserOrderByWithRelationInput = { [query.sort]: query.direction };
  const [users, totalItems] = await db.$transaction([
    db.user.findMany({
      where,
      orderBy,
      skip,
      take: query.perPage,
      select: {
        publicId: true,
        name: true,
        username: true,
        email: true,
        phone: true,
        status: true,
        lastLoginAt: true,
        version: true,
        primaryStoreId: true,
        role: { select: { publicId: true, name: true } },
        storeAssignments: { select: { isPrimary: true, store: { select: { id: true, publicId: true, name: true } } } },
      },
    }),
    db.user.count({ where }),
  ]);

  return {
    data: users.map((user) => ({
      id: user.publicId,
      name: user.name,
      username: user.username,
      email: user.email,
      phone: user.phone,
      role: { id: user.role.publicId, name: user.role.name },
      assignedStores: user.storeAssignments.map(({ store, isPrimary }) => ({
        id: store.publicId,
        name: store.name,
        isPrimary: isPrimary || user.primaryStoreId === store.id,
      })),
      status: user.status,
      lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
      version: user.version,
    })),
    meta: {
      page: query.page,
      perPage: query.perPage,
      totalItems,
      totalPages: Math.ceil(totalItems / query.perPage),
      sort: query.sort,
      direction: query.direction,
    },
  };
}
