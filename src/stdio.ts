import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { buildServer } from './server.ts';

serveStdio(() => buildServer());
