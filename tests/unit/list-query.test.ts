import { describe, expect, it } from "vitest";
import { parseListQuery } from "@/backend/shared/transport/list-query";
import { parseUserListQuery } from "@/backend/shared/transport/user-list-query";

describe("validated list queries", () => {
  it("applies pagination defaults and accepts only supported page sizes", () => {
    expect(parseListQuery(new Request("https://app.example.test/api/v1/admin/roles"), ["name", "createdAt"]))
      .toEqual({ page: 1, perPage: 25, sort: "name", direction: "desc" });
    expect(parseListQuery(new Request("https://app.example.test/api/v1/admin/roles?page=2&perPage=100&sort=createdAt&direction=asc&search=shoe"), ["name", "createdAt"]))
      .toEqual({ page: 2, perPage: 100, sort: "createdAt", direction: "asc", search: "shoe" });
  });

  it("rejects out-of-range, unapproved sort, and malformed parameters", () => {
    for (const query of ["?page=0", "?perPage=5", "?sort=passwordHash", "?direction=sideways"]) {
      expect(() => parseListQuery(new Request(`https://app.example.test/api/v1/admin/roles${query}`), ["name", "createdAt"]))
        .toThrowError(expect.objectContaining({ status: 400, code: "INVALID_QUERY" }));
    }
  });

  it("validates user filters and rejects internal-length or unknown identifiers", () => {
    expect(parseUserListQuery(new Request("https://app.example.test/api/v1/admin/users?status=active&roleId=01234567890123456789012345&storeId=01234567890123456789012345")))
      .toMatchObject({ status: "active", rolePublicId: "01234567890123456789012345", storePublicId: "01234567890123456789012345" });
    expect(() => parseUserListQuery(new Request("https://app.example.test/api/v1/admin/users?status=deleted")))
      .toThrowError(expect.objectContaining({ status: 400, code: "INVALID_QUERY" }));
  });
});
