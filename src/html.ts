export const publicPage = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>短链接生成 - Sub-Web Shortlink</title>
    <script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>
    <style>
        body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; max-width: 640px; margin: 2rem auto; padding: 0 1rem; background: #f4f4f5; color: #18181b; }
        .card { background: white; padding: 2rem; border-radius: 0.5rem; box-shadow: 0 1px 3px 0 rgb(0 0 0 / 0.1); }
        h1 { margin-top: 0; text-align: center; }
        .hint { font-size: 0.875rem; color: #6b7280; text-align: center; margin-bottom: 1.25rem; }
        .form-group { margin-bottom: 1rem; }
        label { display: block; margin-bottom: 0.5rem; font-weight: 500; }
        input[type="url"], input[type="text"], input[type="datetime-local"] { width: 100%; padding: 0.5rem; border: 1px solid #d4d4d8; border-radius: 0.25rem; box-sizing: border-box; font-size: 1rem; }
        button { width: 100%; background: #000; color: white; padding: 0.75rem; border: none; border-radius: 0.25rem; font-weight: 600; cursor: pointer; font-size: 1rem; }
        button:hover { background: #27272a; }
        #result { margin-top: 1rem; padding: 1rem; background: #ecfdf5; border: 1px solid #059669; color: #065f46; border-radius: 0.25rem; display: none; word-break: break-all; }
        #error { margin-top: 1rem; padding: 1rem; background: #fef2f2; border: 1px solid #dc2626; color: #991b1b; border-radius: 0.25rem; display: none; }
        .cf-turnstile { margin-top: 1rem; display: flex; justify-content: center; }
        .api-block { margin-top: 2rem; padding: 1rem; background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 0.375rem; font-size: 0.875rem; }
        .api-block code, .api-block pre { background: #111827; color: #e5e7eb; padding: 0.5rem; border-radius: 0.25rem; display: block; overflow-x: auto; white-space: pre-wrap; word-break: break-all; }
        .api-block h3 { margin: 0 0 0.5rem; font-size: 1rem; }
    </style>
</head>
<body>
    <div class="card">
        <h1>短链接生成</h1>
        <p class="hint">用于 sub-web-modify 订阅短链 / 通用短链服务</p>
        <form id="createForm">
            <div class="form-group">
                <label for="url">目标链接</label>
                <input type="url" id="url" name="url" required maxlength="8000" placeholder="https://example.com/very/long/url">
            </div>
            <div class="form-group">
                <label for="slug">自定义短码（可选）</label>
                <input type="text" id="slug" name="slug" minlength="3" maxlength="64" placeholder="my-slug" pattern="[a-zA-Z0-9-_]+" title="仅允许字母、数字、横线和下划线">
            </div>
            <div class="form-group">
                <label for="expires">过期时间（可选）</label>
                <input type="datetime-local" id="expires" name="expires">
            </div>

            <div class="cf-turnstile" data-sitekey="YOUR_TURNSTILE_SITE_KEY_HERE"></div>

            <button type="submit">生成短链接</button>
        </form>
        <div id="result"></div>
        <div id="error"></div>

        <div class="api-block">
            <h3>给 sub-web-modify 使用</h3>
            <p>在订阅转换页面的「短链选择」中，填入本站根地址（即 <code>https://&lt;your-worker-host&gt;</code>），sub-web-modify 会自动调用 <code>/short</code> 接口生成短链。</p>
            <p>API 兼容 MyURLs 风格：</p>
            <pre>POST /short
Content-Type: multipart/form-data

longUrl=&lt;base64(targetUrl)&gt;
shortKey=&lt;optional custom suffix&gt;

=&gt; { "Code": 1, "Message": "", "ShortUrl": "https://host/abc123" }</pre>
        </div>
    </div>

    <script>
        document.getElementById('createForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            const resultDiv = document.getElementById('result');
            const errorDiv = document.getElementById('error');
            resultDiv.style.display = 'none';
            errorDiv.style.display = 'none';

            const formData = new FormData(e.target);
            const data = Object.fromEntries(formData.entries());

            try {
                const res = await fetch('/api/create', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(data)
                });
                const json = await res.json();

                if (res.ok) {
                    resultDiv.textContent = '生成成功！' + window.location.origin + '/' + json.slug;
                    resultDiv.style.display = 'block';
                    e.target.reset();
                    if (window.turnstile) window.turnstile.reset();
                } else {
                    throw new Error(json.error || '生成失败');
                }
            } catch (err) {
                errorDiv.textContent = err.message;
                errorDiv.style.display = 'block';
            }
        });
    </script>
</body>
</html>`;

export const adminPage = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>短链接管理 - Sub-Web Shortlink Admin</title>
    <style>
        body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; max-width: 1100px; margin: 2rem auto; padding: 0 1rem; background: #f4f4f5; color: #18181b; }
        .card { background: white; padding: 1.5rem; border-radius: 0.5rem; box-shadow: 0 1px 3px 0 rgb(0 0 0 / 0.1); margin-bottom: 1rem; }
        h1 { margin-top: 0; }
        table { width: 100%; border-collapse: collapse; margin-top: 1rem; font-size: 0.9rem; }
        th, td { padding: 0.65rem 0.5rem; text-align: left; border-bottom: 1px solid #e4e4e7; vertical-align: middle; }
        th { background: #f4f4f5; font-weight: 600; }
        .status-active { color: #059669; font-weight: 600; }
        .status-paused { color: #d97706; font-weight: 600; }
        .status-disabled { color: #dc2626; font-weight: 600; }
        button { padding: 0.25rem 0.55rem; border: 1px solid #d4d4d8; background: white; border-radius: 0.25rem; cursor: pointer; font-size: 0.825rem; margin-right: 0.2rem; }
        button:hover { background: #f4f4f5; }
        .btn-delete { color: #dc2626; border-color: #fca5a5; }
        .btn-delete:hover { background: #fef2f2; }
        input[type="password"], input[type="text"], input[type="url"], input[type="datetime-local"] { padding: 0.5rem; border: 1px solid #d4d4d8; border-radius: 0.25rem; }
        #login-overlay { position: fixed; top: 0; left: 0; right: 0; bottom: 0; background: rgba(0,0,0,0.8); display: flex; align-items: center; justify-content: center; z-index: 100; }
        .login-box { background: white; padding: 2rem; border-radius: 0.5rem; width: 320px; }
        .controls { display: flex; gap: 0.5rem; align-items: center; }
        .btn-primary { background: #000; color: white; border: none; }
        .btn-primary:hover { background: #27272a; }
        .qr-code { text-align: center; margin: 1rem 0; }
        .qr-code img { max-width: 150px; }
        .pill { display: inline-block; padding: 0.05rem 0.45rem; border-radius: 999px; font-size: 0.75rem; background: #eef2ff; color: #4338ca; }
        .pill.web { background: #ecfeff; color: #0e7490; }
        .pill.admin { background: #fef9c3; color: #854d0e; }
    </style>
</head>
<body>
    <div id="login-overlay">
        <div class="login-box">
            <h2>管理员登录</h2>
            <form id="loginForm">
                <div style="margin-bottom: 1rem;">
                    <label>密码</label>
                    <input type="password" id="password" required style="width: 100%; box-sizing: border-box;">
                </div>
                <div id="2fa-group" style="margin-bottom: 1rem; display: none;">
                    <label>2FA 验证码</label>
                    <input type="text" id="2fa_code" style="width: 100%; box-sizing: border-box;" placeholder="123456" pattern="[0-9]*">
                </div>
                <button type="submit" class="btn-primary" style="width: 100%;">登录</button>
                <div id="login-error" style="color: red; margin-top: 0.5rem; display: none;"></div>
            </form>
        </div>
    </div>

    <div class="card">
        <div style="display: flex; justify-content: space-between; align-items: center;">
            <h1>短链接管理</h1>
            <div>
                <button onclick="toggleSettings()">设置</button>
                <button onclick="logout()">登出</button>
            </div>
        </div>

        <div id="settings-panel" style="display: none; margin-bottom: 1.5rem; padding: 1rem; background: #fff; border: 1px solid #e4e4e7; border-radius: 0.5rem;">
            <h3 style="margin-top: 0;">2FA 双因子认证</h3>
            <div id="2fa-status-section"></div>

            <hr style="margin: 1rem 0; border: 0; border-top: 1px solid #e4e4e7;">

            <h3 style="margin-top: 0;">Telegram 通知</h3>
            <div id="tg-not-configured" style="display: none; color: #d97706; margin-bottom: 1rem;">
                未配置 Telegram Bot Token 或 Chat ID。
            </div>
            <div id="tg-configured" style="display: none;">
                <div style="margin-bottom: 0.5rem;">
                    <label><input type="checkbox" id="tg_create"> 创建短链时通知</label>
                </div>
                <div style="margin-bottom: 0.5rem;">
                    <label><input type="checkbox" id="tg_login"> 管理员登录时通知</label>
                </div>
                <div style="margin-bottom: 0.5rem;">
                    <label><input type="checkbox" id="tg_update"> 更新/删除短链时通知</label>
                </div>
                <div style="margin-top: 1rem;">
                    <button onclick="saveConfig()" class="btn-primary">保存通知设置</button>
                    <button onclick="testTg()">发送测试消息</button>
                </div>
            </div>
        </div>

        <div style="margin-bottom: 1.5rem; padding: 1rem; background: #f9fafb; border-radius: 0.5rem; border: 1px solid #e5e7eb;">
            <h3 style="margin-top: 0;">手动创建短链</h3>
            <form id="adminCreateForm" style="display: grid; grid-template-columns: 2fr 1fr 1fr auto auto; gap: 0.5rem; align-items: end;">
                <div>
                    <label style="display: block; margin-bottom: 0.25rem; font-size: 0.875rem;">目标链接</label>
                    <input type="url" name="url" required maxlength="8000" placeholder="https://example.com" style="width: 100%; padding: 0.5rem; box-sizing: border-box;">
                </div>
                <div>
                    <label style="display: block; margin-bottom: 0.25rem; font-size: 0.875rem;">短码（可选）</label>
                    <input type="text" name="slug" placeholder="custom-slug" style="width: 100%; padding: 0.5rem; box-sizing: border-box;">
                </div>
                <div>
                    <label style="display: block; margin-bottom: 0.25rem; font-size: 0.875rem;">过期时间</label>
                    <input type="datetime-local" name="expires" style="width: 100%; padding: 0.5rem; box-sizing: border-box;">
                </div>
                <label style="font-size: 0.875rem;"><input type="checkbox" name="interstitial"> 跳转页</label>
                <button type="submit" class="btn-primary" style="padding: 0.5rem 1rem; height: 38px;">创建</button>
            </form>
        </div>

        <div id="error-msg" style="color: red; margin-bottom: 1rem;"></div>
        <div class="controls">
            <input type="text" id="search" placeholder="搜索短码或目标链接..." style="padding: 0.5rem; min-width: 280px;">
            <button onclick="loadLinks()">刷新</button>
        </div>
        <table>
            <thead>
                <tr>
                    <th>短码</th>
                    <th>目标</th>
                    <th>来源</th>
                    <th>访问</th>
                    <th>创建</th>
                    <th>过期</th>
                    <th>状态</th>
                    <th>跳转页</th>
                    <th>操作</th>
                </tr>
            </thead>
            <tbody id="links-body"></tbody>
        </table>
        <div style="margin-top: 1rem; display: flex; justify-content: center; gap: 1rem;">
            <button onclick="prevPage()">上一页</button>
            <span id="page-indicator">第 1 页</span>
            <button onclick="nextPage()">下一页</button>
        </div>
    </div>

    <script>
        function escapeHtml(unsafe) {
            if (unsafe === null || unsafe === undefined) return '';
            return String(unsafe)
                .replace(/&/g, "&amp;")
                .replace(/</g, "&lt;")
                .replace(/>/g, "&gt;")
                .replace(/"/g, "&quot;")
                .replace(/'/g, "&#039;");
        }

        let currentPage = 1;
        let token = localStorage.getItem('admin_token');

        if (token) {
            document.getElementById('login-overlay').style.display = 'none';
            loadLinks();
            loadConfig();
        }

        document.getElementById('loginForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            const password = document.getElementById('password').value;
            const code = document.getElementById('2fa_code').value;
            const errorDiv = document.getElementById('login-error');
            errorDiv.style.display = 'none';

            try {
                const res = await fetch('/api/admin/login', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ password, code })
                });
                const data = await res.json();

                if (res.ok && data.token) {
                    token = data.token;
                    localStorage.setItem('admin_token', token);
                    document.getElementById('login-overlay').style.display = 'none';
                    loadLinks();
                    loadConfig();
                } else if (res.status === 401 && data.error === '2fa_required') {
                    document.getElementById('2fa-group').style.display = 'block';
                    errorDiv.textContent = '请输入 2FA 验证码';
                    errorDiv.style.display = 'block';
                } else {
                    throw new Error(data.error || '登录失败');
                }
            } catch (err) {
                errorDiv.textContent = err.message;
                errorDiv.style.display = 'block';
            }
        });

        document.getElementById('adminCreateForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            const formData = new FormData(e.target);
            const data = Object.fromEntries(formData.entries());
            data.interstitial = formData.has('interstitial');

            try {
                const res = await apiCall('/api/admin/create', 'POST', data);
                if (res.success) {
                    alert('已创建短链: ' + res.slug);
                    e.target.reset();
                    loadLinks();
                } else {
                    alert('错误: ' + res.error);
                }
            } catch (err) {
                alert('失败: ' + err.message);
            }
        });

        function logout() {
            localStorage.removeItem('admin_token');
            location.reload();
        }

        function toggleSettings() {
            const el = document.getElementById('settings-panel');
            el.style.display = el.style.display === 'none' ? 'block' : 'none';
        }

        async function apiCall(endpoint, method = 'GET', body = null) {
            const headers = {};
            if (token) headers['Authorization'] = 'Bearer ' + token;
            if (body) headers['Content-Type'] = 'application/json';

            const res = await fetch(endpoint, {
                method,
                headers,
                body: body ? JSON.stringify(body) : null
            });

            if (res.status === 401) {
                logout();
                throw new Error('未授权');
            }
            return res.json();
        }

        async function loadConfig() {
            try {
                const conf = await apiCall('/api/admin/config');
                if (conf.has_tg) {
                    document.getElementById('tg-configured').style.display = 'block';
                    document.getElementById('tg_create').checked = !!conf.tg_notify_create;
                    document.getElementById('tg_login').checked = !!conf.tg_notify_login;
                    document.getElementById('tg_update').checked = !!conf.tg_notify_update;
                } else {
                    document.getElementById('tg-not-configured').style.display = 'block';
                }
                render2FASection(conf.admin_2fa_enabled);
            } catch (e) {
                console.error('Failed to load config', e);
            }
        }

        function render2FASection(enabled) {
            const container = document.getElementById('2fa-status-section');
            if (enabled) {
                container.innerHTML = \`
                    <div style="color: #059669; font-weight: bold; margin-bottom: 0.5rem;">2FA 已启用</div>
                    <button onclick="disable2FA()" class="btn-delete">关闭 2FA</button>
                \`;
            } else {
                container.innerHTML = \`
                    <div style="color: #6b7280; margin-bottom: 0.5rem;">2FA 未启用</div>
                    <button onclick="setup2FA()" class="btn-primary">启用 2FA</button>
                    <div id="2fa-setup-area" style="display:none; margin-top: 1rem; border-top: 1px dashed #ccc; padding-top: 1rem;"></div>
                \`;
            }
        }

        async function setup2FA() {
            try {
                const res = await apiCall('/api/admin/2fa/setup', 'POST');
                const area = document.getElementById('2fa-setup-area');
                area.style.display = 'block';
                area.innerHTML = \`
                    <p>1. 使用 Google Authenticator 扫描下方二维码：</p>
                    <div class="qr-code">
                        <img src="https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=\${encodeURIComponent(res.otpauth)}" />
                    </div>
                    <div style="margin: 1rem 0; padding: 0.5rem; background: #f3f4f6; border-radius: 4px; display: flex; align-items: center; justify-content: space-between;">
                        <div>
                            <span style="font-size: 0.8rem; color: #6b7280; display: block;">手动输入密钥：</span>
                            <code id="secret-code" style="font-size: 1rem; font-weight: bold;">\${res.secret}</code>
                        </div>
                        <button onclick="copySecret()" style="background: white; border: 1px solid #d1d5db; padding: 0.25rem 0.5rem; font-size: 0.8rem;">复制</button>
                    </div>
                    <p>2. 输入验证码以确认：</p>
                    <input type="text" id="verify_code" placeholder="123456" style="width: 150px;">
                    <button onclick="enable2FA('\${res.secret}')" class="btn-primary">验证并启用</button>
                \`;
            } catch (e) {
                alert('错误: ' + e.message);
            }
        }

        function copySecret() {
            const secret = document.getElementById('secret-code').innerText;
            navigator.clipboard.writeText(secret).then(() => alert('已复制密钥'));
        }

        async function enable2FA(secret) {
            const code = document.getElementById('verify_code').value;
            if (!code) return alert('请输入验证码');
            try {
                const res = await apiCall('/api/admin/2fa/enable', 'POST', { secret, code });
                if (res.success) {
                    alert('2FA 已启用');
                    loadConfig();
                } else {
                    alert('错误: ' + res.error);
                }
            } catch (e) {
                alert('错误: ' + e.message);
            }
        }

        async function disable2FA() {
            const password = prompt('请输入管理员密码以关闭 2FA：');
            if (!password) return;
            try {
                const res = await apiCall('/api/admin/2fa/disable', 'POST', { password });
                if (res.success) {
                    alert('2FA 已关闭');
                    loadConfig();
                } else {
                    alert('错误: ' + res.error);
                }
            } catch (e) {
                alert('错误: ' + e.message);
            }
        }

        async function saveConfig() {
            try {
                const data = {
                    tg_notify_create: document.getElementById('tg_create').checked,
                    tg_notify_login: document.getElementById('tg_login').checked,
                    tg_notify_update: document.getElementById('tg_update').checked
                };
                const res = await apiCall('/api/admin/config', 'POST', data);
                if (res.success) alert('已保存');
                else alert('错误: ' + res.error);
            } catch (e) {
                alert('失败: ' + e.message);
            }
        }

        async function testTg() {
            try {
                const res = await apiCall('/api/admin/test-tg', 'POST', {});
                if (res.success) alert('已发送测试消息');
                else alert('错误: ' + res.error);
            } catch (e) {
                alert('失败: ' + e.message);
            }
        }

        function formatDate(ts) {
            if (!ts) return '永久';
            return new Date(ts).toLocaleString();
        }

        function sourceBadge(source) {
            const s = source || 'sub-web';
            const cls = s === 'web' ? 'pill web' : s === 'admin' ? 'pill admin' : 'pill';
            return '<span class="' + cls + '">' + escapeHtml(s) + '</span>';
        }

        async function loadLinks() {
            try {
                const search = document.getElementById('search').value;
                const data = await apiCall(\`/api/admin/links?page=\${currentPage}&search=\${encodeURIComponent(search)}\`);
                const tbody = document.getElementById('links-body');
                tbody.innerHTML = '';

                data.links.forEach(link => {
                    const row = document.createElement('tr');
                    const safeSlug = escapeHtml(link.slug);
                    const safeUrl = escapeHtml(link.url);
                    const safeStatus = escapeHtml(link.status);

                    row.innerHTML = \`
                        <td><a href="/\${safeSlug}" target="_blank">\${safeSlug}</a></td>
                        <td title="\${safeUrl}" style="max-width: 260px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">\${safeUrl}</td>
                        <td>\${sourceBadge(link.source)}</td>
                        <td>\${link.visit_count}</td>
                        <td>\${formatDate(link.created_at)}</td>
                        <td>\${formatDate(link.expires_at)}</td>
                        <td><span class="status-\${safeStatus}">\${safeStatus}</span></td>
                        <td>\${link.interstitial ? '是' : '否'}</td>
                        <td>
                            <button onclick="toggleStatus('\${safeSlug}', '\${safeStatus}')">
                                \${link.status === 'active' ? '暂停' : link.status === 'paused' ? '禁用' : '启用'}
                            </button>
                            <button onclick="toggleInterstitial('\${safeSlug}', \${link.interstitial})">
                                \${link.interstitial ? '直跳' : '跳转页'}
                            </button>
                            <button class="btn-delete" onclick="deleteLink('\${safeSlug}')">删除</button>
                        </td>
                    \`;
                    tbody.appendChild(row);
                });

                document.getElementById('page-indicator').textContent = '第 ' + currentPage + ' 页';
            } catch (err) {
                document.getElementById('error-msg').textContent = err.message;
            }
        }

        async function toggleStatus(slug, currentStatus) {
            const newStatus = currentStatus === 'active' ? 'paused' : currentStatus === 'paused' ? 'disabled' : 'active';
            await apiCall('/api/admin/update', 'POST', { slug, status: newStatus });
            loadLinks();
        }

        async function toggleInterstitial(slug, currentVal) {
            await apiCall('/api/admin/update', 'POST', { slug, interstitial: !currentVal });
            loadLinks();
        }

        async function deleteLink(slug) {
            if (!confirm('确认删除？')) return;
            await apiCall('/api/admin/delete', 'POST', { slug });
            loadLinks();
        }

        function prevPage() { if (currentPage > 1) { currentPage--; loadLinks(); } }
        function nextPage() { currentPage++; loadLinks(); }
    </script>
</body>
</html>`;

export const interstitialPage = (url: string) => {
    const safeUrl = url.replace(/"/g, '&quot;');
    return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>正在跳转...</title>
    <style>
        body { font-family: sans-serif; display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100vh; background: #f4f4f5; text-align: center; margin: 0; }
        .card { background: white; padding: 2rem; border-radius: 0.5rem; box-shadow: 0 1px 3px 0 rgb(0 0 0 / 0.1); max-width: 90vw; }
        .btn { display: inline-block; background: #000; color: white; padding: 0.75rem 1.5rem; text-decoration: none; border-radius: 0.25rem; margin-top: 1rem; }
        .target { font-weight: bold; color: #059669; word-break: break-all; }
    </style>
</head>
<body>
    <div class="card">
        <h1>即将跳转</h1>
        <p>您将访问以下地址：</p>
        <p class="target">${safeUrl}</p>
        <p id="timer">5 秒后自动跳转...</p>
        <a href="${safeUrl}" class="btn">立即前往</a>
    </div>
    <script>
        let count = 5;
        const timer = document.getElementById('timer');
        const interval = setInterval(() => {
            count--;
            timer.textContent = count + ' 秒后自动跳转...';
            if (count <= 0) {
                clearInterval(interval);
                window.location.href = "${safeUrl}";
            }
        }, 1000);
    </script>
</body>
</html>`;
};

export const maintenancePage = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
    <meta charset="UTF-8">
    <title>链接已暂停</title>
    <style>body{font-family:sans-serif;text-align:center;padding:2rem;}</style>
</head>
<body>
    <h1>链接已暂停</h1>
    <p>该短链接已被管理员暂停，请稍后再试。</p>
</body>
</html>`;
