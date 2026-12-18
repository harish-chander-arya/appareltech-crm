import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { audit, hash, passwordHash, randomToken, verifyPassword } from '@/lib/security';
const schema=z.object({username:z.string().min(1),password:z.string().min(1),fingerprint:z.string().min(8),deviceName:z.string().optional(),browser:z.string().optional(),os:z.string().optional()});
export async function POST(req:Request){
 try{
  const body=schema.parse(await req.json());
  const user=await db.user.findFirst({where:{username:{equals:body.username,mode:'insensitive'}}});
  if(!user || user.status!=='Active' || !(await verifyPassword(body.password,user.passwordHash,user.legacySalt))){
   if(user) await audit(user,'LOGIN_FAILED','Failed','Invalid credentials or disabled account');
   return NextResponse.json({success:false,message:'Invalid username or password.'},{status:401});
  }
  if(!user.passwordHash.startsWith('$2')) await db.user.update({where:{id:user.id},data:{passwordHash:await passwordHash(body.password),legacySalt:null}});
  const device=await db.device.findFirst({where:{userId:user.id,fingerprintHash:hash(body.fingerprint)}});
  if(!device){
   const priorApproval=user.role==='Super Admin'?null:await db.device.findFirst({where:{userId:user.id,status:'Approved'},select:{id:true}});
   const status=user.role==='Super Admin'||priorApproval?'Approved':'Pending';
   const n=await db.device.count();
   await db.device.create({data:{deviceId:`DEV-${String(n+1).padStart(4,'0')}`,userId:user.id,fingerprintHash:hash(body.fingerprint),name:body.deviceName||'Web Browser',browser:body.browser,os:body.os,status,approvedAt:status==='Approved'?new Date():null,approvedBy:status==='Approved'?(user.role==='Super Admin'?'AUTO (Super Admin)':'AUTO (Prior employee approval)'):null}});
   await audit(user,'DEVICE_REQUEST',status,'New device login attempt');
   if(status!=='Approved') return NextResponse.json({success:false,pendingDevice:true,message:'New device detected. Your login request has been sent to the Super Admin.'},{status:403});
  } else if(device.status!=='Approved') return NextResponse.json({success:false,pendingDevice:true,message:`Device access was ${device.status}. Contact Super Admin.`},{status:403});
  const token=randomToken(); const expiresAt=new Date(Date.now()+12*60*60*1000);
  await db.session.create({data:{tokenHash:hash(token),userId:user.id,fingerprintHash:hash(body.fingerprint),expiresAt}});
  await db.user.update({where:{id:user.id},data:{lastLogin:new Date()}});
  await audit(user,'LOGIN','Success','User logged in');
  const res=NextResponse.json({success:true,mustChangePassword:user.mustChangePassword,user:{userId:user.userId,username:user.username,fullName:user.fullName,role:user.role,monthlyTarget:Number(user.monthlyTarget)}});
  res.cookies.set('atcrm_session',token,{httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'lax',path:'/',expires:expiresAt}); return res;
 }catch(e){return NextResponse.json({success:false,message:'Unable to sign in.'},{status:400});}
}
