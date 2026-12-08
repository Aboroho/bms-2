import 'dotenv/config';
import { hash } from 'bcryptjs';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { PrismaClient } from '../src/generated/prisma/client';

const permissions = [
  'products.view', 'products.create', 'products.edit', 'products.archive', 'products.restore', 'products.delete', 'costs.view',
  'inventory.view', 'inventory.adjust', 'inventory.override', 'transfers.view', 'transfers.create', 'transfers.receive',
  'purchases.view', 'purchases.create', 'purchases.edit', 'purchases.cancel', 'purchases.receive', 'purchases.receive_over',
  'suppliers.view', 'suppliers.manage', 'customers.view', 'customers.create', 'customers.edit', 'customers.archive', 'customers.restore', 'customers.delete',
  'orders.view', 'orders.create', 'orders.edit', 'orders.edit_price', 'orders.confirm', 'orders.hold', 'orders.cancel', 'orders.courier', 'orders.dispatch', 'orders.line_status', 'orders.status_override', 'orders.edit_after_dispatch', 'orders.stock_override',
  'returns.manage', 'returns.inspect', 'exchanges.manage', 'exchanges.goods_receipt_override', 'refunds.record', 'refunds.manage', 'refunds.override',
  'payments.view', 'payments.sync', 'payments.create', 'payments.match', 'reports.view', 'reports.export', 'reports.profit',
  'users.manage', 'roles.manage', 'employees.manage', 'catalog_settings.manage', 'settings.manage', 'activity.view',
];

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is required');
  const parsed = new URL(url);
  const adapter = new PrismaMariaDb({ host: parsed.hostname, port: Number(parsed.port || 3306), user: decodeURIComponent(parsed.username), password: decodeURIComponent(parsed.password), database: decodeURIComponent(parsed.pathname.slice(1)), connectionLimit: 2, timezone: '+00:00' });
  const db = new PrismaClient({ adapter });
  try {
    await db.businessSettings.upsert({ where: { id: 1 }, update: {}, create: {} });
    const returnReasons = [
      ['wrong_size', 'Wrong size'], ['wrong_item', 'Wrong item received'], ['quality_issue', 'Product quality issue'], ['courier_return', 'Returned by courier'], ['other', 'Other'],
    ] as const;
    for (const [index, [code, label]] of returnReasons.entries()) await db.settingOption.upsert({ where: { settingGroup_code: { settingGroup: 'return_reasons', code } }, update: { label, sortOrder: index }, create: { settingGroup: 'return_reasons', code, label, sortOrder: index } });
    const refundOptions = [
      ...([['cash', 'Cash'], ['bkash', 'bKash'], ['nagad', 'Nagad'], ['bank_transfer', 'Bank transfer'], ['other', 'Other']] as const).map(([code, label], index) => ({ group: 'refund_methods', code, label, index })),
      ...([['returned_item', 'Returned item'], ['price_adjustment', 'Price adjustment'], ['exchange_settlement', 'Exchange settlement'], ['other', 'Other']] as const).map(([code, label], index) => ({ group: 'refund_reasons', code, label, index })),
    ];
    for (const option of refundOptions) await db.settingOption.upsert({ where: { settingGroup_code: { settingGroup: option.group, code: option.code } }, update: { label: option.label, sortOrder: option.index }, create: { settingGroup: option.group, code: option.code, label: option.label, sortOrder: option.index } });
    for (const key of permissions) await db.permission.upsert({ where: { key }, update: {}, create: { key, label: key.replaceAll('.', ' ').replaceAll('_', ' ') } });
    const role = await db.role.upsert({ where: { name: 'Administrator' }, update: { isSystem: true }, create: { name: 'Administrator', description: 'Full system access', isSystem: true } });
    for (const permission of await db.permission.findMany()) await db.rolePermission.upsert({ where: { roleId_permissionId: { roleId: role.id, permissionId: permission.id } }, update: {}, create: { roleId: role.id, permissionId: permission.id } });
    const store = await db.store.upsert({ where: { code: 'MAIN' }, update: {}, create: { name: 'Main Store', code: 'MAIN' } });
    const username = process.env.BOOTSTRAP_ADMIN_USERNAME;
    const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;
    if (username && password) {
      if (password.length < 12) throw new Error('Bootstrap administrator password must be at least 12 characters.');
      const passwordHash = await hash(password, 12);
      const existingUser = await db.user.findUnique({ where: { username } });
      const user = existingUser ?? await db.user.create({ data: { username, name: 'Administrator', passwordHash, roleId: role.id } });
      await db.userStore.upsert({ where: { userId_storeId: { userId: user.id, storeId: store.id } }, update: { isPrimary: true }, create: { userId: user.id, storeId: store.id, isPrimary: true } });
      console.info(`Administrator account ${username} is ready.`);
    } else {
      console.info('Default settings and role seeded. Set bootstrap admin environment variables to create the first administrator.');
    }
  } finally { await db.$disconnect(); }
}

main().catch((error) => { console.error(error); process.exit(1); });
