
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { createInterface } from 'readline/promises';
import { stdin, stdout } from 'process';

const db = new PrismaClient();

async function main() {
  const rl = createInterface({ input: stdin, output: stdout });

  try {
    const existingAdmin = await db.user.findFirst({
      where: { role: 'Super Admin' },
    });

    if (existingAdmin) {
      console.log('A Super Admin already exists. No account created.');
      return;
    }

    const fullName = (await rl.question('Enter admin full name: ')).trim();
    const username = (await rl.question('Choose admin username: ')).trim();
    const password = await rl.question('Choose admin password (minimum 8 characters): ');
    const confirm = await rl.question('Confirm password: ');

    if (!fullName || !username || password.length < 8 || password !== confirm) {
      throw new Error('Invalid details or passwords do not match.');
    }

    const existingUser = await db.user.findFirst({
      where: { username: { equals: username, mode: 'insensitive' } },
    });

    if (existingUser) {
      throw new Error('This username is already in use.');
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const admin = await db.user.create({
      data: {
        userId: `USR-${Date.now()}`,
        username,
        fullName,
        role: 'Super Admin',
        passwordHash,
        mustChangePassword: true,
        status: 'Active',
      },
    });

    console.log('\nSuper Admin created successfully!');
    console.log('Username:', admin.username);
    console.log('Role:', admin.role);
    console.log('Status:', admin.status);
    console.log('You can now log in using your chosen password.');
  } finally {
    rl.close();
  }
}

main()
  .catch((error) => {
    console.error('Setup failed:', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
  });
