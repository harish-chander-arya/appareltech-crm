import { Prisma } from '@prisma/client';
import { currentUser } from '@/lib/security';
import { active } from '@/lib/ownership/policy';
import { configuredOwnership } from '@/lib/ownership/workflow';

const reply = (body: object, status=200) => Response.json(body, {status,
  headers:{'Cache-Control':'private, no-store',Vary:'Cookie'}});
const denied = () => reply({message:'Access restricted.'},403);

async function handle(req:Request, write:boolean) {
  try {
    const user = await currentUser();
    if (!user) return reply({message:'Sign in again.'},401);
    if (!active(user) || !['Manager','Super Admin'].includes(user.role)) return denied();
    const url = new URL(req.url);
    const page = Number(url.searchParams.get('page') ?? '0');
    if (!Number.isSafeInteger(page) || page < 0 || page > 100000) return reply({message:'Invalid page.'},400);
    let body;
    if (write) {
      if (req.headers.get('origin') !== url.origin ||
        req.headers.get('content-type')?.split(';')[0] !== 'application/json') return denied();
      body = await req.json().catch(()=>null);
      const actions = user.role === 'Manager' ? ['propose'] : ['approve','reject'];
      if (!actions.includes(body?.action)) return denied();
    }
    const service = configuredOwnership();
    if (!service) return reply({code:'OWNERSHIP_OFFLINE',
      message:'Ownership approvals are disabled pending database setup and verification.'},503);
    if (write) return reply(await service.execute(body));
    const data = await service.read(user,page,url.searchParams.get('pending') === '1');
    const fresh = await currentUser();
    if (!fresh || !active(fresh) || fresh.id !== user.id || fresh.role !== user.role) return denied();
    return reply({...data,viewerId:user.userId,viewerRole:user.role});
  } catch (e) {
    if (e instanceof Error && e.message === 'FORBIDDEN') return denied();
    if (e instanceof Error && e.message === 'OWNERSHIP_DENIED_OR_STALE')
      return reply({code:'OWNERSHIP_STALE_OR_DENIED',message:'Authority changed or the request is stale. Refresh before retrying.'},409);
    const databaseUnavailable = e instanceof Prisma.PrismaClientInitializationError ||
      e instanceof Prisma.PrismaClientKnownRequestError && ['P2021','P2022'].includes(e.code);
    if (databaseUnavailable) return reply({code:'OWNERSHIP_OFFLINE',
      message:'Ownership storage is unavailable. No approval was confirmed.'},503);
    return reply({code:write ? 'OWNERSHIP_DECISION_UNCONFIRMED' : 'OWNERSHIP_READ_FAILED',
      message:write ? 'The decision could not be confirmed. Refresh the ownership history before retrying.' :
        'Ownership requests could not be loaded.'},write ? 503 : 500);
  }
}

export const GET = (req:Request) => handle(req,false);
export const POST = (req:Request) => handle(req,true);
