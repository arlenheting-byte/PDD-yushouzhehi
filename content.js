// ========== 拼多多批量修改预售时间 - Content Script ==========

function getSelectedGoodsIds() {
  const ids = [];
  document.querySelectorAll('input[type="checkbox"]').forEach(cb => {
    if (!cb.checked || cb.closest('th')) return;
    const row = cb.closest('tr');
    if (!row) return;
    const m = row.textContent.match(/ID[:：]\s*(\d+)/);
    if (m) ids.push(m[1]);
  });
  return [...new Set(ids)];
}

// ===== 获取商品当前预售时间 =====
async function getCurrentPresaleTime(goodsId) {
  try {
    const resp = await fetch('https://mms.pinduoduo.com/glide/v2/mms/query/commit/on_shop/detail', {
      method: 'POST', credentials: 'include',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ goods_id: parseInt(goodsId) })
    });
    const data = await resp.json();
    if (data.success && data.result) {
      const goods = data.result;
      if (goods.is_pre_sale === 1 && goods.pre_sale_time) {
        const pt = goods.pre_sale_time;
        let date;
        if (typeof pt === 'number' && pt > 1e11) {
          date = new Date(pt);
        } else if (typeof pt === 'number') {
          date = new Date(pt * 1000);
        } else {
          date = new Date(pt);
        }
        if (!isNaN(date.getTime()) && date.getFullYear() > 2020) return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
      }
      return '非预售';
    }
    return '获取失败';
  } catch(e) {
    return '获取失败';
  }
}

// ===== 页面内日期选择弹窗 =====
async function showDatePicker(ids) {
  const old = document.getElementById('__pdd_modal');
  if (old) old.remove();

  // 异步获取第一个商品的当前预售时间
  const presaleTimePromise = getCurrentPresaleTime(ids[0]);

  const overlay = document.createElement('div');
  overlay.id = '__pdd_modal';
  overlay.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.4);z-index:999999;display:flex;align-items:center;justify-content:center;';

  overlay.innerHTML = `
    <div style="background:#fff;border-radius:12px;padding:24px;width:360px;box-shadow:0 8px 32px rgba(0,0,0,0.2);font-family:-apple-system,sans-serif;">
      <h3 style="margin:0 0 4px;font-size:18px;color:#e02e24;">⚡ 批量设置预售时间</h3>
      <p style="margin:0 0 12px;font-size:13px;color:#999;">已选中 <strong>${ids.length}</strong> 个商品</p>
      <div style="margin-bottom:8px;padding:6px 8px;background:#f5f5f5;border-radius:4px;font-size:12px;color:#666;">
        当前预售时间：<strong id="__pdd_current" style="color:#333;">加载中...</strong>
      </div>
      <div style="margin-bottom:12px;">
        <label style="display:block;font-size:13px;font-weight:500;margin-bottom:6px;color:#333;">设置新预售截止日期</label>
        <input type="date" id="__pdd_date" value="${defaultDate()}" style="width:100%;padding:8px 12px;border:1px solid #ddd;border-radius:6px;font-size:13px;box-sizing:border-box;">
      </div>
      <div id="__pdd_progress" style="display:none;padding:10px;background:#e3f2fd;border-radius:6px;font-size:13px;color:#1565c0;margin-bottom:12px;"></div>
      <div id="__pdd_result" style="display:none;padding:10px;border-radius:6px;font-size:12px;margin-bottom:12px;max-height:200px;overflow-y:auto;white-space:pre-wrap;"></div>
      <div style="display:flex;gap:8px;justify-content:flex-end;">
        <button id="__pdd_cancel" style="padding:8px 24px;border:1px solid #ddd;border-radius:6px;background:#fff;cursor:pointer;font-size:13px;">取消</button>
        <button id="__pdd_start" style="padding:8px 24px;border:none;border-radius:6px;background:#e02e24;color:#fff;cursor:pointer;font-size:13px;font-weight:500;">▶ 开始批量设置</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);

  // 填充当前预售时间
  const currentEl = document.getElementById('__pdd_current');
  const presaleTime = await presaleTimePromise;
  currentEl.textContent = presaleTime;

  document.getElementById('__pdd_cancel').onclick = () => overlay.remove();
  overlay.onclick = (e) => { if (e.target === overlay) overlay.remove(); };

  document.getElementById('__pdd_start').onclick = async () => {
    const date = document.getElementById('__pdd_date').value;
    if (!date) return;
    const day = parseInt(date.split('-')[2], 10);

    const startBtn = document.getElementById('__pdd_start');
    const progressDiv = document.getElementById('__pdd_progress');
    const resultDiv = document.getElementById('__pdd_result');
    startBtn.disabled = true; startBtn.textContent = '处理中...';
    document.getElementById('__pdd_cancel').style.display = 'none';
    progressDiv.style.display = 'block';

    // 通过 background 处理
    chrome.runtime.sendMessage({ action: 'startBatch', ids, day }, (results) => {
      progressDiv.style.display = 'none';
      resultDiv.style.display = 'block';
      const color = results.success > 0 ? '#2e7d32' : '#c62828';
      resultDiv.style.background = results.success > 0 ? '#e8f5e9' : '#ffebee';
      resultDiv.style.color = color;
      resultDiv.innerHTML = `<strong>${results.success} 成功 / ${results.failed} 失败</strong>`;
      if (results.errors?.length > 0) {
        resultDiv.innerHTML += '\n' + results.errors.slice(0, 15).join('\n');
      }
      startBtn.textContent = '关闭';
      startBtn.onclick = () => overlay.remove();
    });
  };
}

function defaultDate() {
  const d = new Date(); d.setDate(d.getDate() + 7);
  return d.toISOString().split('T')[0];
}

// ===== 注入按钮 =====
function injectButton() {
  if (document.getElementById('__pdd_presale_btn')) return;
  const refBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('批量取消预售'));
  if (!refBtn) return;

  const btn = document.createElement('button');
  btn.id = '__pdd_presale_btn';
  btn.textContent = '批量设置预售时间';
  btn.style.cssText = 'margin:0 4px;padding:4px 12px;background:#e02e24;color:#fff;border:none;border-radius:4px;cursor:pointer;font-size:12px;white-space:nowrap;';
  btn.onmouseenter = () => btn.style.background = '#c52920';
  btn.onmouseleave = () => btn.style.background = '#e02e24';
  btn.onclick = () => {
    const ids = getSelectedGoodsIds();
    if (ids.length === 0) {
      const tip = document.createElement('div');
      tip.style.cssText = 'position:fixed;top:20px;left:50%;transform:translateX(-50%);background:#ffebee;color:#c62828;padding:10px 20px;border-radius:8px;z-index:999999;font-size:13px;box-shadow:0 2px 12px rgba(0,0,0,0.15);';
      tip.textContent = '请先在商品列表中勾选要修改的商品';
      document.body.appendChild(tip);
      setTimeout(() => tip.remove(), 3000);
      return;
    }
    showDatePicker(ids);
  };
  refBtn.parentElement.insertBefore(btn, refBtn.nextSibling);
}

// ===== 在商品行显示预售截止日期 =====
let presaleDisplayRunning = false;

async function displayPresaleDates() {
  if (presaleDisplayRunning) return;
  presaleDisplayRunning = true;

  // 找所有带"预售"标签且还没显示时间的行
  const rows = document.querySelectorAll('tr');
  for (const row of rows) {
    if (row.querySelector('[class*="__pdd_date_display"]')) continue; // 已显示

    const presaleTag = Array.from(row.querySelectorAll('span')).find(s => s.textContent.trim() === '预售');
    if (!presaleTag) continue;

    // 提取 goods_id
    const idMatch = row.textContent.match(/ID[:：]\s*(\d+)/);
    if (!idMatch) continue;

    const goodsId = idMatch[1];

    // 创建显示元素
    const dateDisplay = document.createElement('span');
    dateDisplay.className = '__pdd_date_display';
    dateDisplay.style.cssText = 'color:#e02e24;font-size:11px;margin-left:4px;';
    dateDisplay.textContent = '⏳';
    presaleTag.parentElement?.insertBefore(dateDisplay, presaleTag.nextSibling);

    // 获取预售时间
    try {
      const resp = await fetch('https://mms.pinduoduo.com/glide/v2/mms/query/commit/on_shop/detail', {
        method: 'POST', credentials: 'include',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ goods_id: parseInt(goodsId) })
      });
      const data = await resp.json();
      if (data.success && data.result && data.result.is_pre_sale === 1 && data.result.pre_sale_time) {
        const pt = data.result.pre_sale_time;
        let date;
        if (typeof pt === 'number' && pt > 1e11) {
          date = new Date(pt); // 毫秒级时间戳
        } else if (typeof pt === 'number') {
          date = new Date(pt * 1000); // 秒级时间戳 (1.7e9~2e9)
        } else {
          date = new Date(pt);
        }
        if (!isNaN(date.getTime()) && date.getFullYear() > 2020) {
          dateDisplay.textContent = `截${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
        } else {
          dateDisplay.textContent = '';
        }
      } else {
        dateDisplay.textContent = '';
      }
    } catch(e) {
      dateDisplay.textContent = '';
    }

    // 间隔，避免 API 限流
    await new Promise(r => setTimeout(r, 800));
  }

  presaleDisplayRunning = false;
}

// ===== 消息监听 =====
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'getSelectedIds') { sendResponse({ ids: getSelectedGoodsIds() }); return true; }
  if (request.action === 'diagnose') {
    sendResponse({
      ids: getSelectedGoodsIds(),
      buttons: Array.from(document.querySelectorAll('button')).map(b => b.textContent.trim()).filter(t => t.length > 0 && t.length < 30)
    });
    return true;
  }
  if (request.action === 'testApi') { sendResponse({ goodsId: getSelectedGoodsIds()[0] || null }); return true; }
});

// ===== 初始化 =====
if (window.location.href.includes('goods_list')) {
  injectButton();

  // 监听页面变化：重新注入按钮 + 显示预售时间
  const observer = new MutationObserver(() => {
    if (!document.getElementById('__pdd_presale_btn')) injectButton();
    displayPresaleDates();
  });
  observer.observe(document.body, { childList: true, subtree: true });

  // 页面加载后延迟显示预售时间
  setTimeout(displayPresaleDates, 3000);
  setTimeout(displayPresaleDates, 8000);
}

console.log('拼多多批量修改预售时间插件已加载');
