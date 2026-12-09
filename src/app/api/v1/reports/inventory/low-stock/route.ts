import { GET as getCurrentStock } from '../current-stock/route';

export async function GET(request: Request) {
  const url = new URL(request.url); url.searchParams.set('lowOnly', 'true');
  return getCurrentStock(new Request(url, { headers: request.headers, method: 'GET' }));
}
