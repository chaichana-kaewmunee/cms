process.env.NODE_ENV ??= 'test';
process.env.DATABASE_URL ??= 'postgres://cms_app:test@127.0.0.1:1/secure_cms';
const child = Bun.spawn(['bun', 'test', ...process.argv.slice(2)], {
  stdio: ['inherit', 'inherit', 'inherit'],
  env: process.env,
});
process.exit(await child.exited);
