// Exit code 0 when this Node.js is new enough (22.22.2 or later).
const [a, b, c] = process.versions.node.split('.').map(Number);
process.exit(a > 22 || (a === 22 && (b > 22 || (b === 22 && c >= 2))) ? 0 : 1);
