import { salesRequest } from '@/lib/salesperson/access';
import { salesPost } from '@/lib/salesperson/writes';
import { viewer } from '@/lib/workspace/contracts';
import { ledgerRead } from '@/lib/workspace/wholesalers';

type Context = { params: Promise<{account?:string[]}> };

export async function GET(req: Request, context: Context) {
  const parts = (await context.params).account ?? [];
  if (parts.length>1) return new Response(null,{status:404});
  return ledgerRead(req,parts[0],read=>salesRequest(req,actor=>
    read(viewer.parse(actor), async()=>({})),true));
}

export async function POST(req: Request, context: Context) {
  if ((await context.params).account?.length) return new Response(null,{status:404});
  return salesPost(req,true);
}
