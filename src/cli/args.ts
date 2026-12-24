export function parseArgs(argv: string[]): { cmd: string; pos: string[]; flags: Record<string, string | boolean> } {
  const [cmd = 'help', ...rest] = argv;
  const pos: string[] = [];
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a.startsWith('--')) {
      const [k, v] = a.slice(2).split('=');
      if (v !== undefined) flags[k] = v;
      else if (i + 1 < rest.length && !rest[i + 1].startsWith('--')) flags[k] = rest[++i];
      else flags[k] = true;
    } else pos.push(a);
  }
  return { cmd, pos, flags };
}
export const num = (v: string | boolean | undefined, d: number) => (typeof v === 'string' ? +v : d);
export const str = (v: string | boolean | undefined, d: string) => (typeof v === 'string' ? v : d);
