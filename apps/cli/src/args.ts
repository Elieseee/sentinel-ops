export interface ParsedArgs {
  positionals: string[];
  flags: Map<string, string | boolean>;
}

const FLAG_ALIASES: Record<string, string> = {
  "-f": "file",
  "-u": "url",
  "-h": "help",
  "-v": "version",
};

export function parseArgs(argv: readonly string[]): ParsedArgs {
  const positionals: string[] = [];
  const flags = new Map<string, string | boolean>();

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith("--")) {
      const eq = token.indexOf("=");
      if (eq > 0) {
        flags.set(token.slice(2, eq), token.slice(eq + 1));
      } else {
        const key = token.slice(2);
        const next = argv[i + 1];
        if (next && !next.startsWith("-")) {
          flags.set(key, next);
          i += 1;
        } else {
          flags.set(key, true);
        }
      }
      continue;
    }

    if (token.startsWith("-") && token.length === 2) {
      const mapped = FLAG_ALIASES[token] ?? token.slice(1);
      const next = argv[i + 1];
      if (mapped !== "help" && mapped !== "version" && next && !next.startsWith("-")) {
        flags.set(mapped, next);
        i += 1;
      } else {
        flags.set(mapped, true);
      }
      continue;
    }

    positionals.push(token);
  }

  return { positionals, flags };
}

export function getStringFlag(args: ParsedArgs, key: string, fallback?: string): string | undefined {
  const val = args.flags.get(key);
  return typeof val === "string" ? val : fallback;
}

export function hasFlag(args: ParsedArgs, key: string): boolean {
  return args.flags.get(key) === true;
}
