import { beforeEach,describe,expect,it,vi } from "vitest";
const mocks=vi.hoisted(()=>({getSessionUser:vi.fn(),createOrder:vi.fn(),OrderCommandError:class OrderCommandError extends Error{constructor(readonly reason:string,readonly details?:unknown){super(reason);}}}));
vi.mock("@/backend/modules/access-control/application/auth-service",()=>({getSessionUser:mocks.getSessionUser}));
vi.mock("@/backend/modules/orders/application/order-service",()=>({createOrder:mocks.createOrder,OrderCommandError:mocks.OrderCommandError}));
import { POST } from "@/app/api/v1/orders/route";
const storeId="01JGFJJZ00A1B2C3D4E5F6G7H8",variantId="01JGFJJZ00A1B2C3D4E5F6G7H9";
beforeEach(()=>{vi.clearAllMocks();mocks.getSessionUser.mockResolvedValue({id:"usr_admin",name:"Admin",role:{id:"role_admin",name:"Administrator"},assignedStores:[],permissions:["orders.create","orders.edit_price"],mustChangePassword:false});});
describe("order create route",()=>{
 it("requires an idempotency key before creating orders",async()=>{const response=await POST(new Request("https://app.example.test/api/v1/orders",{method:"POST",headers:{origin:"https://app.example.test","content-type":"application/json",cookie:"bms_session=session"},body:JSON.stringify({})}));expect(response.status).toBe(400);expect(mocks.createOrder).not.toHaveBeenCalled();});
 it("validates and dispatches order input through the service",async()=>{const payload={channel:"in_store",orderDate:"2026-12-08T12:30:00+06:00",storeId,lines:[{variantId,quantity:1}]};mocks.createOrder.mockResolvedValue({data:{id:"order_1",internalStatus:"delivered"},status:201,replayed:false});const response=await POST(new Request("https://app.example.test/api/v1/orders",{method:"POST",headers:{origin:"https://app.example.test","content-type":"application/json","idempotency-key":"order-create-001",cookie:"bms_session=session"},body:JSON.stringify(payload)}));expect(response.status).toBe(201);expect(mocks.createOrder).toHaveBeenCalledWith(payload,"usr_admin","order-create-001",true);});
});
