// ========== Service Worker - 批量处理引擎 ==========

async function exec(tabId, fn, args=[]) {
  const r = await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', args, func: fn });
  return r?.[0]?.result;
}

async function closeTab(tabId) {
  try { await chrome.tabs.remove(tabId); } catch(e) {}
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

// 在列表页点编辑打开新标签页，返回编辑页 tab
async function openEditTab(listTabId, goodsId) {
  const result = await exec(listTabId, (gid) => {
    const rows = document.querySelectorAll('tr');
    for (const row of rows) {
      if (!row.textContent.includes(String(gid))) continue;
      const editLink = Array.from(row.querySelectorAll('a')).find(a => a.textContent.trim() === '编辑');
      if (!editLink) continue;
      editLink.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
      return { clicked: true };
    }
    return { clicked: false };
  }, [goodsId]);

  if (!result?.clicked) return null;

  for (let i = 0; i < 40; i++) {
    const tabs = await chrome.tabs.query({});
    const t = tabs.find(t => t.url?.includes('goods_add') && t.url?.includes(String(goodsId)));
    if (t) return t;
    await sleep(500);
  }
  return null;
}

async function processOne(goodsId, day, senderTabId) {
  const editTab = await openEditTab(senderTabId, goodsId);
  if (!editTab) return { ok: false, error: '无法打开编辑页（请确认商品在当前页可见）' };

  try {
    // 等预售区渲染（最多 80 秒）
    const waitOk = await exec(editTab.id, (targetDay) => new Promise(resolve => {
      let tries = 0;
      const check = () => {
        if (document.querySelector('input[data-testid="beast-core-datePicker-htmlInput"]')) {
          resolve(true); return;
        }
        if (++tries > 160) { resolve(false); return; }
        setTimeout(check, 500);
      };
      check();
    }), [day]);

    if (!waitOk) {
      await closeTab(editTab.id);
      return { ok: false, error: '预售区加载超时' };
    }

    // 选日期 + 提交
    const opResult = await exec(editTab.id, (targetDay) => new Promise(resolve => {
      const r = { ok: false, steps: [] };

      // 1. 打开日历
      const input = document.querySelector('input[data-testid="beast-core-datePicker-htmlInput"]');
      if (!input) { resolve(r); return; }
      input.click();

      setTimeout(() => {
        // 2. 选日期：优先 outOfMonth（下月），其次当月非禁用
        const trySelect = () => {
          let cell = document.querySelector(`[class*="RPR_outOfMonth"][title="${targetDay}"]`);
          if (!cell) cell = document.querySelector(`[class*="RPR_cell"]:not([class*="RPR_disabled"])[title="${targetDay}"]`);
          if (cell) { cell.click(); r.steps.push('day_' + targetDay); return true; }
          return false;
        };

        if (!trySelect()) {
          // 没找到 → 点右箭头切到下个月再试
          const rightArrow = document.querySelector('[data-testid="beast-core-icon-right"]');
          if (rightArrow) { rightArrow.click(); r.steps.push('next_month'); }
          setTimeout(() => {
            trySelect();
            doSubmit();
          }, 1000);
        } else {
          doSubmit();
        }

        function doSubmit() {
          // 3. 提交
          setTimeout(() => {
            const btn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === '提交' && !b.disabled);
            if (!btn) { r.steps.push('no_btn'); resolve(r); return; }
            btn.click();
            r.steps.push('submitted');

            // 4. 检查跳转
            let checks = 0;
            const iv = setInterval(() => {
              if (location.href.includes('success') || location.href.includes('goods_detail')) {
                r.ok = true; r.steps.push('succeed'); clearInterval(iv); resolve(r);
              }
              if (++checks > 15) { clearInterval(iv); r.steps.push('stayed:' + location.href.split('?')[0]); resolve(r); }
            }, 500);
          }, 1000);
        }
      }, 1500);
    }), [day]);

    await closeTab(editTab.id);
    return opResult || { ok: false, error: '无结果' };

  } catch (e) {
    await closeTab(editTab.id).catch(()=>{});
    return { ok: false, error: e.message };
  }
}

// ========== 消息监听 ==========
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'startBatch') {
    const tabId = sender.tab?.id;
    (async () => {
      const ids = request.ids, day = request.day;
      const results = { total: ids.length, success: 0, failed: 0, errors: [] };
      for (let i = 0; i < ids.length; i++) {
        chrome.storage.local.set({ pddBatchProgress: { msg: `${i+1}/${ids.length}` } });
        const r = await processOne(ids[i], day, tabId);
        if (r?.ok) results.success++;
        else results.failed++, results.errors.push(`#${ids[i]}: ${r?.error || (r?.steps||[]).join('|')}`);
        await sleep(1000);
      }
      chrome.storage.local.set({ pddBatchProgress: { done: true }, pddBatchResult: results });
      sendResponse(results);
    })();
    return true;
  }
});
