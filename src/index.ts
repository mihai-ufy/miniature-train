declare const console: {
  log: (...data: unknown[]) => void;
};

export function greet(name: string): string {
  return `Hello, ${name}!`;
}

function main(): void {
  console.log(greet("world"));
}

if ((import.meta as { main?: boolean }).main) {
  main();
}
