process.env.DESK_PREVIEW = '1';
process.env.PURSUIT_IPC_TOKEN = crypto.randomUUID();
process.env.PURSUIT_DB_PATH = ':memory:';
process.env.PURSUIT_PORT = process.argv[2] || '4186';
console.log('Temporary workspace at http://127.0.0.1:' + process.env.PURSUIT_PORT);
await import('../apps/desktop-poc/daemon/server.ts');
