// 存储录制的请求数据
let recordedRequests = [];
let isRecording = false;
let selectedRequestIds = new Set();

function makeRecordId() {
    return `${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

function ensureRecordId(record) {
    if (!record) return null;
    if (!record.__recordId) record.__recordId = makeRecordId();
    return record.__recordId;
}

function normalizeRequest(devtoolsRequest) {
    const record = {
        __recordId: makeRecordId(),
        createdAt: Date.now(),
        request: {
            method: devtoolsRequest?.request?.method,
            url: devtoolsRequest?.request?.url,
            headers: devtoolsRequest?.request?.headers || [],
            queryString: devtoolsRequest?.request?.queryString || [],
            // XHR/Fetch 的 body 通常在 postData 里（如果有）
            postData: devtoolsRequest?.request?.postData,
            postDataParams: devtoolsRequest?.request?.postDataParams || []
        },
        response: {
            status: devtoolsRequest?.response?.status,
            headers: devtoolsRequest?.response?.headers || [],
            content: null,
            contentEncoding: null
        }
    };

    // 异步获取 response body（如果可用）
    try {
        if (typeof devtoolsRequest?.getContent === 'function') {
            devtoolsRequest.getContent((content, encoding) => {
                record.response.content = content;
                record.response.contentEncoding = encoding;
                // 更新存储
                chrome.storage.local.set({ recordedRequests: recordedRequests });
                // 更新UI
                updateResponseDataInUI(record.__recordId, content);
            });
        }
    } catch (e) {
        // ignore
    }

    return record;
}

// 从存储中加载已有数据（可选）
chrome.storage.local.get({ recordedRequests: [] }, function(result) {
    recordedRequests = result.recordedRequests;
    // 默认全不选；如需“默认全选”，可在这里把所有 id 加进 selectedRequestIds
    selectedRequestIds = new Set();
    renderRequestList();
});

// 监听网络请求（仅在录制开启时）
chrome.devtools.network.onRequestFinished.addListener(function(request) {
    if (!isRecording) return;

    // 过滤规则：只录制 XHR/Fetch 请求，且排除非 API 的静态资源
    // 可以根据需要修改过滤逻辑，例如只录制特定域名
    const url = request.request.url;
    const isAPI = url.includes('/api/') || url.endsWith('.json') || url.includes('your-api-domain.com');
    const isXHR = request._resourceType === 'xhr' || request._resourceType === 'fetch';
    
    // 简单的过滤：排除图片、css、js 等（可根据实际情况调整）
    const excludeExtensions = ['.png', '.jpg', '.jpeg', '.gif', '.css', '.js', '.ico', '.svg'];
    const shouldExclude = excludeExtensions.some(ext => url.includes(ext));
    
    if (!shouldExclude && (isAPI || isXHR)) {
        // 规范化为可序列化对象，确保包含 request body / response body
        const record = normalizeRequest(request);
        recordedRequests.push(record);
        // 可选：立即保存到存储
        chrome.storage.local.set({ recordedRequests: recordedRequests });
        // 更新 UI 列表
        addRequestToList(record);
    }
});

// UI 元素
const startBtn = document.getElementById('startRecording');
const stopBtn = document.getElementById('stopRecording');
//const exportBtn = document.getElementById('exportJSON');
const clearBtn = document.getElementById('clearRecord');
const sendBtn = document.getElementById('sendToPlatform');
const statusSpan = document.getElementById('status');
const requestListDiv = document.getElementById('requestList');
const sendModeScenarioRadio = document.getElementById('sendModeScenario');
const sendModeSingleRadio = document.getElementById('sendModeSingle');
const scenarioNameInput = document.getElementById('scenarioName');

function getSendMode() {
    if (sendModeSingleRadio && sendModeSingleRadio.checked) return 'single';
    return 'scenario';
}

function defaultStepName(req, index) {
    const method = req?.request?.method || 'REQUEST';
    const url = req?.request?.url || '';
    return `${index + 1}. ${method} ${url}`;
}

// “用例辨识”是必传字段，用于测试平台标记创建人/来源；两种模式都需要
if (scenarioNameInput) scenarioNameInput.placeholder = '中文姓名（必填，用于标记创建人）';

startBtn.addEventListener('click', () => {
    isRecording = true;
    statusSpan.textContent = '录制中...';
    // 可选：清空之前的记录
/*     recordedRequests = [];
    selectedRequestIds = new Set();
    chrome.storage.local.set({ recordedRequests: [] });
    requestListDiv.innerHTML = ''; */
});

stopBtn.addEventListener('click', () => {
    isRecording = false;
    statusSpan.textContent = '已停止';
});

clearBtn.addEventListener('click', () => {
    //清空之前的记录
    recordedRequests = [];
    selectedRequestIds = new Set();
    chrome.storage.local.set({ recordedRequests: [] });
    requestListDiv.innerHTML = '';
});

// 导出 JSON 文件
/* exportBtn.addEventListener('click', () => {
    const dataStr = JSON.stringify(recordedRequests, null, 2);
    const blob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `recorded_requests_${new Date().toISOString()}.json`;
    a.click();
    URL.revokeObjectURL(url);
}); */

// 发送到测试平台（需配置你的 API 地址）
sendBtn.addEventListener('click', async () => {
    const platformApiUrl = 'http://cspt.trial.cpsdc.com.cn/MktPerRestWECHAT/autotest/autotestcase/generate'; // 替换为实际地址
    try {
        const selectedRequests = recordedRequests.filter(r => selectedRequestIds.has(ensureRecordId(r)));
        if (selectedRequests.length === 0) {
            alert('请先勾选要上传的接口');
            return;
        }

        const sendMode = getSendMode();
        const caseIdentifier = (scenarioNameInput?.value || '').trim();
        if (!caseIdentifier) {
            alert('请填写用例辨识（必填）');
            return;
        }
        
        const interface = selectedRequests.map(item => ({
            request: item.request,
            response: item.response
          }));

        const payload = {
            mode: sendMode,
            caseIdentifier:caseIdentifier,
            // 兼容字段：若平台仍按 requests 接收，可继续使用
            interface: interface,
            };
       
            chrome.devtools.inspectedWindow.eval(
                `console.log(${JSON.stringify('[API Recorder] sendToPlatform summary:')}, ${JSON.stringify(payload)})`
            );

        const response = await fetch(platformApiUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json',"token":123456789 },
            body: JSON.stringify(payload)
        });
        if (response.ok) {
            const data = await response.json();
            if(data.retCode ==1){
                alert('发送成功！');
            }else {
                alert('发送失败：' + data.retMessage);
            }
        } else {
            alert('发送失败：' + response.status);
        }
    } catch (error) {
        alert('发送出错：' + error.message);
    }
});

// 渲染请求列表（完整渲染）
function renderRequestList() {
    requestListDiv.innerHTML = '';
    recordedRequests.forEach(req => addRequestToList(req));
}

// 添加单个请求到列表（增量添加）
function addRequestToList(request) {
    const recordId = ensureRecordId(request);
    const item = document.createElement('div');
    item.className = 'request-item';
    
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'request-select';
    checkbox.checked = selectedRequestIds.has(recordId);
    checkbox.addEventListener('click', (e) => {
        e.stopPropagation();
        if (checkbox.checked) selectedRequestIds.add(recordId);
        else selectedRequestIds.delete(recordId);
    });

    const methodSpan = document.createElement('span');
    methodSpan.className = 'method';
    methodSpan.textContent = request.request.method;
    
    const urlSpan = document.createElement('span');
    urlSpan.className = 'url';
    // 截断长 URL
    let url = request.request.url;
    //if (url.length > 60) url = url.substring(0, 60) + '...';
    urlSpan.textContent = url;
    
    const statusSpan = document.createElement('span');
    statusSpan.className = 'status';
    statusSpan.textContent = request.response ? request.response.status : 'pending';
    
    const detailsDiv = document.createElement('div');
    detailsDiv.className = 'request-details';
    detailsDiv.setAttribute('data-record-id', recordId);
    
    // Tab按钮区域
    const tabButtonsDiv = document.createElement('div');
    tabButtonsDiv.className = 'tab-buttons';
    
    const requestTabBtn = document.createElement('button');
    requestTabBtn.className = 'tab-btn active';
    requestTabBtn.textContent = '请求详情';
    
    const responseTabBtn = document.createElement('button');
    responseTabBtn.className = 'tab-btn';
    responseTabBtn.textContent = '返回详情';
    
    tabButtonsDiv.appendChild(requestTabBtn);
    tabButtonsDiv.appendChild(responseTabBtn);
    
    // 请求tab内容
    const requestTabContent = document.createElement('div');
    requestTabContent.className = 'tab-content active';
    requestTabContent.id = `request-${recordId}`;
    
    // 请求参数
    const requestParamsDiv = document.createElement('div');
    requestParamsDiv.className = 'detail-section';
    let paramsContent = '';
    if (request.request.queryString && request.request.queryString.length > 0) {
        paramsContent += 'Query Parameters:\n' + formatParams(request.request.queryString) + '\n\n';
    }
    if (request.request.postData) {
        paramsContent += formatJsonOrText(request.request.postData.text || JSON.stringify(request.request.postData, null, 2));
    } else if (request.request.postDataParams && request.request.postDataParams.length > 0) {
        paramsContent += formatParams(request.request.postDataParams);
    }
    requestParamsDiv.innerHTML = `
        <div class="detail-title">请求参数 (Request Parameters)</div>
        <div class="detail-content">${paramsContent || '无'}</div>
    `;
    
    // 请求头
    const requestHeadersDiv = document.createElement('div');
    requestHeadersDiv.className = 'detail-section';
    requestHeadersDiv.innerHTML = `
        <div class="detail-title">请求头 (Request Headers)</div>
        <div class="detail-content">${formatHeaders(request.request.headers)}</div>
    `;
    
    requestTabContent.appendChild(requestParamsDiv);
    requestTabContent.appendChild(requestHeadersDiv);
    
    // 返回tab内容
    const responseTabContent = document.createElement('div');
    responseTabContent.className = 'tab-content';
    responseTabContent.id = `response-${recordId}`;
    
    // 响应头
    const responseHeadersDiv = document.createElement('div');
    responseHeadersDiv.className = 'detail-section';
    responseHeadersDiv.innerHTML = `
        <div class="detail-title">响应头 (Response Headers)</div>
        <div class="detail-content">${request.response ? formatHeaders(request.response.headers) : '无'}</div>
    `;
    
    // 响应数据
    const responseDataDiv = document.createElement('div');
    responseDataDiv.className = 'detail-section';
    const responseContent = request.response && request.response.content !== null ? formatJsonOrText(request.response.content) : (request.response ? '加载中...' : '无');
    responseDataDiv.innerHTML = `
        <div class="detail-title">响应数据 (Response Data)</div>
        <div class="detail-content">${responseContent}</div>
    `;
    
    responseTabContent.appendChild(responseDataDiv);
    responseTabContent.appendChild(responseHeadersDiv);
    
    // Tab切换逻辑
    requestTabBtn.addEventListener('click', () => {
        requestTabBtn.classList.add('active');
        responseTabBtn.classList.remove('active');
        requestTabContent.classList.add('active');
        responseTabContent.classList.remove('active');
    });
    
    responseTabBtn.addEventListener('click', () => {
        responseTabBtn.classList.add('active');
        requestTabBtn.classList.remove('active');
        responseTabContent.classList.add('active');
        requestTabContent.classList.remove('active');
    });
    
    detailsDiv.appendChild(tabButtonsDiv);
    detailsDiv.appendChild(requestTabContent);
    detailsDiv.appendChild(responseTabContent);
    
    // 添加点击URL展开详情的事件
    urlSpan.addEventListener('click', (e) => {
        e.stopPropagation();
        if (detailsDiv.style.display === 'none' || detailsDiv.style.display === '') {
            detailsDiv.style.display = 'block';
        } else {
            detailsDiv.style.display = 'none';
        }
    });
    
    item.appendChild(methodSpan);
    item.appendChild(urlSpan);
    item.appendChild(statusSpan);
    item.appendChild(checkbox);
    item.appendChild(detailsDiv);
    
    requestListDiv.appendChild(item);
}

// 初始渲染
renderRequestList();

// 辅助函数：格式化headers
function formatHeaders(headers) {
    if (!headers || headers.length === 0) return '无';
    return headers.map(h => `${h.name}: ${h.value}`).join('\n');
}

// 辅助函数：格式化params
function formatParams(params) {
    if (!params || params.length === 0) return '无';
    return params.map(p => `${p.name}: ${p.value}`).join('\n');
}

// 辅助函数：格式化JSON或文本
function formatJsonOrText(content) {
    if (!content) return '无';
    try {
        const parsed = JSON.parse(content);
        return JSON.stringify(parsed, null, 2);
    } catch (e) {
        return content;
    }
}

// 更新UI中的响应数据
function updateResponseDataInUI(recordId, content) {
    const responseTab = document.getElementById(`response-${recordId}`);
    if (responseTab) {
        const detailSections = responseTab.querySelectorAll('.detail-section');
        // 响应数据是第一个section（索引0）
        if (detailSections.length >= 1) {
            const responseDataSection = detailSections[0];
            const contentDiv = responseDataSection.querySelector('.detail-content');
            if (contentDiv) {
                contentDiv.textContent = formatJsonOrText(content) || '无';
            }
        }
    }
}
