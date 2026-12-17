/*
* AI bridge for this static GitHub Pages site.
*
* The exported Next.js frontend calls POST /api/heming and
* POST /api/interpret, but GitHub Pages cannot run those server routes.
* This script intercepts those two calls in the browser and talks
* directly to Google Gemini with the visitor's own free API key
* (BYOK). The key is stored only in this browser's localStorage and
* is sent only to generativelanguage.googleapis.com. No key is ever
* committed to the repository or sent to any other server.
*
* Get a free key: https://aistudio.google.com/apikey
* Manage the saved key with the "AI 密钥" button, or in the console:
* ziweiSetGeminiKey() -- set / replace / clear (empty input clears)
*/
(function () {
"use strict";
if (window.__ziweiAiBridge) return;
window.__ziweiAiBridge = true;

var KEY_STORAGE = "ziwei_gemini_api_key";
var MODELS = ["gemini-3.5-flash-lite", "gemini-2.5-flash-lite"];
var nativeFetch = window.fetch.bind(window);

function getKey() {
try { return (localStorage.getItem(KEY_STORAGE) || "").trim();}
catch (e) { return "";}
}
function setKey(k) {
try {
if (k) localStorage.setItem(KEY_STORAGE, k.trim());
else localStorage.removeItem(KEY_STORAGE);
} catch (e) { /* private mode etc. */}
}

function askKey() {
var msg =
"合盘 / AI 解读需要你自己的免费 Gemini API 密钥。\n\n" +
"获取：打开 aistudio.google.com/apikey 登录 Google 账号，点「Create API key」复制。\n\n" +
"密钥只保存在你这台设备的浏览器里，只发送给 Google，不会上传到本站或任何其他服务器。\n\n" +
"把密钥粘贴到下面（留空取消）：";
var k = window.prompt(msg, "");
if (k && k.trim()) { setKey(k); return k.trim();}
return "";
}

window.ziweiSetGeminiKey = function () {
var cur = getKey();
var k = window.prompt(
cur
? "已保存 Gemini 密钥（" + cur.slice(0, 4) + "…）。粘贴新密钥替换，留空并确定则清除："
: "粘贴你的免费 Gemini API 密钥（aistudio.google.com/apikey 获取），只保存在本机浏览器：",
""
);
if (k === null) return;
setKey(k);
window.alert(k.trim()? "密钥已保存到本机浏览器。": "密钥已清除。");
};

function addKeyButton() {
if (!document.body || document.getElementById("ziwei-ai-key-btn")) return;
var b = document.createElement("button");
b.id = "ziwei-ai-key-btn";
b.type = "button";
b.textContent = "AI 密钥";
b.title = "设置合盘 / AI 解读用的 Gemini 密钥（仅存本机浏览器）";
b.style.cssText =
"position:fixed;right:14px;bottom:14px;z-index:9999;padding:8px 14px;" +
"border-radius:999px;border:1px solid rgba(200,160,60,.55);" +
"background:rgba(10,14,24,.85);color:#e8c877;font-size:12px;" +
"letter-spacing:.15em;cursor:pointer;backdrop-filter:blur(6px)";
b.addEventListener("click", window.ziweiSetGeminiKey);
document.body.appendChild(b);
}
if (document.readyState === "loading") {
document.addEventListener("DOMContentLoaded", addKeyButton);
} else {
addKeyButton();
}

function sseResponse(text) {
var body =
"data: " + JSON.stringify({ delta: { text: text}}) + "\n" +
"data: [DONE]\n";
return new Response(body, {
status: 200,
headers: { "Content-Type": "text/event-stream; charset=utf-8"}
});
}

function compact(obj, limit) {
var s;
try { s = JSON.stringify(obj);} catch (e) { s = String(obj);}
if (!s) return "{}";
return s.length > limit? s.slice(0, limit) + "…(截断)": s;
}

function hemingPrompt(payload) {
var q = payload && payload.question? String(payload.question): "";
return [
"你是紫微斗数合盘分析师，采用倪海厦体系的解读口径。用简体中文回答，",
"只依据下面两张命盘的 JSON 数据分析，不要编造盘中没有的星曜或宫位；",
"数据缺失的方面直接说明无法判断。结论要具体、敢下判断，同时给出可操作的相处建议。",
"最后加一句：以上为传统命理视角的参考，不构成人生决策依据。",
"",
"",
compact(payload && payload.chartA, 28000),
"",
"",
compact(payload && payload.chartB, 28000),
"",
q
? "" + q + "\n请围绕追问作答，先给结论，再用双方命盘证据说明。"
: [
"请按以下结构输出合盘分析（用 Markdown 小标题）：",
"**** 一句话结论 + 匹配度评分（0-100，说明扣分项）。",
"**** 各自命宫主星、性格底色、人生主轴。",
"**** 双方夫妻宫星曜与对方命宫的对应关系，缘分深浅与相处模式。",
"**** 最合拍的点、最容易摩擦的点，各举盘面依据。",
"**** 三个维度分别判断是否互补。",
"**** 结合大限流年，指出未来几年两人的感情关键期（数据不足则说明）。",
"**** 3-5 条具体建议。"
].join("\n")
].join("\n");
}

function interpretPrompt(payload) {
var messages = (payload && payload.messages) || [];
var lines = messages.map(function (m) {
return (m.role === "assistant"? "助手": "用户") + "：" + String(m.content || "");
});
return [
"你是紫微斗数解读师，采用倪海厦体系的解读口径。用简体中文回答，",
"只依据下面命盘 JSON 与对话内容，不要编造盘中没有的星曜或宫位。",
"",
"",
compact(payload && payload.chart, 28000),
"",
"",
lines.join("\n\n") || "请解读这张命盘。"
].join("\n");
}

async function callGemini(key, prompt) {
var lastErr = null;
for (var i = 0; i < MODELS.length; i++) {
var url =
"https://generativelanguage.googleapis.com/v1beta/models/" +
MODELS[i] + ":streamGenerateContent?alt=sse";
var resp;
try {
resp = await nativeFetch(url, {
method: "POST",
headers: {
"Content-Type": "application/json",
"x-goog-api-key": key
},
body: JSON.stringify({
contents: [{ role: "user", parts: [{ text: prompt}]}],
generationConfig: { maxOutputTokens: 8192}
})
});
} catch (e) {
throw new Error("network");
}
if (resp.ok && resp.body) return resp;
var detail = "";
try { detail = (await resp.text()).slice(0, 300);} catch (e) {}
lastErr = new Error("http-" + resp.status + " " + detail);
// Model retired / not found: try the fallback model.
if (resp.status!== 404) throw lastErr;
}
throw lastErr || new Error("unknown");
}

function transformStream(geminiResp) {
var reader = geminiResp.body.getReader();
var decoder = new TextDecoder();
var encoder = new TextEncoder();
var buffer = "";
var stream = new ReadableStream({
async pull(controller) {
for (;;) {
var chunk = await reader.read();
if (chunk.done) {
controller.enqueue(encoder.encode("data: [DONE]\n"));
controller.close();
return;
}
buffer += decoder.decode(chunk.value, { stream: true});
var lines = buffer.split("\n");
buffer = lines.pop() || "";
var out = "";
for (var i = 0; i < lines.length; i++) {
var line = lines[i].replace(/\r$/, "");
if (line.indexOf("data: ")!== 0) continue;
var data = line.slice(6);
if (data === "[DONE]") continue;
try {
var json = JSON.parse(data);
var parts =
(json.candidates &&
json.candidates[0] &&
json.candidates[0].content &&
json.candidates[0].content.parts) || [];
for (var j = 0; j < parts.length; j++) {
if (parts[j].text) {
out +=
"data: " +
JSON.stringify({ delta: { text: parts[j].text}}) +
"\n";
}
}
} catch (e) { /* partial line, ignore */}
}
if (out) {
controller.enqueue(encoder.encode(out));
return;
}
}
},
cancel: function () { try { reader.cancel();} catch (e) {}}
});
return new Response(stream, {
status: 200,
headers: { "Content-Type": "text/event-stream; charset=utf-8"}
});
}

async function handleAi(path, init) {
var payload = {};
try { payload = JSON.parse((init && init.body) || "{}");} catch (e) {}

var key = getKey() || askKey();
if (!key) {
return sseResponse(
"还没有设置 Gemini 密钥，所以暂时无法生成分析。\n\n" +
"1. 打开 aistudio.google.com/apikey，用 Google 账号免费创建一个 API 密钥；\n" +
"2. 回到本页点右下角「AI 密钥」按钮粘贴保存（只存在你这台设备的浏览器里）；\n" +
"3. 再点「开始合盘分析」即可。\n\n" +
"密钥不会上传到本站，也不会写进网站代码。"
);
}

var prompt =
path.indexOf("/api/heming")!== -1
? hemingPrompt(payload)
: interpretPrompt(payload);

try {
var resp = await callGemini(key, prompt);
return transformStream(resp);
} catch (e) {
var msg = String((e && e.message) || e);
if (/http-(400|401|403)/.test(msg)) {
setKey("");
return sseResponse(
"Gemini 密钥无效或无权限，已清除本机保存的密钥。" +
"请到 aistudio.google.com/apikey 重新创建免费密钥，点右下角「AI 密钥」粘贴后再试。"
);
}
if (/http-429/.test(msg)) {
return sseResponse(
"Gemini 免费额度暂时用完（429）。等一会儿再试，或到 AI Studio 查看额度。"
);
}
if (msg === "network") {
return sseResponse(
"连不上 Google Gemini 接口（网络问题）。" +
"国内网络通常需要开代理 / VPN 才能直连 Google，确认网络后重试。"
);
}
return sseResponse("AI 分析失败：" + msg.slice(0, 200) + "\n请稍后重试。");
}
}

window.fetch = function (input, init) {
var url = "";
try {
url = typeof input === "string"? input: (input && input.url) || "";
} catch (e) {}
var path = url;
try { path = new URL(url, window.location.href).pathname;} catch (e) {}
if (path === "/api/heming" || path === "/api/interpret") {
return handleAi(path, init || {});
}
return nativeFetch(input, init);
};
})();
