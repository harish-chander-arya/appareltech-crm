import { z } from 'zod';
import { stages } from '../workspace/contracts';

const field = (max: number) => z.string().trim().max(max).refine(v => !v.includes('\0'), 'Invalid character');
const optional = (max = 200) => field(max).optional();
const required = (max: number) => field(max).refine(Boolean, 'Required');
const date = z.union([z.literal(''),z.string().date()]).optional().transform(s => s ? new Date(s+'T00:00:00Z') : null);
// Numeric(14,2). Reject rounding, exponents, signs and casts from null/booleans.
const amount = z.string().trim().regex(/^\d{1,12}(?:\.\d{1,2})?$/, 'Use up to 12 digits and two decimal places');
const zero = z.union([amount,z.literal('')]).optional().transform(v=>v || '0');
const contact = {customerName:required(200),mobile:optional(30)};
const item = {category:optional(),product:optional(1000),remarks:optional(4000)};
const id = required(256);
const lead = z.object({...contact,...item,source:optional(),stage:z.enum(stages),temperature:required(50),
  estValue:zero,dateReceived:date,nextFollowUp:date,conversionStatus:optional()}).strict();
const task = z.object({...contact,date,time:optional(50),method:optional(),outcome:optional(1000),nextDate:date,
  nextAction:optional(1000),feedback:optional(4000),status:required(100),sourceLeadId:id.optional()}).strict();
const order = z.object({...contact,...item,date,qty:zero,orderValue:amount,amountPaid:zero,paymentStatus:optional(),
  orderStatus:optional(),customerId:id.optional()}).strict();
const account = z.object({name:field(120).refine(s=>s.length>=2,'Use at least two characters'),
  mobile:optional(30),address:optional(500),notes:optional(2000)}).strict();
const postingAmount = amount.refine(value => /[1-9]/.test(value) && !/^999999999999\.\d*[1-9]/.test(value),
  'Enter an amount between ₹0.01 and ₹999999999999');
const businessDay = z.string().date().refine(value => !value.startsWith('0000-'),'Enter a valid date');
const dispatch = z.object({
  dispatchDate:businessDay, invoiceNumber:optional(100), description:required(1000),
  totalAmount:postingAmount, notes:optional(2000),
}).strict();
const receipt = z.object({
  paymentDate:businessDay, amount:postingAmount, paymentMode:optional(50),
  reference:optional(150), notes:optional(2000),
}).strict();
const intent = {key:z.string().uuid()};
const target = {...intent,wholesalerId:id,version:z.string().datetime()};
const editable = {...intent,id:id.optional()};

export const commandSchema = z.discriminatedUnion('type',[
  z.object({...editable,type:z.literal('lead'),data:lead}).strict(),
  z.object({...editable,type:z.literal('followUp'),data:task}).strict(),
  z.object({...editable,type:z.literal('transaction'),data:order}).strict(),
  z.object({...intent,type:z.literal('wholesaler'),data:account}).strict(),
  z.object({...target,type:z.literal('editAccount'),data:account}).strict(),
  z.object({...target,type:z.literal('deactivateAccount'),confirm:z.literal(true)}).strict(),
  z.object({...intent,type:z.literal('createDispatch'),wholesalerId:id,data:dispatch}).strict(),
  z.object({...intent,type:z.literal('receivePayment'),wholesalerId:id,data:receipt}).strict(),
  z.object({...intent,type:z.literal('stage'),id,data:z.object({stage:z.enum(stages)}).strict()}).strict(),
  z.object({...intent,type:z.literal('complete'),id}).strict(),
  z.object({...intent,type:z.literal('deleteLead'),id}).strict(),
  z.object({...intent,type:z.literal('deleteTask'),id}).strict(),
]);
export type SalesCommand = z.infer<typeof commandSchema>;
