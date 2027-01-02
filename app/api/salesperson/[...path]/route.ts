import { salesGet } from '@/lib/salesperson/reads';
import { salesPost } from '@/lib/salesperson/writes';

type Context = { params: Promise<{path:string[]}> };
export async function GET(req: Request, context: Context) {
  return salesGet(req,(await context.params).path);
}
export async function POST(req: Request, context: Context) {
  const {path} = await context.params;
  if (path.length !== 1 || path[0] !== 'records') return new Response(null,{status:404});
  return salesPost(req);
}
