process.env.NODE_ENV ??= 'development';
process.env.PORT ??= '3188';
await import('../server.ts');
