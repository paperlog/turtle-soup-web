export interface SubmitModalOptions {
  gasUrl?: string;
  cooldownMs?: number;
}

const DEFAULT_COOLDOWN_MS = 15_000;
const HINT_STORAGE_KEY = 'puzzle_submit_hint';
const LAST_SENT_KEY = 'puzzle_last_sent';

function getClientHint(): string {
  let hint = localStorage.getItem(HINT_STORAGE_KEY);
  if (!hint) {
    hint = typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    localStorage.setItem(HINT_STORAGE_KEY, hint);
  }
  return hint;
}

export class SubmitModal {
  private readonly backdrop: HTMLDivElement;
  private readonly gasUrl: string;
  private readonly cooldownMs: number;
  private readonly form: HTMLFormElement;
  private readonly doneBox: HTMLDivElement;
  private readonly errorBox: HTMLParagraphElement;
  private readonly submitBtn: HTMLButtonElement;

  constructor(options: SubmitModalOptions = {}) {
    this.gasUrl = (options.gasUrl ?? import.meta.env.VITE_GAS_SUBMIT_URL ?? '').trim();
    this.cooldownMs = options.cooldownMs ?? DEFAULT_COOLDOWN_MS;

    this.backdrop = document.createElement('div');
    this.backdrop.className = 'submit-modal-backdrop';
    this.backdrop.hidden = true;
    this.backdrop.setAttribute('role', 'dialog');
    this.backdrop.setAttribute('aria-modal', 'true');
    this.backdrop.setAttribute('aria-labelledby', 'submit-modal-title');

    this.backdrop.innerHTML = `
      <div class="submit-modal">
        <div class="submit-modal-header">
          <h2 id="submit-modal-title">問題投稿および確認フォーム</h2>
          <button type="button" class="submit-close-btn" data-action="close" aria-label="閉じる">閉じる</button>
        </div>

        <form class="submit-form" novalidate>
          <label>
            出題文（必須）
            <textarea name="prompt" rows="4" required maxlength="1000"></textarea>
          </label>

          <label>
            真相や解説（必須）
            <textarea name="truth" rows="6" required maxlength="3000"></textarea>
          </label>

          <fieldset>
            <legend>想定難易度を選択してください（必須）</legend>
            <label><input type="radio" name="difficulty" value="初級" required> 初級</label>
            <label><input type="radio" name="difficulty" value="中級"> 中級</label>
            <label><input type="radio" name="difficulty" value="上級"> 上級</label>
          </fieldset>

          <fieldset class="form-group">
  	    <legend>問題の区分 <span class="required">必須</span></legend>
  	    <label class="radio-label">
    	      <input type="radio" name="originType" value="original" required />
    	        完全自作
  	    </label>
  	    <label class="radio-label">
    	      <input type="radio" name="originType" value="adapted" />
    	        既存問題の改変・アレンジ（元ネタあり）
  	    </label>
	  </fieldset>

          <label>
            クレジット表記の有無（ハンドルネーム等）
            <input type="text" name="credit" maxlength="100" placeholder="例：匿名希望 / 〇〇">
          </label>

          <label class="checkbox-row">
            <input type="checkbox" name="not_plagiarism" required>
            既存書籍や他サイトからの転載ではありません
          </label>

	  <div class="form-group consent-group">
  	    <label class="checkbox-label">
    	      <input type="checkbox" name="allowPublicAndStream" id="allow-public-stream" required />
    	      <span>
      	        この問題をアプリ上での公開・配信（動画化・生配信を含む）に利用することに同意します
      		<span class="required">必須</span>
    	      </span>
  	    </label>
	  </div>

          <label>
            その他
            <textarea name="notes" rows="2" maxlength="500"></textarea>
          </label>

          <div class="submit-actions">
            <button type="submit" class="submit-btn">送信する</button>
          </div>
        </form>

        <div class="submit-done" hidden>
          <p>ご投稿ありがとうございました。</p>
          <button type="button" class="submit-close-btn" data-action="again">別の問題を投稿する</button>
        </div>

        <p class="submit-error" role="alert" hidden></p>
      </div>
    `;

    document.body.appendChild(this.backdrop);

    this.form = this.backdrop.querySelector('.submit-form') as HTMLFormElement;
    this.doneBox = this.backdrop.querySelector('.submit-done') as HTMLDivElement;
    this.errorBox = this.backdrop.querySelector('.submit-error') as HTMLParagraphElement;
    this.submitBtn = this.backdrop.querySelector('.submit-btn') as HTMLButtonElement;

    this.bindEvents();
  }

  public open(): void {
    this.resetView();
    this.backdrop.hidden = false;
  }

  public close(): void {
    this.backdrop.hidden = true;
  }

  private resetView(): void {
    this.errorBox.hidden = true;
    this.errorBox.textContent = '';
    this.doneBox.hidden = true;
    this.form.hidden = false;
  }

  private bindEvents(): void {
    this.backdrop.addEventListener('click', (event) => {
      const target = event.target as HTMLElement;
      if (target === this.backdrop || target.closest('[data-action="close"]')) {
        this.close();
      } else if (target.closest('[data-action="again"]')) {
        this.resetView();
      }
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !this.backdrop.hidden) {
        this.close();
      }
    });

    this.form.addEventListener('submit', async (event) => {
      event.preventDefault();
      this.errorBox.hidden = true;

      if (!this.gasUrl) {
        this.showError('投稿先URL（VITE_GAS_SUBMIT_URL）が設定されていません。');
        return;
      }

      const lastSent = Number(sessionStorage.getItem(LAST_SENT_KEY) || '0');
      if (Date.now() - lastSent < this.cooldownMs) {
        this.showError('送信間隔が短すぎます。数秒お待ちください。');
        return;
      }

      const fd = new FormData(this.form);
      const originType = String(fd.get('originType') || '');
      const allowPublic = fd.get('allowPublicAndStream') === 'on';

      const payload = {
        prompt: String(fd.get('prompt') || '').trim(),
        truth: String(fd.get('truth') || '').trim(),
        difficulty: String(fd.get('difficulty') || ''),
        origin_policy: originType,
        credit: String(fd.get('credit') || '').trim(),
        not_plagiarism: fd.get('not_plagiarism') === 'on',
        allow_public: allowPublic,
        notes: String(fd.get('notes') || '').trim(),
        client_hint: getClientHint(),
      };

      if (
        !payload.prompt ||
        !payload.truth ||
        !payload.difficulty ||
        !payload.origin_policy ||
        !payload.not_plagiarism ||
        !payload.allow_public
      ) {
        this.showError('必須項目と確認チェックを入力してください。');
        return;
      }

      this.submitBtn.disabled = true;
      try {
        const res = await fetch(this.gasUrl, {
          mode: 'no-cors',
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify(payload),
        });

        if (res.type !== 'opaque') {
          const json = (await res.json().catch(() => ({ ok: res.ok }))) as {
            ok?: boolean;
            error?: string;
          };
          if (!res.ok || json.ok === false) {
            throw new Error(json.error || '送信に失敗しました。');
          }
        }

        sessionStorage.setItem(LAST_SENT_KEY, String(Date.now()));
        this.form.reset();
        this.form.hidden = true;
        this.doneBox.hidden = false;
      } catch (err) {
        this.showError(err instanceof Error ? err.message : '送信に失敗しました。');
      } finally {
        this.submitBtn.disabled = false;
      }
    });
  }

  private showError(message: string): void {
    this.errorBox.textContent = message;
    this.errorBox.hidden = false;
  }
}