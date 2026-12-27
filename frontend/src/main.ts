import './style.css';
import {
  fetchQuota,
  getGoogleLoginUrl,
  judgeQuestion,
  logout,
  QuotaError,
  submitAnswer,
  type QuotaInfo,
} from './api';
import { openQuotaModal } from './components/QuotaModal';
import { PUZZLES } from './data/puzzles';
import type {
  AnswerResponse,
  ApiErrorResponse,
  HistoryItem,
  JudgeRequest,
  JudgeSuccessResponse,
  PuzzlePublic,
  RevealSuccessResponse,
} from './types';
import {
  BL_OPENING_LINES,
  BL_DIALOGUES,
  getBlImageUrl,
  type CharacterId,
  type JudgmentKey,
} from './blDialogues';
import {
  getCurrentCharacterId,
  normalizeJudgment,
  renderJudgmentFromApi,
  setCurrentCharacterId,
} from './normalizeJudgement';
import './submit.css';
import { SubmitModal } from './SubmitModal';

const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined)?.replace(/\/$/, '') ?? '';
const USE_MOCK = import.meta.env.VITE_USE_MOCK === 'true';
const MAX_CHARS = 120;
const ANSWER_THRESHOLD = 0.78;
const mobileMq = window.matchMedia('(max-width: 768px)');
const questionForm = document.getElementById('question-form');
const primaryPane = document.querySelector('.pane-primary');
const sideColumn = document.querySelector('.side-column');
const historyPane = document.querySelector('.pane-history');

interface GameState {
  gameId: string;
  puzzle: PuzzlePublic;
  history: HistoryItem[];
  finished: boolean;
  submitting: boolean;
}

const el = {
  rulesToggle: document.getElementById('btn-toggle-rules') as HTMLButtonElement,
  rulesPanel: document.getElementById('rules-panel') as HTMLElement,
  btnCloseRules: document.getElementById('btn-close-rules') as HTMLButtonElement | null,
  btnReveal: document.getElementById('btn-reveal') as HTMLButtonElement,
  puzzleSelect: document.getElementById('puzzle-select') as HTMLSelectElement,
  btnNewGame: document.getElementById('btn-new-game') as HTMLButtonElement,
  puzzleDifficulty: document.getElementById('puzzle-difficulty') as HTMLElement,
  puzzleStatus: document.getElementById('puzzle-status') as HTMLElement,
  puzzleTitle: document.getElementById('puzzle-title') as HTMLElement,
  puzzleStatement: document.getElementById('puzzle-statement') as HTMLElement,
  questionForm: document.getElementById('question-form') as HTMLFormElement,
  questionInput: document.getElementById('question-input') as HTMLTextAreaElement,
  charCount: document.getElementById('char-count') as HTMLElement,
  formError: document.getElementById('form-error') as HTMLElement,
  btnSubmit: document.getElementById('btn-submit') as HTMLButtonElement,
  blBadge: document.getElementById('bl-verdict-badge') as HTMLElement,
  blDialogue: document.getElementById('bl-dialogue-text') as HTMLElement,
  blMeta: document.getElementById('bl-meta-text') as HTMLElement,
  blImg: document.getElementById('bl-character-img') as HTMLImageElement,
  historyCount: document.getElementById('history-count') as HTMLElement,
  historyList: document.getElementById('history-list') as HTMLOListElement,
  modal: document.getElementById('reveal-modal') as HTMLDialogElement,
  modalSummary: document.getElementById('modal-summary') as HTMLElement,
  modalTruth: document.getElementById('modal-truth') as HTMLElement,
  modalNote: document.getElementById('modal-note') as HTMLElement,
  btnCloseModal: document.getElementById('btn-close-modal') as HTMLButtonElement,
  btnModalClose: document.getElementById('btn-modal-close') as HTMLButtonElement,
  btnModalRestart: document.getElementById('btn-modal-restart') as HTMLButtonElement,
};

let state: GameState;
let currentQuota: QuotaInfo | null = null;
let quotaBarEl: HTMLDivElement | null = null;
let currentCharacterId: CharacterId = getCurrentCharacterId();
let currentStageMeta = '';
let currentStageLine: string | null = null;

function updateBlStage(
  rawVerdict: unknown,
  options: {
    isFinalAnswer?: boolean;
    meta?: string;
    fixedLine?: string;
    badgeLabelOverride?: string;
  } = {}
): void {
  const fallback: JudgmentKey = options.isFinalAnswer ? 'incorrect' : 'unknown';
  const judgment = normalizeJudgment(rawVerdict, fallback);
  const bl = renderJudgmentFromApi(judgment, Boolean(options.isFinalAnswer), currentCharacterId);

  currentStageMeta = options.meta ?? '';
  currentStageLine = options.fixedLine ?? bl.text;

  el.blBadge.className = `verdict-badge verdict-${judgment}`;
  el.blBadge.textContent = options.badgeLabelOverride ?? bl.label;
  el.blDialogue.textContent = `「${currentStageLine}」`;
  el.blMeta.textContent = currentStageMeta;

  const imgUrl = getBlImageUrl(currentCharacterId, judgment);
  el.blImg.alt = `${BL_DIALOGUES[currentCharacterId].name}（${bl.label}）`;
  el.blImg.onerror = () => {
    el.blImg.onerror = null;
    el.blImg.src = getBlImageUrl(currentCharacterId, 'unknown');
  };
  el.blImg.src = imgUrl;
}

function setupCharacterSwitcher(): void {
  const buttons = document.querySelectorAll<HTMLButtonElement>('.char-btn');

  const updateActiveUI = () => {
    buttons.forEach((btn) => {
      const isMatch = btn.dataset.character === currentCharacterId;
      btn.classList.toggle('active', isMatch);
      btn.setAttribute('aria-pressed', String(isMatch));
    });
  };

  buttons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.character as CharacterId | undefined;
      if (!id || !(id in BL_DIALOGUES)) return;
      currentCharacterId = id;
      setCurrentCharacterId(id);
      updateActiveUI();

      if (state?.history.length) {
        const last = state.history[state.history.length - 1];
        updateBlStage(last.verdict, {
          meta: `確信度 ${Math.round(last.confidence * 100)}% / Q${last.turn}`,
        });
        renderHistory();
      } else {
        updateBlStage('unknown', {
          fixedLine: BL_OPENING_LINES[currentCharacterId],
          badgeLabelOverride: '待機中',
        });
      }
    });
  });

  updateActiveUI();
}

function ensureQuotaBar(): HTMLDivElement {
  if (quotaBarEl) return quotaBarEl;
  const bar = document.createElement('div');
  bar.id = 'quota-status-bar';
  bar.style.cssText =
    'display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;justify-content:space-between;padding:8px 12px;margin:0 0 12px;border:1px solid #3f3f46;border-radius:8px;background:#18181b;color:#e4e4e7;font-size:13px;';
  const anchor = el.puzzleSelect.closest('header, section, div') ?? document.body.firstElementChild;
  if (anchor?.parentElement) {
    anchor.parentElement.insertBefore(bar, anchor);
  } else {
    document.body.prepend(bar);
  }
  quotaBarEl = bar;
  return bar;
}

function renderQuotaBar(): void {
  const bar = ensureQuotaBar();
  if (!currentQuota) {
    bar.innerHTML = '<span>利用枠を確認中...</span>';
    return;
  }

  const statusText = currentQuota.authenticated
    ? `Googleログイン中`
    : '未ログイン（1日10枚まで・初回ログインで+50枚）';
  const quotaText = `本日無料回答券: ${currentQuota.remainingFree}/${currentQuota.freeLimit} ｜ 追加回答券: ${currentQuota.extraCredits}`;

  bar.innerHTML = `
    <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
      <strong>${statusText}</strong>
      <span>${quotaText}</span>
    </div>
    <div style="display:flex;gap:8px;align-items:center;">
      ${
        currentQuota.authenticated
          ? '<button id="btn-quota-logout" type="button" style="padding:4px 10px;border-radius:6px;border:1px solid #52525b;background:transparent;color:#e4e4e7;cursor:pointer;">ログアウト</button>'
          : `<a id="btn-quota-login" href="${getGoogleLoginUrl()}" style="padding:4px 10px;border-radius:6px;background:#2563eb;color:#fff;text-decoration:none;font-weight:600;">Googleログイン</a>`
      }
    </div>
  `;

  bar.querySelector('#btn-quota-logout')?.addEventListener('click', () => {
    void (async () => {
      await logout();
      await refreshQuota();
    })();
  });
}

async function refreshQuota(retries = 0, delayMs = 1500): Promise<void> {
  if (USE_MOCK) return;
  try {
    currentQuota = await fetchQuota();
    renderQuotaBar();
    for (let i = 0; i < retries; i++) {
      await new Promise((r) => setTimeout(r, delayMs));
      currentQuota = await fetchQuota();
      renderQuotaBar();
    }
  } catch (err) {
    console.error('Failed to fetch quota:', err);
  }
}

function handleQuotaError(err: unknown): boolean {
  if (!(err instanceof QuotaError)) return false;
  openQuotaModal({
    reason: err.code,
    remainingFree: err.remainingFree,
    extraCredits: err.extraCredits,
  });
  return true;
}

function setRulesOpen(open: boolean): void {
  if (!el.rulesPanel) return;

  if (open) {
    el.rulesPanel.removeAttribute('hidden');
    el.rulesPanel.hidden = false;
    el.rulesPanel.classList.add('is-open');
  } else {
    el.rulesPanel.hidden = true;
    el.rulesPanel.setAttribute('hidden', '');
    el.rulesPanel.classList.remove('is-open');
  }

  el.rulesToggle?.setAttribute('aria-expanded', String(open));
}

el.rulesToggle.addEventListener('click', () => {
  const expanded = el.rulesToggle.getAttribute('aria-expanded') === 'true';
  setRulesOpen(!expanded);
});

el.btnCloseRules?.addEventListener('click', () => {
  setRulesOpen(false);
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !el.rulesPanel.hidden && !el.modal.open) {
    setRulesOpen(false);
  }
});

function consumeCheckoutQueryBanner(): boolean {
  const url = new URL(window.location.href);
  const checkout = url.searchParams.get('checkout');
  if (!checkout) return false;

  let isSuccess = false;
  if (checkout === 'success') {
    el.formError.textContent = '決済が完了しました。クレジット反映を確認しています...';
    isSuccess = true;
  } else if (checkout === 'cancel') {
    el.formError.textContent = '決済はキャンセルされました。';
  }

  url.searchParams.delete('checkout');
  window.history.replaceState({}, '', url.toString());
  return isSuccess;
}

async function handleAnswer(): Promise<void> {
  if (state.submitting || state.finished) return;

  const answer = el.questionInput.value.trim();
  el.formError.textContent = '';

  if (!answer) {
    el.formError.textContent = '解答を入力してください。';
    el.questionInput.focus();
    return;
  }

  state.submitting = true;
  updateStatusAndControls();

  try {
    let result: AnswerResponse;
    if (USE_MOCK) {
      const res = await fetch(`${API_BASE}/api/answer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gameId: state.gameId,
          puzzleId: state.puzzle.id,
          answer,
          history: state.history,
        }),
      });
      const data = (await res.json()) as AnswerResponse | ApiErrorResponse;
      if (!res.ok) {
        throw new Error((data as ApiErrorResponse).error?.message ?? '解答判定に失敗しました。');
      }
      result = data as AnswerResponse;
    } else {
      result = await submitAnswer({
        gameId: state.gameId,
        puzzleId: state.puzzle.id,
        answer,
        history: state.history,
      });
      await refreshQuota();
    }

    const isCorrect = result.correct && result.similarity >= ANSWER_THRESHOLD;
    const verdictKey: JudgmentKey = isCorrect ? 'correct' : 'incorrect';
    const meta = `一致度 ${Math.round(result.similarity * 100)}%`;
    const bl = renderJudgmentFromApi(verdictKey, true, currentCharacterId);

    updateBlStage(verdictKey, {
      isFinalAnswer: true,
      meta,
      fixedLine: bl.text,
    });

    if (isCorrect) {
      await openRevealModal(
        `【${bl.label}】${bl.text}（${meta}） ${result.feedback}`
      );
    } else {
      el.formError.textContent = `【${bl.label}】${bl.text}（${meta}）`;
    }
  } catch (err) {
    if (handleQuotaError(err)) return;
    el.formError.textContent = err instanceof Error ? err.message : '解答送信に失敗しました。';
  } finally {
    state.submitting = false;
    updateStatusAndControls();
  }
}

function createGameId(): string {
  return crypto.randomUUID
    ? crypto.randomUUID()
    : `g-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function initPuzzleOptions(): void {
  el.puzzleSelect.innerHTML = '';
  for (const p of PUZZLES) {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = `[${p.difficulty}] ${p.title}`;
    el.puzzleSelect.appendChild(opt);
  }
}

function startNewGame(puzzleId: string): void {
  const puzzle = PUZZLES.find((p) => p.id === puzzleId) ?? PUZZLES[0];
  state = {
    gameId: createGameId(),
    puzzle,
    history: [],
    finished: false,
    submitting: false,
  };
  el.puzzleSelect.value = puzzle.id;
  el.puzzleDifficulty.textContent = puzzle.difficulty;
  el.puzzleTitle.textContent = puzzle.title;
  el.puzzleStatement.textContent = puzzle.statement;
  el.questionInput.value = '';
  el.formError.textContent = '';
  el.btnReveal.disabled = false;
  updateCharCount();
  updateStatusAndControls();
  renderHistory();
  updateBlStage('unknown', {
    fixedLine: BL_OPENING_LINES[currentCharacterId],
    badgeLabelOverride: '待機中',
  });
  el.questionInput.focus();
}

function updateCharCount(): void {
  const len = el.questionInput.value.length;
  el.charCount.textContent = `${len} / ${MAX_CHARS}`;
}

function updateStatusAndControls(): void {
  el.puzzleStatus.textContent = state.finished ? '終了' : '進行中';
  const disabled = state.submitting || state.finished;
  el.btnSubmit.disabled = disabled;
  el.questionInput.disabled = state.finished;
  el.btnSubmit.textContent = state.submitting ? '判定中...' : '質問する';
}

function renderHistory(): void {
  el.historyCount.textContent = `${state.history.length} 件`;
  el.historyList.innerHTML = '';
  if (state.history.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'history-empty';
    empty.textContent = 'まだ質問はありません。';
    el.historyList.appendChild(empty);
    return;
  }

  const reversed = [...state.history].reverse();
  for (const item of reversed) {
    const li = document.createElement('li');
    li.className = 'history-item';

    const top = document.createElement('div');
    top.className = 'history-item-top';

    const turn = document.createElement('span');
    turn.className = 'history-turn';
    turn.textContent = `Q${item.turn}`;

    const bl = renderJudgmentFromApi(item.verdict, false, currentCharacterId);
    const badge = document.createElement('span');
    badge.className = `verdict-badge verdict-${item.verdict}`;
    badge.textContent = `${bl.label} (${Math.round(item.confidence * 100)}%)`;

    top.append(turn, badge);

    const q = document.createElement('p');
    q.className = 'history-question';
    q.textContent = item.question;

    const line = document.createElement('p');
    line.className = 'history-bl-line';
    line.textContent = bl.text;

    li.append(top, q, line);
    el.historyList.appendChild(li);
  }
}

async function mockJudge(req: JudgeRequest): Promise<JudgeSuccessResponse> {
  await new Promise((r) => setTimeout(r, 250));
  const q = req.question;
  let verdict: JudgeSuccessResponse['verdict'] = 'わからない';
  if (q.includes('男') || q.includes('スープ') || q.includes('エレベーター')) {
    verdict = 'はい';
  } else if (q.includes('宇宙') || q.includes('天気')) {
    verdict = '関係ない';
  }
  const turn = req.history.length + 1;
  return {
    verdict,
    confidence: 0.78,
    remainingQuestions: 0,
    turn,
  };
}

async function requestJudge(payload: JudgeRequest): Promise<JudgeSuccessResponse> {
  if (USE_MOCK) return mockJudge(payload);
  const res = await judgeQuestion(payload);
  return res as JudgeSuccessResponse;
}

async function requestReveal(puzzleId: string): Promise<string> {
  if (USE_MOCK) {
    return '【モック真相】ローカル検証モードのため、Workers側の真相テキストはここに表示されます。';
  }
  const res = await fetch(`${API_BASE}/api/reveal`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ puzzleId, gameId: state.gameId }),
  });
  const data = (await res.json()) as RevealSuccessResponse | ApiErrorResponse;
  if (!res.ok) {
    const err = (data as ApiErrorResponse)?.error;
    throw new Error(err?.message ?? '真相の取得に失敗しました。');
  }
  return (data as RevealSuccessResponse).truth;
}

async function handleSubmit(e: Event): Promise<void> {
  e.preventDefault();
  if (state.submitting || state.finished) return;

  const question = el.questionInput.value.trim();
  el.formError.textContent = '';

  if (!question) {
    el.formError.textContent = '質問を入力してください。';
    el.questionInput.focus();
    return;
  }
  if (question.length > MAX_CHARS) {
    el.formError.textContent = `質問は ${MAX_CHARS} 文字以内で入力してください。`;
    return;
  }

  state.submitting = true;
  updateStatusAndControls();

  try {
    const result = await requestJudge({
      gameId: state.gameId,
      puzzleId: state.puzzle.id,
      question,
      history: state.history,
    });

    const item: HistoryItem = {
      turn: result.turn,
      question,
      verdict: result.verdict,
      confidence: result.confidence,
    };
    state.history.push(item);

    updateBlStage(result.verdict, {
      meta: `確信度 ${Math.round(result.confidence * 100)}% / Q${result.turn}`,
    });

    el.questionInput.value = '';
    updateCharCount();
    renderHistory();

    if (!USE_MOCK) {
      await refreshQuota();
    }

    el.questionInput.focus();
  } catch (err) {
    if (handleQuotaError(err)) return;
    el.formError.textContent = err instanceof Error ? err.message : '送信に失敗しました。';
  } finally {
    state.submitting = false;
    updateStatusAndControls();
  }
}

async function openRevealModal(reason: string): Promise<void> {
  state.finished = true;
  updateStatusAndControls();
  el.modalSummary.textContent = `${reason}（質問数: ${state.history.length}問）`;
  el.modalTruth.textContent = '読み込み中...';
  el.modalNote.hidden = true;
  if (!el.modal.open) el.modal.showModal();

  try {
    const truth = await requestReveal(state.puzzle.id);
    el.modalTruth.textContent = truth;
  } catch (err) {
    el.modalTruth.textContent = '真相を取得できませんでした。';
    el.modalNote.textContent = err instanceof Error ? err.message : '';
    el.modalNote.hidden = false;
  }
}

el.puzzleSelect.addEventListener('change', () => startNewGame(el.puzzleSelect.value));
el.btnNewGame.addEventListener('click', () => startNewGame(el.puzzleSelect.value));
el.questionInput.addEventListener('input', updateCharCount);
el.questionForm.addEventListener('submit', (e) => {
  void handleSubmit(e);
});

el.questionInput.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    e.preventDefault();
    void handleSubmit(e);
  }
});

el.btnReveal.addEventListener('click', () => {
  void openRevealModal('プレイヤーの操作で真相を開示しました。');
});

const closeModal = () => el.modal.close();
el.btnCloseModal.addEventListener('click', closeModal);
el.btnModalClose.addEventListener('click', closeModal);
el.btnModalRestart.addEventListener('click', () => {
  el.modal.close();
  startNewGame(el.puzzleSelect.value);
});

setupCharacterSwitcher();
initPuzzleOptions();
startNewGame(PUZZLES[0].id);
const hadCheckoutSuccess = consumeCheckoutQueryBanner();
renderQuotaBar();
void (async () => {
  const beforeExtra = (currentQuota as QuotaInfo | null)?.extraCredits ?? 0;
  await refreshQuota(hadCheckoutSuccess ? 2 : 0, 2000);
  if (hadCheckoutSuccess) {
    const afterExtra = (currentQuota as QuotaInfo | null)?.extraCredits ?? 0;
    el.formError.textContent =
      afterExtra > beforeExtra
        ? `決済完了を確認しました（追加回答券 +${afterExtra - beforeExtra}枚）。`
        : '決済完了後の残枠を確認しました。反映されない場合は数秒後に更新してください。';
  }
})();

const btnAnswer = document.getElementById('btn-answer') as HTMLButtonElement | null;
btnAnswer?.addEventListener('click', () => {
  void handleAnswer();
});

const submitModal = new SubmitModal();
const btnOpenSubmitModal = document.getElementById('btn-open-submit-modal') as HTMLButtonElement | null;
btnOpenSubmitModal?.addEventListener('click', () => {
  submitModal.open();
});

function syncQuestionFormPlacement(): void {
  if (!questionForm || !primaryPane || !sideColumn || !historyPane) return;

  if (mobileMq.matches) {
    if (questionForm.parentElement !== sideColumn) {
      sideColumn.insertBefore(questionForm, historyPane);
    }
  } else if (questionForm.parentElement !== primaryPane) {
    primaryPane.appendChild(questionForm);
  }
}

syncQuestionFormPlacement();
mobileMq.addEventListener('change', syncQuestionFormPlacement);