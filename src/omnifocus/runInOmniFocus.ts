import { execFile } from 'node:child_process';
import type { GtdCommands } from './gtdCommands.ts';
import { gtdCommandsRunInsideOmniFocus } from './gtdCommands.ts';
import type { GtdQueries } from './gtdQueries.ts';
import { gtdQueriesRunInsideOmniFocus } from './gtdQueries.ts';
import { SerialQueue } from './serialQueue.ts';

const OSASCRIPT_LINES = [
  'on run argv',
  'with timeout of 60 seconds',
  'tell application "OmniFocus" to evaluate javascript (item 1 of argv)',
  'end timeout',
  'end run',
];
const MAX_OUTPUT_BYTES = 256 * 1024 * 1024;

type Envelope = { value: unknown } | { error: string };

const guardedScript = (expression: string) => `(() => {
  try {
    const value = ${expression};
    return JSON.stringify({ value });
  } catch (caught) {
    return JSON.stringify({ error: String(caught && caught.message ? caught.message : caught) });
  }
})()`;

const runOsascript = (script: string) =>
  new Promise<string>((resolve, reject) => {
    const osascriptArgs = [...OSASCRIPT_LINES.flatMap((line) => ['-e', line]), script];
    execFile('osascript', osascriptArgs, { maxBuffer: MAX_OUTPUT_BYTES }, (failure, stdout, stderr) => {
      if (failure) reject(new Error(stderr.trim() || failure.message));
      else resolve(stdout);
    });
  });

const osascriptQueue = new SerialQueue();

const runExpression = (expression: string) =>
  osascriptQueue.run(async () => {
    const envelope: Envelope = JSON.parse(await runOsascript(guardedScript(expression)));
    if ('error' in envelope) throw new Error(envelope.error);
    return envelope.value;
  });

export function runProgramInOmniFocus<A extends unknown[], R>(program: (...args: A) => R, ...args: A): Promise<R> {
  return runExpression(`(${program.toString()})(...${JSON.stringify(args)})`) as Promise<R>;
}

export function runProgramWithGtdCommandsAndQueries<A extends unknown[], R>(
  program: (commands: GtdCommands, queries: GtdQueries, ...args: A) => R,
  ...args: A
): Promise<R> {
  const instantiated = [gtdCommandsRunInsideOmniFocus, gtdQueriesRunInsideOmniFocus].map((gtdProgram) => `(${gtdProgram.toString()})()`);
  return runExpression(`(${program.toString()})(${instantiated.join(', ')}, ...${JSON.stringify(args)})`) as Promise<R>;
}

type Program = () => Record<string, (...args: never[]) => unknown>;

const memberCall = (program: Program, name: string, argumentList: string) => `(${program.toString()})()[${JSON.stringify(name)}](${argumentList})`;

const spread = (args: unknown[]) => `...${JSON.stringify(args)}`;

function runProgramMember<P extends Program, N extends keyof ReturnType<P> & string>(
  program: P,
  name: N,
  args: Parameters<ReturnType<P>[N]>,
): Promise<ReturnType<ReturnType<P>[N]>> {
  return runExpression(memberCall(program, name, spread(args))) as Promise<ReturnType<ReturnType<P>[N]>>;
}

export const runGtdQuery = <N extends keyof GtdQueries & string>(name: N, ...args: Parameters<GtdQueries[N]>) =>
  runProgramMember(gtdQueriesRunInsideOmniFocus, name, args);

export const runGtdCommand = <N extends keyof GtdCommands & string>(name: N, ...args: Parameters<GtdCommands[N]>) =>
  runProgramMember(gtdCommandsRunInsideOmniFocus, name, args);

type ReadBackQuery = 'getTask' | 'getProject' | 'getFolder' | 'getTag';

export const runGtdCommandThenRead = <N extends keyof GtdCommands & string, Q extends ReadBackQuery>(
  command: N,
  readBack: Q,
  ...args: Parameters<GtdCommands[N]>
) => {
  const writtenId = memberCall(gtdCommandsRunInsideOmniFocus, command, spread(args));
  return runExpression(memberCall(gtdQueriesRunInsideOmniFocus, readBack, `{ id: ${writtenId} }`)) as Promise<ReturnType<GtdQueries[Q]>>;
};
