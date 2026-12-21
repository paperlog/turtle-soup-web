import secretQuestions from './questions.secret.json';

export interface PuzzleSecret {
  id: string;
  title: string;
  statement: string;
  truth: string;
}

export const PUZZLE_SECRETS: Record<string, PuzzleSecret> = Object.fromEntries(
  (secretQuestions as PuzzleSecret[]).map((item) => [item.id, item])
);