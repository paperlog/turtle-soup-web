export type Verdict =
  | 'はい'
  | 'おそらくはい'
  | 'わからない'
  | 'おそらくいいえ'
  | 'いいえ'
  | '関係ない';

export interface HistoryItem {
  turn: number;
  question: string;
  verdict: Verdict;
  confidence: number;
}

export interface PuzzlePublic {
  id: string;
  title: string;
  difficulty: '初級' | '中級' | '上級';
  statement: string;
  /** 静的フロント側にも真相を含めない場合は Workers 側の /api/reveal を使う */
}

export interface JudgeRequest {
  gameId: string;
  puzzleId: string;
  question: string;
  history: HistoryItem[];
}

export interface JudgeSuccessResponse {
  verdict: Verdict;
  confidence: number;
  remainingQuestions?: number;
  turn: number;
}

export interface ApiErrorResponse {
  error: {
    code:
      | 'INVALID_INPUT'
      | 'LIMIT_REACHED'
      | 'RATE_LIMITED'
      | 'CIRCUIT_OPEN'
      | 'NOT_FOUND'
      | 'UPSTREAM_ERROR'
      | 'INTERNAL_ERROR';
    message: string;
  };
}

export interface RevealSuccessResponse {
  puzzleId: string;
  truth: string;
}

export interface AnswerRequest {
  gameId: string;
  puzzleId: string;
  answer: string;
  history: HistoryItem[];
}

export interface AnswerResponse {
  correct: boolean;
  similarity: number;
  feedback: string;
  turn: number;
}