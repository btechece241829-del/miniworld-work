process.env.NODE_ENV ??= 'production';
process.env.PORT ??= '3191';
await import('../server.ts');
