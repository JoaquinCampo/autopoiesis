export const CONFIG = {
  evidenceFloor: 0.5,
  cumulativeThreshold: 1.5,
  similarityThreshold: 0.8,
  synthesizerTimeoutMs: 90_000,
  synthesizerThinking: "high" as const,
  synthesizerModel: undefined as string | undefined,
  syntaxCheckTimeoutMs: 30_000,
  reviewerTimeoutMs: 120_000,
};

export const PATHS = {
  globalRoot: () => `${process.env.HOME}/.pi/agent/autopoiesis`,
  projectRoot: (cwd: string) => `${cwd}/.pi/autopoiesis`,
  globalExtensions: () => `${process.env.HOME}/.pi/agent/extensions`,
  projectExtensions: (cwd: string) => `${cwd}/.pi/extensions`,
  projectsIndex: () => `${process.env.HOME}/.pi/agent/autopoiesis/projects-index.json`,
  log: () => `${process.env.HOME}/.pi/agent/autopoiesis/autopoiesis.log`,
};
