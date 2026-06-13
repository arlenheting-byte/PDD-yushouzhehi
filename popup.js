// ========== 弹窗 - 批量修改预售时间 ==========
const $ = id => document.getElementById(id);
const statusDiv = $('status'), resultDiv = $('result');
const showStatus = (m, t) => { statusDiv.textContent = m; statusDiv.className = `status-${t}`; statusDiv.style.display = 'block'; };

const ruleType = $('ruleType'), fdg = $('fixedDateGroup'), dg = $('daysGroup'), wg = $('weeksGroup');
const fdi = $('fixedDate'), doff = $('daysOffset'), woff = $('weeksOffset');

// 日期控件
ruleType.onchange = () => {
  const v = ruleType.value;
  fdg.style.display = v==='fixed'?'block':'none'; dg.style.display = v==='days'?'block':'none'; wg.style.display = v==='weeks'?'block':'none';
  updatePreview();
};
[fdi, doff, woff].forEach(el => el.oninput = updatePreview);

function calcDate() {
  const n = new Date(), v = ruleType.value;
  if (v==='fixed') { if (!fdi.value) return null; const d=new Date(fdi.value); d.setHours(23,59,59); return d; }
  if (v==='days') { const d=new Date(n); d.setDate(n.getDate()+parseInt(doff.value,10)); d.setHours(23,59,59); return d; }
  if (v==='weeks') { const d=new Date(n); d.setDate(n.getDate()+parseInt(woff.value,10)*7); d.setDate(d.getDate()+(7-d.getDay())%7); d.setHours(23,59,59); return d; }
  return null;
}
function updatePreview() {
  const d = calcDate();
  $('preview').querySelector('strong').textContent = d ? fmtDate(d) : '--';
}
function fmtDate(d) { return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; }

const dd = new Date(); dd.setDate(dd.getDate()+7); fdi.value = fmtDate(dd);
updatePreview();

// 获取选中数量
async function updateSelectedCount() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab.url?.includes('mms.pinduoduo.com')) { $('selectedCount').textContent = '0'; return; }
    const r = await chrome.tabs.sendMessage(tab.id, { action: 'getSelectedIds' });
    $('selectedCount').textContent = r?.ids?.length || 0;
  } catch(e) { $('selectedCount').textContent = '?'; }
}

$('refreshCount').onclick = updateSelectedCount;
updateSelectedCount();

// 执行
$('executeBtn').onclick = async () => {
  const targetDate = calcDate();
  if (!targetDate) { showStatus('请先设置时间', 'error'); return; }
  const day = parseInt(fmtDate(targetDate).split('-')[2], 10);

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab.url?.includes('mms.pinduoduo.com')) { showStatus('请在商品列表页使用', 'error'); return; }

  showStatus('获取选中商品...', 'info');
  let ids;
  try {
    const r = await chrome.tabs.sendMessage(tab.id, { action: 'getSelectedIds' });
    ids = r?.ids || [];
  } catch(e) { showStatus('❌ 无法连接页面，请刷新后重试', 'error'); return; }
  if (ids.length === 0) { showStatus('❌ 请先在页面勾选商品', 'error'); return; }

  $('executeBtn').disabled = true;
  showStatus(`已发送 ${ids.length} 个到后台处理...`, 'info');

  chrome.runtime.sendMessage({ action: 'startBatch', ids, day }, (results) => {
    $('executeBtn').disabled = false;
    const msg = `${results.success} 成功 / ${results.failed} 失败`;
    showStatus(msg, results.success > 0 ? 'success' : 'error');
    if (results.errors?.length) {
      resultDiv.style.display = 'block';
      resultDiv.style.background = '#ffebee';
      resultDiv.style.color = '#c62828';
      resultDiv.textContent = results.errors.slice(0, 10).join('\n');
    }
  });
};
