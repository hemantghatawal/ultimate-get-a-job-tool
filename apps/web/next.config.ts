import path from 'node:path';
const config = { turbopack: { root: path.resolve(process.cwd(), '../..') }, outputFileTracingRoot: path.resolve(process.cwd(), '../..') };
export default config;
