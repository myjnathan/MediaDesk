export function voiceLines(text: string): string[] {
  return text ? text.split("\n").filter(line => line.trim().length > 0) : [];
}
