process.env.NODE_ENV ??= 'development';
process.env.PORT ??= '3191';
await import('../server.ts');
