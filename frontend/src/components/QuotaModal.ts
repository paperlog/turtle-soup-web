import { getGoogleLoginUrl, startCheckout } from '../api';

const bonusNotice =
  '初回Googleログインで追加回答券50枚を付与します（重複付与なし）。';

export function openQuotaModal(params: {
  reason: 'LOGIN_REQUIRED' | 'QUOTA_EXCEEDED';
  remainingFree: number;
  extraCredits: number;
}): void {
  document.getElementById('quota-modal')?.remove();

  const overlay = document.createElement('div');
  overlay.id = 'quota-modal';
  overlay.style.cssText =
    'position:fixed;inset:0;background:rgba(0,0,0,0.6);display:flex;align-items:center;justify-content:center;z-index:9999;padding:16px;';

  const isLoginNeeded = params.reason === 'LOGIN_REQUIRED';
  const title = isLoginNeeded ? '無料回答券（1日10枚）に達しました' : '本日の回答券がなくなりました';
  const description = isLoginNeeded
    ? `Googleログインすると無料回答券が1日20枚に増えます（追加回答券も利用可能）。${bonusNotice}`
    : `無料回答券残数: ${params.remainingFree} / 追加回答券残数: ${params.extraCredits}。150円で500枚パックを購入できます。`;

  overlay.innerHTML = `
    <div style="background:#18181b;color:#f4f4f5;border:1px solid #3f3f46;border-radius:12px;max-width:420px;width:100%;padding:20px;box-sizing:border-box;">
      <h2 style="margin:0 0 8px;font-size:18px;">${title}</h2>
      <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#d4d4d8;">${description}</p>
      <div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;">
        <button id="quota-close-btn" type="button" style="padding:8px 14px;border-radius:8px;border:1px solid #52525b;background:transparent;color:#e4e4e7;cursor:pointer;">閉じる</button>
        ${
          isLoginNeeded
            ? `<a href="${getGoogleLoginUrl()}" style="padding:8px 14px;border-radius:8px;background:#2563eb;color:#fff;text-decoration:none;font-weight:600;">Googleでログイン</a>`
            : `<button id="quota-buy-btn" type="button" style="padding:8px 14px;border-radius:8px;background:#16a34a;color:#fff;border:none;font-weight:600;cursor:pointer;">150円で500枚購入</button>`
        }
      </div>
    </div>
  `;

  document.body.appendChild(overlay);

  overlay.querySelector('#quota-close-btn')?.addEventListener('click', () => overlay.remove());
  overlay.querySelector('#quota-buy-btn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    btn.disabled = true;
    btn.textContent = '決済ページへ移動中...';
    try {
      const url = await startCheckout();
      window.location.href = url;
    } catch {
      btn.disabled = false;
      btn.textContent = '150円で500枚購入';
      alert('決済ページの開始に失敗しました。時間をおいて再試行してください。');
    }
  });
}