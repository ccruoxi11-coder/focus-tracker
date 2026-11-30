import { register } from 'node:module';

await register(new URL('./version-loader.mjs', import.meta.url), { parentURL: import.meta.url });
