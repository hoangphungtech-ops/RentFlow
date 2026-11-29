import { execFileSync } from 'node:child_process';
import { db } from '../src/auth';
import { demoPassword } from './seed-demo-config';

async function initialize() {
  demoPassword();
  if (await db.user.count()) {
    const admin = await db.user.findUnique({ where: { username: 'testadmin' } });
    if (!admin?.isDemo) throw new Error('Demo initialization requires an empty database or a previously initialized demo.');
    return;
  }
  for (const script of ['seed', 'seed-v10', 'seed-rbac']) {
    execFileSync(process.execPath, ['dist/prisma/' + script + '.js'], { stdio: 'inherit' });
  }
}

initialize().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
}).finally(() => db.$disconnect());
