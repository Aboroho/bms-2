import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSessionUser: vi.fn(),
  listBrands: vi.fn(),
  createBrand: vi.fn(),
  getBrandDetail: vi.fn(),
  updateBrand: vi.fn(),
  deleteBrand: vi.fn(),
  listCategoryTree: vi.fn(),
  createCategory: vi.fn(),
  updateCategory: vi.fn(),
  deleteCategory: vi.fn(),
  BrandCommandError: class BrandCommandError extends Error { constructor(readonly reason: string) { super(reason); } },
  CategoryCommandError: class CategoryCommandError extends Error { constructor(readonly reason: string) { super(reason); } },
}));
vi.mock("@/backend/modules/access-control/application/auth-service", () => ({ getSessionUser: mocks.getSessionUser }));
vi.mock("@/backend/modules/catalog/application/brand-service", () => ({
  listBrands: mocks.listBrands, createBrand: mocks.createBrand, getBrandDetail: mocks.getBrandDetail,
  updateBrand: mocks.updateBrand, deleteBrand: mocks.deleteBrand, BrandCommandError: mocks.BrandCommandError,
}));
vi.mock("@/backend/modules/catalog/application/category-service", () => ({
  listCategoryTree: mocks.listCategoryTree, createCategory: mocks.createCategory,
  updateCategory: mocks.updateCategory, deleteCategory: mocks.deleteCategory,
  CategoryCommandError: mocks.CategoryCommandError,
}));

import { GET as getBrands, POST as createBrand } from "@/app/api/v1/catalog/brands/route";
import { POST as createCategory } from "@/app/api/v1/catalog/categories/route";
import { PATCH as updateCategory } from "@/app/api/v1/catalog/categories/[categoryId]/route";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getSessionUser.mockResolvedValue({
    id: "usr_admin", name: "Admin", role: { id: "role_admin", name: "Administrator" },
    assignedStores: [], permissions: ["catalog_settings.manage"], mustChangePassword: false,
  });
});

describe("catalog settings APIs", () => {
  it("filters brand records using supported status values", async () => {
    mocks.listBrands.mockResolvedValue([{ id: "brand_01", name: "Example", status: "active" }]);
    const response = await getBrands(new Request("https://app.example.test/api/v1/catalog/brands?status=active", {
      headers: { cookie: "bms_session=session" },
    }));
    expect(response.status).toBe(200);
    expect(mocks.listBrands).toHaveBeenCalledWith({ status: "active", search: undefined });
  });

  it("requires idempotency for brand and category creation", async () => {
    const brandResponse = await createBrand(new Request("https://app.example.test/api/v1/catalog/brands", {
      method: "POST", headers: { origin: "https://app.example.test", "content-type": "application/json", cookie: "bms_session=session" },
      body: JSON.stringify({ name: "Example" }),
    }));
    const categoryResponse = await createCategory(new Request("https://app.example.test/api/v1/catalog/categories", {
      method: "POST", headers: { origin: "https://app.example.test", "content-type": "application/json", cookie: "bms_session=session" },
      body: JSON.stringify({ name: "Shoes" }),
    }));
    expect(brandResponse.status).toBe(400);
    expect(categoryResponse.status).toBe(400);
    expect(mocks.createBrand).not.toHaveBeenCalled();
    expect(mocks.createCategory).not.toHaveBeenCalled();
  });

  it("translates category cycle checks to a validation conflict", async () => {
    mocks.updateCategory.mockRejectedValue(new mocks.CategoryCommandError("CATEGORY_CYCLE"));
    const response = await updateCategory(new Request("https://app.example.test/api/v1/catalog/categories/12345678901234567890123456", {
      method: "PATCH", headers: { origin: "https://app.example.test", "content-type": "application/json", "idempotency-key": "category-update-001", cookie: "bms_session=session" },
      body: JSON.stringify({ version: 1, name: "Shoes", parentId: null, status: "active" }),
    }));
    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "CATEGORY_CYCLE" } });
  });
});
