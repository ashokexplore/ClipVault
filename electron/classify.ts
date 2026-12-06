export type Category = 'text' | 'sql' | 'url' | 'email' | 'json' | 'xml' | 'code' | 'command';

const EMAIL = /^(mailto:)?[^\s@<>]+@[^\s@<>]+\.[^\s@<>.]{2,}$/i;
const URL = /^((https?|ftp|file):\/\/\S+|www\.[^\s.]+\.\S+)$/i;

const SQL_START =
  /^(?:\s*(?:--[^\n]*\n|\/\*[\s\S]*?\*\/))*\s*(select|insert\s+into|update|delete\s+from|create|alter|drop|truncate\s+table|with|merge\s+into|grant|exec|execute|declare|use)\b/i;
const SQL_OBJECT =
  /\b(table|view|index|procedure|proc|function|database|schema|trigger|sequence|or\s+replace)\b/i;
// Punctuation that real queries have and plain English sentences usually don't.
const SQL_SHAPE = /[*;=_]|\w\.\w|\(/;

// First words that are commands and rarely start an English sentence.
const COMMANDS = new Set(
  `git npm npx yarn pnpm pip pip3 docker kubectl helm az aws gcloud terraform curl wget ssh scp sudo
   apt apt-get brew choco winget dotnet mvn gradle cargo powershell pwsh ipconfig ifconfig ping tracert
   nslookup netstat tasklist taskkill mkdir rmdir chmod chown grep psql sqlcmd systemctl robocopy xcopy
   cd ls dir ng tsc nvm rm cp mv`.split(/\s+/),
);
// First words that are also ordinary English; need a flag, path or pipe to count.
const MAYBE_COMMANDS = new Set(
  `find make start go type copy where which kill code service del echo cat java python py node tar
   zip unzip cmd touch head tail sed awk sort move ren time open`.split(/\s+/),
);
const PROMPT = /^(\$|>|#|PS [A-Za-z]:\\[^>]*>|[A-Za-z]:\\[^>]*>)\s+\S/;
const PS_VERB =
  /^(Get|Set|New|Remove|Start|Stop|Invoke|Test|Import|Export|Add|Write|Select|Where|ForEach|Out|Copy|Move|Enable|Disable|Install|Update|Restart|Clear)-[A-Z][A-Za-z]+\b/;
const SHELL_SHAPE = /(^|\s)(--?[A-Za-z]|\/[A-Za-z?]\b)|[\\/|>]|\.\w{1,4}(\s|$)/;
const ENV_ASSIGN = /^(set|export)\s+\w+=/i;

const CODE_SIGNALS: RegExp[] = [
  /\b(const|let|var|function|class|def|public|private|protected|static|void|interface|enum|struct|fn|func|async|await|return|namespace|package|import|using|typedef|lambda|elif|foreach)\b/,
  /[;{}]\s*$/m,
  /=>|===|!==|==|!=|&&|\|\||::|->|\+=|:=/,
  /\w\([^()\n]*\)\s*[;{.:]?\s*$/m,
  /^\s*(\/\/|\/\*|#!|#include|@\w+\()/m,
  /^( {2,}|\t)\S/m,
];

function isJson(t: string): boolean {
  const first = t[0];
  const last = t[t.length - 1];
  if (!((first === '{' && last === '}') || (first === '[' && last === ']'))) return false;
  if (t.length > 500_000) return true; // too big to parse cheaply; trust the brackets
  try {
    const value: unknown = JSON.parse(t);
    return typeof value === 'object' && value !== null;
  } catch {
    return false;
  }
}

function isXml(t: string): boolean {
  if (t[0] !== '<' || t[t.length - 1] !== '>') return false;
  if (/^<(\?xml|!DOCTYPE)\b/i.test(t)) return true;
  return /^<[A-Za-z][\w:.-]*(\s[^<>]*)?\/?>/.test(t) && /<\/[A-Za-z][\w:.-]*>$|\/>$/.test(t);
}

function isSql(t: string): boolean {
  const m = SQL_START.exec(t);
  if (!m) return false;
  const keyword = m[1].toLowerCase().split(/\s+/)[0];
  switch (keyword) {
    case 'select':
      // "Select a file from the list" is English; real queries have SQL punctuation.
      return /\bfrom\b/i.test(t) ? SQL_SHAPE.test(t) : /^\s*select\s+[\w@'"(*]+.*[;,()]/i.test(t);
    case 'update':
      return /\bset\b/i.test(t) && SQL_SHAPE.test(t);
    case 'with':
      return /\bas\s*\(/i.test(t) && /\bselect\b/i.test(t);
    case 'create':
    case 'alter':
    case 'drop':
      return SQL_OBJECT.test(t);
    case 'grant':
      return /\b(on|to)\b/i.test(t) && SQL_SHAPE.test(t);
    case 'exec':
    case 'execute':
    case 'declare':
      return /[@;(]|\bsp_|\bdbo\./i.test(t);
    case 'use':
      return /^\s*use\s+[\w\[\]"`]+\s*;?\s*$/i.test(t) && /[;\[\]_]/.test(t);
    default:
      return true; // insert into, delete from, truncate table, merge into
  }
}

function isCommand(t: string): boolean {
  const lines = t.split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length || lines.length > 6 || lines.some((l) => l.length > 400)) return false;
  const line = lines[0].trim();
  if (PROMPT.test(line) || PS_VERB.test(line) || ENV_ASSIGN.test(line)) return true;
  const parts = line.split(/\s+/);
  const word = parts[0].toLowerCase().replace(/\.exe$/, '');
  if (parts.length < 2 && !['ls', 'dir', 'ipconfig'].includes(word)) return false;
  if (/[.!?]$/.test(line) && !SHELL_SHAPE.test(line.slice(0, -1))) return false; // a sentence
  if (COMMANDS.has(word)) return true;
  return MAYBE_COMMANDS.has(word) && SHELL_SHAPE.test(line);
}

function isCode(t: string): boolean {
  let hits = 0;
  for (const signal of CODE_SIGNALS) if (signal.test(t)) hits++;
  return hits >= 2;
}

/** Rule-based classification. No AI, no network; just pattern checks. */
export function classify(content: string): Category {
  const t = content.trim();
  if (!t) return 'text';
  if (!/\s/.test(t)) {
    if (EMAIL.test(t)) return 'email';
    if (URL.test(t)) return 'url';
  }
  if (isJson(t)) return 'json';
  const head = t.length > 20_000 ? t.slice(0, 20_000) : t;
  if (isXml(t)) return 'xml';
  if (isSql(head)) return 'sql';
  if (isCommand(head)) return 'command';
  if (isCode(head)) return 'code';
  return 'text';
}
