import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { audit, deviceStatus, hash, lockEmployee, passwordHash, randomToken, verifyPassword } from '@/lib/security';
import { loginIdentifier } from '@/lib/loginIdentifier';
const identifier = z.string().trim().min(1);
const schema = z.object({
  username: identifier.optional(), userId: identifier.optional(),
  password: z.string().min(1), fingerprint: z.string().min(8),
  deviceName: z.string().optional(), browser: z.string().optional(), os: z.string().optional(),
}).refine(body => Boolean(body.username) !== Boolean(body.userId));
export async function POST(req:Request){
 try{
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({success:false,
    message: parsed.error.issues.some(issue => issue.path[0] === 'fingerprint')
      ? 'Device identification failed. Allow browser storage and retry.'
      : 'Enter your username or User ID and password.'}, {status:400});
  const body = parsed.data;
  const input = body.username ?? body.userId!;
  const matches = await db.user.findMany({
    where: loginIdentifier(input), take: 2,
    select: {id:true,userId:true,username:true,fullName:true,role:true,status:true,
      passwordHash:true,legacySalt:true,mustChangePassword:true,monthlyTarget:true},
  });
  // Never pick the first account when a username collides with another employee's ID.
  const user = matches.length === 1 ? matches[0] : undefined;
  if(!user || ![user.username,user.userId].some(key => key.toLowerCase() === input.toLowerCase()) ||
     user.status!=='Active' || !(await verifyPassword(body.password,user.passwordHash,user.legacySalt))){
   if(user) await audit(user,'LOGIN_FAILED','Failed','Invalid credentials or disabled account');
   return NextResponse.json({success:false,message:'Sign-in failed. Check your username or User ID and password. If the problem continues, ask your administrator to check account status.'},{status:401});
  }
  const upgrade = user.passwordHash.startsWith('$2') ? null : await passwordHash(body.password);
  const fingerprintHash = hash(body.fingerprint);
  const token = randomToken();
  const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000);
  const status = await db.$transaction(async tx => {
    await lockEmployee(tx, user.id);
    const current = await tx.user.findUnique({ where: { id: user.id },
      select: { status: true, role: true, passwordHash: true, mustChangePassword: true } });
    if (!current || current.status !== 'Active' || current.role !== user.role ||
        current.passwordHash !== user.passwordHash || current.mustChangePassword !== user.mustChangePassword) {
      return 'Changed';
    }
    const existing = await deviceStatus(tx, user.id, fingerprintHash);
    if (!existing) {
      const deviceId = 'DEV-' + randomToken().slice(0, 24);
      await tx.device.create({ data: {
        deviceId, userId: user.id, fingerprintHash, status: 'Pending',
        name: body.deviceName || 'Web Browser', browser: body.browser, os: body.os,
      } });
      await audit(user, 'DEVICE_REQUEST', 'Pending', deviceId, tx);
      return 'Pending';
    }
    if (existing !== 'Approved') return existing;
    await tx.session.create({ data: { tokenHash: hash(token), userId: user.id, fingerprintHash, expiresAt }, select: { id: true } });
    await tx.user.update({ where: { id: user.id }, data: {
      lastLogin: new Date(), ...(upgrade && { passwordHash: upgrade, legacySalt: null }),
    }, select: { id: true } });
    await audit(user, 'LOGIN', 'Success', 'User logged in', tx);
    return 'Approved';
  }, { isolationLevel: 'ReadCommitted' });
  if (status !== 'Approved') {
    const pendingDevice = status === 'Pending';
    const message = pendingDevice ? 'Device approval pending. Ask your Super Admin to review Device Approvals, then sign in again.'
      : status === 'Rejected' || status === 'Revoked' ? 'Device access was ' + status.toLowerCase() + '. Contact your Super Admin.'
      : 'Device access could not be verified. Contact your Super Admin.';
    return NextResponse.json({ success: false, pendingDevice, message }, { status: 403 });
  }
  const res=NextResponse.json({success:true,mustChangePassword:user.mustChangePassword,user:{userId:user.userId,username:user.username,fullName:user.fullName,role:user.role,monthlyTarget:Number(user.monthlyTarget)}});
  res.cookies.set('atcrm_session',token,{httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'lax',path:'/',expires:expiresAt}); return res;
 }catch{return NextResponse.json({success:false,message:'Sign-in is temporarily unavailable. Please retry.'},{status:503});}
}
