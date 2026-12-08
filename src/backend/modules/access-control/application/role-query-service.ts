import "server-only";
import { getDatabase } from "@/backend/shared/infrastructure/database";
import type { ListQuery } from "@/backend/shared/transport/list-query";

export async function listPermissions() {
  const permissions = await getDatabase().permission.findMany({
    orderBy: [{ module: "asc" }, { code: "asc" }],
    select: { code: true, module: true, description: true },
  });
  return permissions;
}

export async function getRoleDetail(rolePublicId: string) {
  const role = await getDatabase().role.findUnique({
    where: { publicId: rolePublicId },
    include: {
      permissions: { include: { permission: { select: { code: true } } } },
      _count: { select: { users: true } },
    },
  });
  if (!role) return null;
  return {
    id: role.publicId,
    name: role.name,
    description: role.description,
    isSystem: role.isSystem,
    userCount: role._count.users,
    permissionCodes: role.permissions.map(({ permission }) => permission.code).sort(),
    version: role.version,
  };
}

export async function listRoles(query: ListQuery) {
  const db = getDatabase();
  const where = query.search
    ? { OR: [
      { name: { contains: query.search } },
      { code: { contains: query.search } },
      { description: { contains: query.search } },
    ] }
    : {};
  const skip = (query.page - 1) * query.perPage;
  const [roles, totalItems] = await db.$transaction([
    db.role.findMany({
      where,
      orderBy: { [query.sort]: query.direction },
      skip,
      take: query.perPage,
      include: { _count: { select: { users: true } } },
    }),
    db.role.count({ where }),
  ]);

  return {
    data: roles.map((role) => ({
      id: role.publicId,
      name: role.name,
      description: role.description,
      isSystem: role.isSystem,
      userCount: role._count.users,
      version: role.version,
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
