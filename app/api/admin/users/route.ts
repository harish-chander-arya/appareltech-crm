
import { NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import { db } from '@/lib/db';
import { requireUser, audit, lockEmployee, passwordHash } from '@/lib/security';
import { loginIdentifier } from '@/lib/loginIdentifier';

const roles = ['Super Admin', 'Manager', 'Salesperson'] as const;

const usernameSchema = z
  .string()
  .trim()
  .min(2)
  .max(50)
  .transform((value) => value.trim().toLowerCase());

const employeeFields = z.object({
  username: usernameSchema,
  fullName: z.string().trim().min(2).max(100),
  role: z.enum(roles),
  monthlyTarget: z.number().nonnegative().optional(),
});

const employeePageSchema = z.coerce.number().int().min(1).max(100000);
const employeePageSize = 10;

export async function GET(req: Request) {
  try {
    const actor = await requireUser(['Super Admin'], 'administration');

    const parsedPage = employeePageSchema.safeParse(
      new URL(req.url).searchParams.get('page') ?? '1'
    );
    if (!parsedPage.success) {
      return NextResponse.json(
        { success: false, message: 'Invalid employee page.' },
        { status: 400 }
      );
    }

    const page = parsedPage.data;
    const [users, total] = await Promise.all([
      db.user.findMany({
        select: {
          userId: true,
          username: true,
          fullName: true,
          role: true,
          status: true,
          monthlyTarget: true,
          lastLogin: true,
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * employeePageSize,
        take: employeePageSize,
      }),
      db.user.count(),
    ]);

    if ((await requireUser(['Super Admin'], 'administration')).id !== actor.id) throw Error('FORBIDDEN');
    return NextResponse.json({
      success: true,
      users,
      page,
      pageSize: employeePageSize,
      total,
    }, { headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie' } });
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (message === 'UNAUTHORIZED' || message === 'FORBIDDEN') {
      return NextResponse.json(
        { success: false, message: 'Not authorized.' },
        { status: message === 'UNAUTHORIZED' ? 401 : 403 }
      );
    }

    console.error('Get employees error:');
    return NextResponse.json(
      { success: false, message: 'Unable to load employees.' },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const admin = await requireUser(['Super Admin', 'Manager']);

    const body = z.object({
      ...employeeFields.shape,
      password: z.string().min(8),
    }).parse(await req.json());

    // Managers may create Salesperson accounts only.
    if (admin.role === 'Manager' && body.role !== 'Salesperson') {
      return NextResponse.json(
        {
          success: false,
          message: 'Managers can only create Salesperson accounts.',
        },
        { status: 403 }
      );
    }

    // Prevent duplicate salesperson names from conflicting with the unique
    // SalespersonSetting.name field.
    if (body.role === 'Salesperson') {
      const existingSalesperson = await db.salespersonSetting.findUnique({
        where: { name: body.fullName },
      });

      if (existingSalesperson) {
        return NextResponse.json(
          {
            success: false,
            message: 'A salesperson with this name already exists in salesperson settings.',
          },
          { status: 409 }
        );
      }
    }

    const userId = `USR-${randomUUID().slice(0, 8).toUpperCase()}`;
    const existing = await db.user.findFirst({
      where: { OR: [loginIdentifier(body.username), loginIdentifier(userId)] }, select: { id: true },
    });

    if (existing) {
      return NextResponse.json(
        { success: false, message: 'Username already exists.' },
        { status: 409 }
      );
    }

    const hashedPassword = await passwordHash(body.password);
    const result = await db.$transaction(async (tx) => {
      const user = await tx.user.create({
        select: { userId: true },
        data: {
          userId,
          username: body.username,
          fullName: body.fullName,
          role: body.role,
          passwordHash: hashedPassword,
          mustChangePassword: true,
          monthlyTarget: body.monthlyTarget ?? 0,
        },
      });

      if (body.role === 'Salesperson') {
        await tx.salespersonSetting.create({
          data: {
            name: body.fullName,
            target: body.monthlyTarget ?? 0,
            active: true,
          },
        });
      }

      return user;
    });

    await audit(admin, 'EMPLOYEE_CREATED', 'Success', result.userId);

    return NextResponse.json({
      success: true,
      userId: result.userId,
      message: 'Employee created successfully.',
    });
  } catch (error) {
    console.error('Create employee error:');

    const message =
      error instanceof Error ? error.message : '';

    if (message === 'UNAUTHORIZED' || message === 'FORBIDDEN') {
      return NextResponse.json(
        { success: false, message: 'Not authorized.' },
        { status: message === 'UNAUTHORIZED' ? 401 : 403 }
      );
    }

    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { success: false, message: 'Invalid employee details.', errors: error.issues },
        { status: 400 }
      );
    }

    return NextResponse.json(
      { success: false, message: 'Could not create employee. Check username and salesperson name for duplicates.' },
      { status: 400 }
    );
  }
}

export async function PATCH(req: Request) {
  try {
    const admin = await requireUser(['Super Admin']);
    const body = await req.json();

    // Device approval / rejection / revocation.
    if (body.deviceId) {
      const input = z.object({
        deviceId: z.string().min(1),
        status: z.enum(['Approved', 'Rejected', 'Revoked']),
      }).parse(body);

      const expected = input.status === 'Revoked' ? 'Approved' : 'Pending';
      const changed = await db.$transaction(async tx => {
        const device = await tx.device.findUnique({
          where: { deviceId: input.deviceId }, select: { userId: true, fingerprintHash: true },
        });
        if (!device) return false;
        await lockEmployee(tx, device.userId);
        const result = await tx.device.updateMany({
          where: { deviceId: input.deviceId, userId: device.userId, fingerprintHash: device.fingerprintHash, status: expected },
          data: { status: input.status, approvedAt: input.status === 'Approved' ? new Date() : null,
            approvedBy: admin.username },
        });
        if (result.count !== 1) return false;
        if (input.status !== 'Approved') {
          await tx.session.deleteMany({ where: { userId: device.userId, fingerprintHash: device.fingerprintHash } });
        }
        await audit(admin, 'DEVICE_STATUS_UPDATED', 'Success', input.deviceId + ': ' + input.status, tx);
        return true;
      }, { isolationLevel: 'ReadCommitted' });
      if (!changed) return NextResponse.json({
        success: false, message: 'Device status changed or unavailable. Refresh and review the request again.',
      }, { status: 409 });
      return NextResponse.json({ success: true, message: 'Device ' + input.status.toLowerCase() + ' successfully.' });
    }

    // Update employee details.
    if (body.action === 'updateUser') {
      const input = z.object({
        action: z.literal('updateUser'),
        userId: z.string().min(1),
        ...employeeFields.shape,
      }).parse(body);

      const existing = await db.user.findUnique({
        select: { id:true, userId:true, fullName:true, role:true, monthlyTarget:true },
        where: { userId: input.userId },
      });

      if (!existing) {
        return NextResponse.json(
          { success: false, message: 'Employee not found.' },
          { status: 404 }
        );
      }

      if (existing.id === admin.id && input.role !== 'Super Admin') {
        return NextResponse.json(
          { success: false, message: 'You cannot remove your own Super Admin role.' },
          { status: 400 }
        );
      }

      const duplicateUsername = await db.user.findFirst({
        select: { id:true },
        where: {
          ...loginIdentifier(input.username),
          NOT: { id: existing.id },
        },
      });

      if (duplicateUsername) {
        return NextResponse.json(
          { success: false, message: 'Username already exists.' },
          { status: 409 }
        );
      }

      await db.$transaction(async (tx) => {
        const oldName = existing.fullName;
        const newName = input.fullName;

        if (oldName.toLowerCase() !== newName.toLowerCase()) {
          const conflictingSetting = await tx.salespersonSetting.findUnique({
            where: { name: newName },
          });

          if (conflictingSetting && conflictingSetting.name !== oldName) {
            throw new Error('SALESPERSON_NAME_EXISTS');
          }

          await tx.lead.updateMany({
            where: { salesperson: { equals: oldName, mode: 'insensitive' } },
            data: { salesperson: newName },
          });

          await tx.followUp.updateMany({
            where: { salesperson: { equals: oldName, mode: 'insensitive' } },
            data: { salesperson: newName },
          });

          await tx.customer.updateMany({
            where: { salesperson: { equals: oldName, mode: 'insensitive' } },
            data: { salesperson: newName },
          });

          await tx.transaction.updateMany({
            where: { salesperson: { equals: oldName, mode: 'insensitive' } },
            data: { salesperson: newName },
          });

          await tx.salespersonSetting.updateMany({
            where: { name: oldName },
            data: { name: newName },
          });
        }

        await tx.user.update({
          where: { id: existing.id },
          data: {
            username: input.username,
            fullName: newName,
            role: input.role,
            ...(input.monthlyTarget !== undefined
              ? { monthlyTarget: input.monthlyTarget }
              : {}),
          },
        });

        if (input.role === 'Salesperson') {
          const setting = await tx.salespersonSetting.findUnique({
            where: { name: newName },
          });

          if (setting) {
            await tx.salespersonSetting.update({
              where: { name: newName },
              data: {
                active: true,
                ...(input.monthlyTarget !== undefined
                  ? { target: input.monthlyTarget }
                  : {}),
              },
            });
          } else {
            await tx.salespersonSetting.create({
              data: {
                name: newName,
                target: input.monthlyTarget ?? Number(existing.monthlyTarget),
                active: true,
              },
            });
          }
        } else {
          await tx.salespersonSetting.updateMany({
            where: { name: newName },
            data: { active: false },
          });
        }
      });

      await audit(admin, 'EMPLOYEE_UPDATED', 'Success', existing.userId);

      return NextResponse.json({
        success: true,
        message: 'Employee updated successfully.',
      });
    }

    // Activate or deactivate employee.
    if (body.action === 'setUserStatus') {
      const input = z.object({
        action: z.literal('setUserStatus'),
        userId: z.string().min(1),
        status: z.enum(['Active', 'Inactive']),
      }).parse(body);

      if (input.userId === admin.userId && input.status === 'Inactive') {
        return NextResponse.json(
          { success: false, message: 'You cannot deactivate your own account.' },
          { status: 400 }
        );
      }

      const employee = await db.user.findUnique({
        select: { id:true, userId:true, fullName:true, role:true, monthlyTarget:true },
        where: { userId: input.userId },
      });

      if (!employee) {
        return NextResponse.json(
          { success: false, message: 'Employee not found.' },
          { status: 404 }
        );
      }

      await db.$transaction(async (tx) => {
        await tx.user.update({
          where: { userId: input.userId },
          data: { status: input.status },
        });

        if (input.status === 'Inactive') {
          await tx.session.deleteMany({
            where: { userId: employee.id },
          });

          if (employee.role === 'Salesperson') {
            await tx.salespersonSetting.updateMany({
              where: { name: employee.fullName },
              data: { active: false },
            });
          }
        } else if (employee.role === 'Salesperson') {
          await tx.salespersonSetting.updateMany({
            where: { name: employee.fullName },
            data: { active: true },
          });
        }
      });

      await audit(
        admin,
        'EMPLOYEE_STATUS_UPDATED',
        'Success',
        `${employee.userId}: ${input.status}`
      );

      return NextResponse.json({
        success: true,
        message: `Employee ${input.status.toLowerCase()} successfully.`,
      });
    }

    // Reset employee password.
    if (body.action === 'resetPassword') {
      const input = z.object({
        action: z.literal('resetPassword'),
        userId: z.string().min(1),
        newPassword: z.string().min(8),
      }).parse(body);

      const employee = await db.user.findUnique({
        select: { id:true, userId:true, fullName:true, role:true, monthlyTarget:true },
        where: { userId: input.userId },
      });

      if (!employee) {
        return NextResponse.json(
          { success: false, message: 'Employee not found.' },
          { status: 404 }
        );
      }

      await db.$transaction([
        db.user.update({
          where: { userId: input.userId },
          data: {
            passwordHash: await passwordHash(input.newPassword),
            mustChangePassword: true,
          },
        }),
        db.session.deleteMany({
          where: { userId: employee.id },
        }),
      ]);

      await audit(admin, 'EMPLOYEE_PASSWORD_RESET', 'Success', employee.userId);

      return NextResponse.json({
        success: true,
        message: 'Password reset successfully. Employee must change it at next login.',
      });
    }

    return NextResponse.json(
      { success: false, message: 'Invalid action.' },
      { status: 400 }
    );
  } catch (error) {


    const message =
      error instanceof Error ? error.message : '';

    if (message === 'UNAUTHORIZED' || message === 'FORBIDDEN') {
      return NextResponse.json(
        { success: false, message: 'Not authorized.' },
        { status: message === 'UNAUTHORIZED' ? 401 : 403 }
      );
    }

    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { success: false, message: 'Invalid request data.', errors: error.issues },
        { status: 400 }
      );
    }

    if (message === 'SALESPERSON_NAME_EXISTS') {
      return NextResponse.json(
        { success: false, message: 'Another salesperson already uses this name.' },
        { status: 409 }
      );
    }

    console.error('Admin employee API error');
    return NextResponse.json(
      { success: false, message: 'Unable to complete employee action.' },
      { status: 400 }
    );
  }
}
