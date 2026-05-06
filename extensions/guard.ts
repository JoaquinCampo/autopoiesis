export function isSelfModification(filePath: string): boolean {
  return /autopoiesis/i.test(filePath);
}

export function collidesWithExistingTools(name: string, existing: string[]): boolean {
  return existing.includes(name);
}
