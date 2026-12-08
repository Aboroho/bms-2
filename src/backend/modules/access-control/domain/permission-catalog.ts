export interface PermissionDefinition {
  code: string;
  module: string;
  description: string;
}

const permissionGroups: Record<string, { label: string; codes: string[] }> = {
  products: { label: "Products", codes: ["view", "create", "edit", "archive", "restore", "delete"] },
  costs: { label: "Costs", codes: ["view"] },
  catalog_settings: { label: "Catalog settings", codes: ["manage"] },
  inventory: { label: "Inventory", codes: ["view", "adjust", "override"] },
  transfers: { label: "Transfers", codes: ["view", "create", "receive"] },
  purchases: { label: "Purchases", codes: ["view", "create", "edit", "cancel", "receive", "receive_over"] },
  suppliers: { label: "Suppliers", codes: ["view", "manage"] },
  customers: { label: "Customers", codes: ["view", "create", "edit", "archive", "restore", "delete"] },
  orders: {
    label: "Orders",
    codes: ["view", "create", "edit", "edit_price", "confirm", "hold", "cancel", "courier", "dispatch", "line_status", "status_override", "edit_after_dispatch", "stock_override"],
  },
  returns: { label: "Returns", codes: ["manage", "inspect"] },
  exchanges: { label: "Exchanges", codes: ["manage", "goods_receipt_override"] },
  refunds: { label: "Refunds", codes: ["record", "manage", "override"] },
  payments: { label: "Payments", codes: ["view", "sync", "create", "match"] },
  reports: { label: "Reports", codes: ["view", "export", "profit"] },
  users: { label: "Administration", codes: ["manage"] },
  roles: { label: "Administration", codes: ["manage"] },
  employees: { label: "Administration", codes: ["manage"] },
  settings: { label: "Administration", codes: ["manage"] },
  activity: { label: "Administration", codes: ["view"] },
};

/** Exact permission keys from the UI specification's Appendix A. */
export const PERMISSION_CATALOG: PermissionDefinition[] = Object.entries(permissionGroups)
  .flatMap(([prefix, group]) => group.codes.map((action) => {
    const code = `${prefix}.${action}`;
    const label = action.replaceAll("_", " ");
    return {
      code,
      module: group.label,
      description: `Allows ${label} access in ${group.label.toLowerCase()}.`,
    };
  }));

export const ADMIN_ONLY_BY_DEFAULT = new Set([
  "inventory.override",
  "purchases.receive_over",
  "orders.status_override",
  "orders.edit_after_dispatch",
  "orders.stock_override",
  "exchanges.goods_receipt_override",
  "refunds.override",
  "customers.restore",
]);
