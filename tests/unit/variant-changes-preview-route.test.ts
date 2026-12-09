import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks=vi.hoisted(()=>({getSessionUser:vi.fn(),previewVariantChanges:vi.fn(),ProductCommandError:class ProductCommandError extends Error{constructor(readonly reason:string){super(reason);}}}));
vi.mock("@/backend/modules/access-control/application/auth-service",()=>({getSessionUser:mocks.getSessionUser}));
vi.mock("@/backend/modules/catalog/application/product-service",()=>({previewVariantChanges:mocks.previewVariantChanges,ProductCommandError:mocks.ProductCommandError}));
import { POST } from "@/app/api/v1/catalog/products/[productId]/variant-changes/preview/route";
const id="01JGFJJZ00A1B2C3D4E5F6G7H8";
beforeEach(()=>{vi.clearAllMocks();mocks.getSessionUser.mockResolvedValue({id:"usr_admin",name:"Admin",role:{id:"role_admin",name:"Administrator"},assignedStores:[],permissions:["products.edit"],mustChangePassword:false});});
describe("variant change preview",()=>{
 it("requires same-origin confirmation-style request and returns a proposal",async()=>{mocks.previewVariantChanges.mockResolvedValue({productId:id,version:3,kept:[],new:[],removed:[],deactivated:[],summary:{kept:0,new:0,removed:0,deactivated:0}});const response=await POST(new Request(`https://app.example.test/api/v1/catalog/products/${id}/variant-changes/preview`,{method:"POST",headers:{origin:"https://app.example.test","content-type":"application/json",cookie:"bms_session=session"},body:JSON.stringify({version:3,attributes:[]})}));expect(response.status).toBe(200);expect(mocks.previewVariantChanges).toHaveBeenCalledWith(id,{version:3,attributes:[]});});
 it("rejects a malformed preview before calling the service",async()=>{const response=await POST(new Request(`https://app.example.test/api/v1/catalog/products/${id}/variant-changes/preview`,{method:"POST",headers:{origin:"https://app.example.test","content-type":"application/json",cookie:"bms_session=session"},body:JSON.stringify({version:0,attributes:[]})}));expect(response.status).toBe(422);expect(mocks.previewVariantChanges).not.toHaveBeenCalled();});
});
