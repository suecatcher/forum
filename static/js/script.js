/**
 * 校园论坛核心逻辑脚本 (修正版 V2.0)
 * 修复了登录成功却提示未知错误的问题
 */

// === 1. 基础配置与工具函数 ===

const API_BASE = "/api";

function fileToBase64(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = () => resolve(reader.result);
        reader.onerror = error => reject(error);
    });
}

function getEl(id) {
    let el = document.getElementById(id);
    if (!el) {
        const backupId = id.includes('-input') ? id.replace('-input', '') : id + '-input';
        el = document.getElementById(backupId);
    }
    return el;
}

// === 2. 全局状态管理 ===

let currentUser = null;
try {
    const userStr = localStorage.getItem('forum_current_user');
    if (userStr && userStr !== "undefined") {
        currentUser = JSON.parse(userStr);
    }
} catch (e) {
    console.error("读取用户状态失败", e);
    localStorage.removeItem('forum_current_user');
}

document.addEventListener('DOMContentLoaded', () => {
    checkLoginState();
    setupTheme();
    bindGlobalEvents();

    const path = window.location.pathname;
    
    if (path.includes('publish.html')) {
        initPublishPage();
    } else if (path.includes('profile.html')) {
        initProfilePage();
    } else if (path.includes('post-detail.html')) {
        initDetailPage();
    } else {
        initHomePage(); 
    }

    initAuthModal(); 
});

// === 3. 认证模块 (登录/注册) ===

function initAuthModal() {
    const modal = document.getElementById('login-modal');
    if (!modal) return; 

    const form = document.getElementById('login-form');
    if (!form) return;

    if (!document.querySelector('.auth-switch')) {
        const switchBtn = document.createElement('div');
        switchBtn.className = 'auth-switch';
        switchBtn.style.marginTop = '15px';
        switchBtn.style.textAlign = 'center';
        switchBtn.style.fontSize = '0.9rem';
        switchBtn.innerHTML = '没有账号？ <span style="color:#3b82f6;cursor:pointer;text-decoration:underline">去注册</span>';
        form.appendChild(switchBtn);

        let isRegisterMode = false;
        
        // Use event delegation to avoid multiple listeners
        switchBtn.addEventListener('click', (e) => {
            if (e.target.tagName === 'SPAN') {
                isRegisterMode = !isRegisterMode;
                const titleEl = modal.querySelector('h2');
                if(titleEl) titleEl.innerText = isRegisterMode ? "注册新账号" : "欢迎回来";
                switchBtn.innerHTML = isRegisterMode 
                    ? '已有账号？ <span style="color:#3b82f6;cursor:pointer;text-decoration:underline">去登录</span>' 
                    : '没有账号？ <span style="color:#3b82f6;cursor:pointer;text-decoration:underline">去注册</span>';
            }
        });
    }

    form.onsubmit = async (e) => {
        e.preventDefault();
        
        const usernameEl = getEl('username-input') || getEl('username');
        const passwordEl = form.querySelector('input[type="password"]');
        
        if (!usernameEl || !passwordEl) return alert("表单项缺失");

        const username = usernameEl.value;
        const password = passwordEl.value;
        
        const titleText = modal.querySelector('h2') ? modal.querySelector('h2').innerText : "";
        const isRegister = titleText.includes("注册");
        const endpoint = isRegister ? '/register' : '/login';

        try {
            const res = await fetch(API_BASE + endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username, password })
            });
            
            const data = await res.json();
            
            // === 核心修正点 ===
            // 只要包含 username 字段，或者 success=true，都视为成功
            const isSuccess = 
                data.success === true || 
                data.message === 'success' || 
                (data.user && !data.error) ||
                (data.username && !data.error); // <--- 这一行兼容了你的后端

            if (isSuccess) {
                if (isRegister) {
                    // Auto-login after successful registration
                    // Note: For better security, should use token-based auth
                    alert("注册成功，正在自动登录...");
                    try {
                        const loginRes = await fetch(API_BASE + '/login', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ username, password })
                        });
                        const loginData = await loginRes.json();
                        if (loginData.username && !loginData.error) {
                            const userData = { 
                                username: loginData.username, 
                                avatar: loginData.avatar, 
                                bio: loginData.bio 
                            };
                            localStorage.setItem('forum_current_user', JSON.stringify(userData));
                            location.reload();
                        } else {
                            alert("自动登录失败，请手动登录");
                            location.reload();
                        }
                    } catch (err) {
                        console.error(err);
                        alert("自动登录失败，请手动登录");
                        location.reload();
                    }
                } else {
                    const userData = data.user || { 
                        username: data.username, 
                        avatar: data.avatar, 
                        bio: data.bio 
                    };
                    localStorage.setItem('forum_current_user', JSON.stringify(userData));
                    alert(`欢迎回来，${userData.username}`);
                    location.reload();
                }
            } else {
                alert("操作失败: " + (data.message || data.error || "未知错误"));
            }
        } catch (err) {
            console.error(err);
            alert("服务器连接失败，请检查后端是否启动。");
        }
    };
}

// === 4. 首页逻辑 (帖子列表) ===

async function initHomePage() {
    await renderPosts('all');

    const filters = document.querySelectorAll('#category-filter li');
    if (filters) {
        filters.forEach(li => {
            li.addEventListener('click', function() {
                document.querySelectorAll('#category-filter li').forEach(el => el.classList.remove('active'));
                this.classList.add('active');
                const category = this.getAttribute('data-category');
                renderPosts(category);
            });
        });
    }
}

async function renderPosts(category) {
    const container = document.getElementById('post-list');
    if (!container) return;
    
    container.innerHTML = '<p style="padding:20px;text-align:center;color:#666;">正在加载精彩内容...</p>';

    try {
        let url = API_BASE + '/posts';
        if (category && category !== 'all') {
            url += `?category=${encodeURIComponent(category)}`;
        }

        const res = await fetch(url);
        const posts = await res.json();

        container.innerHTML = ''; 
        
        if (!posts || posts.length === 0) {
            container.innerHTML = '<div style="padding:40px;text-align:center;color:#999;background:#fff;border-radius:8px;">该板块暂时没有帖子，快来发布第一条吧！</div>';
            return;
        }

        posts.forEach(post => {
            const imageHtml = post.image ? 
                `<div style="width:100%;height:160px;overflow:hidden;border-radius:6px;margin-top:10px;">
                    <img src="${post.image}" style="width:100%;height:100%;object-fit:cover;">
                 </div>` : '';
            
            const div = document.createElement('div');
            div.className = 'card post-item';
            div.style.cursor = 'pointer';
            
            div.onclick = () => window.location.href = `post-detail.html?id=${post.id}`;
            
            div.innerHTML = `
                <div class="post-header" style="display:flex;justify-content:space-between;margin-bottom:8px;">
                    <div style="display:flex; align-items:center; gap:8px;">
                        <img src="${post.authorAvatar || 'https://ui-avatars.com/api/?name=User'}" style="width:24px;height:24px;border-radius:50%">
                        <span style="font-size:0.9rem;color:#555;">${post.author}</span>
                    </div>
                    <span class="post-tag" style="font-size:0.8rem;background:#eff6ff;color:#3b82f6;padding:2px 6px;border-radius:4px;">${post.category}</span>
                </div>
                <h3 class="post-title" style="margin:0 0 8px 0;font-size:1.1rem;color:#333;">${post.title}</h3>
                <p style="color:#666;font-size:0.9rem;line-height:1.5;margin:0;">${post.content.substring(0, 60)}${post.content.length > 60 ? '...' : ''}</p>
                ${imageHtml}
                <div style="margin-top:12px;font-size:0.8rem;color:#999;display:flex;justify-content:space-between;">
                    <span>${post.date}</span>
                    <span>
                        <i class="fas fa-heart"></i> ${post.likeCount || 0} · 
                        <i class="fas fa-comment"></i> ${post.commentCount || 0}
                    </span>
                </div>
            `;
            container.appendChild(div);
        });
    } catch (err) {
        console.error("加载帖子失败:", err);
        container.innerHTML = '<p style="text-align:center;color:red;">加载失败，请检查后端服务是否启动。</p>';
    }
}

// === 5. 发布页面逻辑 ===

function initPublishPage() {
    if (!currentUser) {
        alert("请先登录再发布帖子！");
        window.location.href = 'index.html';
        return;
    }
    
    const fileInput = getEl('p-image-file'); 
if (fileInput) {
    fileInput.addEventListener('change', async function() {
        const file = this.files[0];
        if (file) {
            if (file.size > 2 * 1024 * 1024) {
                alert("图片太大啦！请上传小于 2MB 的图片。");
                this.value = ''; 
                return;
            }

            const previewArea = document.getElementById('image-preview-area'); 
            const previewImg = document.getElementById('image-preview'); 
            if (previewArea && previewImg) {
                const base64 = await fileToBase64(file);
                previewImg.src = base64;
                previewArea.classList.remove('hidden');
            }
        }
    });
}

    const pubForm = document.getElementById('publishForm');
    if (pubForm) {
        pubForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            
            let imageUrl = null;
            if (fileInput && fileInput.files.length > 0) {
                const formData = new FormData();
                formData.append('file', fileInput.files[0]);
                try {
                    const uploadRes = await fetch(API_BASE + '/upload', { method: 'POST', body: formData });
                    const uploadData = await uploadRes.json();
                    if(uploadData.url) {
                        imageUrl = uploadData.url;
                    } else {
                        alert("图片上传失败: " + (uploadData.error || "未知错误"));
                        return; 
                    }
                } catch(err) {
                    console.error("图片上传请求失败", err);
                    alert("图片上传网络错误");
                    return;
                }
            }
    
            const title = (getEl('p-title') || {}).value;
            const category = (getEl('p-category') || {}).value;
            const content = (getEl('p-content') || {}).value;

            if(!title || !content) return alert("标题和内容不能为空");
    
            const postData = {
                title, category, content,
                image: imageUrl, 
                author: currentUser.username,
                authorAvatar: currentUser.avatar
            };
    
            try {
                const res = await fetch(API_BASE + '/posts', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(postData)
                });
        
                if (res.ok) {
                    alert('发布成功！');
                    window.location.href = 'index.html';
                } else {
                    alert('发布失败，请重试');
                }
            } catch (err) {
                console.error(err);
                alert("发布请求异常");
            }
        });
    }
}

// === 6. 帖子详情页逻辑 ===

async function initDetailPage() {
    const urlParams = new URLSearchParams(window.location.search);
    const postId = urlParams.get('id');

    if (!postId) {
        document.body.innerHTML = '<h1>参数错误</h1>';
        return;
    }

    try {
        const res = await fetch(API_BASE + `/posts/${postId}`);
        if (!res.ok) {
            document.body.innerHTML = '<h1>帖子不存在或已被删除</h1><a href="index.html">返回首页</a>';
            return;
        }
        const post = await res.json();

        const imageHtml = post.image ? `<img src="${post.image}" class="post-image" style="max-width:100%;margin-top:20px;border-radius:8px;box-shadow:0 2px 8px rgba(0,0,0,0.1)">` : '';
        const detailContainer = document.getElementById('detail-post');
        
        // 获取点赞状态
        let likeStatus = { likeCount: 0, isLiked: false };
        try {
            const likeRes = await fetch(API_BASE + `/posts/${postId}/like-status?username=${currentUser ? currentUser.username : ''}`);
            likeStatus = await likeRes.json();
        } catch (err) {
            console.error('获取点赞状态失败:', err);
        }
        
        if(detailContainer) {
            const authorUsername = encodeURIComponent(post.author);
            detailContainer.innerHTML = `
                <div class="post-header" style="border-bottom:1px solid #eee;padding-bottom:15px;margin-bottom:20px">
                    <div style="display:flex;align-items:center;gap:12px">
                        <img src="${post.authorAvatar || 'https://ui-avatars.com/api/?name=User'}" 
                             style="width:40px;height:40px;border-radius:50%;cursor:pointer;" 
                             onclick="window.location.href='user.html?username=${authorUsername}'" 
                             title="查看${post.author}的主页">
                        <div>
                            <div style="font-weight:bold;color:#333;cursor:pointer;" 
                                 onclick="window.location.href='user.html?username=${authorUsername}'"
                                 onmouseover="this.style.color='#3b82f6'" 
                                 onmouseout="this.style.color='#333'">${post.author}</div>
                            <div style="font-size:0.85rem;color:#999">${post.date}</div>
                        </div>
                    </div>
                    <span class="post-tag" style="float:right;background:#e3f2fd;color:#1976d2;padding:4px 10px;border-radius:4px;font-size:0.9rem">${post.category}</span>
                </div>
                <h1 style="margin-bottom:20px;font-size:1.8rem;color:#111">${post.title}</h1>
                <div style="line-height:1.8;font-size:1.1rem;color:#333;white-space:pre-wrap;">${post.content}</div>
                ${imageHtml}
                <div style="margin-top:20px;padding-top:15px;border-top:1px solid #eee;">
                    <button onclick="toggleLike(${postId})" id="like-btn" 
                            style="padding:8px 20px;border:1px solid ${likeStatus.isLiked ? '#ef4444' : '#ddd'};
                                   background:${likeStatus.isLiked ? '#fef2f2' : 'white'};
                                   color:${likeStatus.isLiked ? '#ef4444' : '#666'};
                                   border-radius:6px;cursor:pointer;transition:all 0.2s;">
                        <i class="fas fa-heart"></i> <span id="like-count">${likeStatus.likeCount}</span>
                    </button>
                </div>
            `;
        }

        renderComments(post.comments || []);

        window.submitComment = async function() {
            if (!currentUser) return alert('请先登录才能评论');
            
            const input = getEl('comment-input');
            if (!input || !input.value.trim()) return alert("请输入评论内容");

            const content = input.value;
            
            try {
                await fetch(API_BASE + '/comments', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        post_id: post.id,
                        author: currentUser.username,
                        content: content
                    })
                });
                alert("评论成功");
                location.reload(); 
            } catch (err) {
                console.error(err);
                alert("评论失败");
            }
        };

    } catch (err) {
        console.error(err);
        document.body.innerHTML = '<h1>加载错误</h1>';
    }
}

function renderComments(comments) {
    const list = document.getElementById('comment-list');
    const countEl = document.getElementById('comment-count');
    
    if(countEl) countEl.innerText = comments.length;
    if(!list) return;

    list.innerHTML = '';
    if(comments.length === 0) {
        list.innerHTML = '<p style="color:#999;text-align:center;padding:20px">暂无评论，快来抢沙发</p>';
        return;
    }

    comments.forEach(c => {
        const authorUsername = encodeURIComponent(c.author);
        list.innerHTML += `
            <div style="border-bottom:1px solid #f0f0f0;padding:15px 0">
                <div style="font-size:0.9rem;color:#666;margin-bottom:6px;display:flex;justify-content:space-between">
                    <strong style="cursor:pointer;" 
                            onclick="window.location.href='user.html?username=${authorUsername}'"
                            onmouseover="this.style.color='#3b82f6'" 
                            onmouseout="this.style.color='#666'">${c.author}</strong>
                    <span>${c.date}</span>
                </div>
                <div style="color:#333;line-height:1.5">${c.content}</div>
            </div>
        `;
    });
}

// === 7. 个人中心逻辑 ===

function initProfilePage() {
    if (!currentUser) {
        window.location.href = 'index.html';
        return;
    }

    const nameEl = document.getElementById('profile-username');
    const avatarEl = document.getElementById('current-avatar');
    const bioEl = document.getElementById('profile-bio');

    if(nameEl) nameEl.innerText = currentUser.username;
    if(avatarEl) avatarEl.src = currentUser.avatar || "https://ui-avatars.com/api/?name=User";
    if(bioEl) bioEl.value = currentUser.bio || "";

    // 加载用户的帖子
    loadUserPosts(currentUser.username);
    
    // 加载关注统计
    loadFollowStats(currentUser.username);

const avatarInput = getEl('avatar-input');
if (avatarInput) {
    avatarInput.addEventListener('change', async function() {
        const file = this.files[0];
        if (file) {
            if (file.size > 2 * 1024 * 1024) {
                alert("头像图片太大，请上传小于 2MB 的图片。");
                this.value = '';
                return;
            }

            const base64 = await fileToBase64(file);
            if(avatarEl) avatarEl.src = base64;
        }
    });
}

    const form = document.getElementById('profile-form');
    if (form) {
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            
            const bio = bioEl.value;
            let avatar = currentUser.avatar;
            if (avatarInput.files.length > 0) {
                avatar = await fileToBase64(avatarInput.files[0]);
            }

            try {
                const res = await fetch(API_BASE + '/user/update', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        username: currentUser.username,
                        bio: bio,
                        avatar: avatar
                    })
                });

                if (res.ok) {
                    currentUser.bio = bio;
                    currentUser.avatar = avatar;
                    localStorage.setItem('forum_current_user', JSON.stringify(currentUser));
                    alert("个人资料修改成功！");
                    location.reload();
                } else {
                    alert("修改失败");
                }
            } catch (err) {
                console.error(err);
                alert("网络错误");
            }
        });
    }
}

// 加载用户发布的帖子
async function loadUserPosts(username) {
    const listEl = document.getElementById('my-posts-list');
    if (!listEl) return;

    try {
        const res = await fetch(API_BASE + `/user/${username}/posts`);
        const posts = await res.json();

        if (!posts || posts.length === 0) {
            listEl.innerHTML = '<p style="color:#999;text-align:center;padding:20px;">您还没有发布过帖子</p>';
            return;
        }

        listEl.innerHTML = '';
        posts.forEach(post => {
            const postEl = document.createElement('div');
            postEl.style.padding = '15px';
            postEl.style.borderBottom = '1px solid #eee';
            postEl.style.cursor = 'pointer';
            postEl.style.transition = 'background 0.2s';
            
            postEl.onclick = () => window.location.href = `post-detail.html?id=${post.id}`;
            postEl.onmouseover = () => postEl.style.background = '#f0f9ff';
            postEl.onmouseout = () => postEl.style.background = 'transparent';
            
            const imageThumb = post.image ? 
                `<img src="${post.image}" style="width:60px;height:60px;object-fit:cover;border-radius:4px;margin-left:10px;float:right;">` : '';
            
            postEl.innerHTML = `
                <div style="display:flex;justify-content:space-between;align-items:center;">
                    <div style="flex:1;">
                        <div style="font-weight:bold;color:#333;margin-bottom:5px;">${post.title}</div>
                        <div style="font-size:0.85rem;color:#666;">
                            <span style="background:#eff6ff;color:#3b82f6;padding:2px 6px;border-radius:3px;margin-right:10px;">${post.category}</span>
                            <span>${post.date}</span>
                            <span style="margin-left:10px;"><i class="fas fa-comment"></i> ${post.commentCount || 0}</span>
                        </div>
                    </div>
                    ${imageThumb}
                </div>
            `;
            listEl.appendChild(postEl);
        });
    } catch (err) {
        console.error('加载帖子失败:', err);
        listEl.innerHTML = '<p style="color:red;text-align:center;">加载失败</p>';
    }
}

// 加载关注统计信息
async function loadFollowStats(username) {
    try {
        const res = await fetch(API_BASE + `/user/${username}/follow-stats`);
        const stats = await res.json();
        
        const followingEl = document.getElementById('following-count');
        const followersEl = document.getElementById('followers-count');
        
        if (followingEl) followingEl.innerText = stats.followingCount || 0;
        if (followersEl) followersEl.innerText = stats.followersCount || 0;
    } catch (err) {
        console.error('加载关注统计失败:', err);
    }
}

// 关注用户
async function followUser(following) {
    if (!currentUser) {
        alert('请先登录');
        return false;
    }
    
    if (currentUser.username === following) {
        alert('不能关注自己');
        return false;
    }
    
    try {
        const res = await fetch(API_BASE + '/follow', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                follower: currentUser.username,
                following: following
            })
        });
        
        const data = await res.json();
        
        if (res.ok) {
            return true;
        } else {
            alert(data.error || '关注失败');
            return false;
        }
    } catch (err) {
        console.error('关注请求失败:', err);
        alert('网络错误');
        return false;
    }
}

// 取消关注用户
async function unfollowUser(following) {
    if (!currentUser) {
        alert('请先登录');
        return false;
    }
    
    try {
        const res = await fetch(API_BASE + '/unfollow', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                follower: currentUser.username,
                following: following
            })
        });
        
        const data = await res.json();
        
        if (res.ok) {
            return true;
        } else {
            alert(data.error || '取消关注失败');
            return false;
        }
    } catch (err) {
        console.error('取消关注请求失败:', err);
        alert('网络错误');
        return false;
    }
}

// 检查是否已关注某用户
async function checkIsFollowing(following) {
    if (!currentUser) return false;
    
    try {
        const res = await fetch(API_BASE + `/user/${currentUser.username}/following`);
        const followingList = await res.json();
        return followingList.some(u => u.username === following);
    } catch (err) {
        console.error('检查关注状态失败:', err);
        return false;
    }
}

// === 8. 通用辅助函数 ===

function checkLoginState() {
    const loginBtn = document.getElementById('login-btn');
    const profile = document.getElementById('user-profile');
    
    if (currentUser) {
        if(loginBtn) loginBtn.classList.add('hidden');
        if(loginBtn) loginBtn.style.display = 'none';
        
        if(profile) {
            profile.classList.remove('hidden');
            profile.style.display = 'flex';
            
            const img = profile.querySelector('img');
            const name = document.getElementById('current-username');
            
            if(img) img.src = currentUser.avatar || "https://ui-avatars.com/api/?name=User";
            if(name) {
                name.innerText = currentUser.username;
                name.style.cursor = 'pointer';
                name.onclick = () => window.location.href = 'profile.html';
            }
            
            // 检查未读通知
            checkUnreadNotifications();
        }
    } else {
        if(loginBtn) {
            loginBtn.classList.remove('hidden');
            loginBtn.style.display = 'block';
            
            loginBtn.onclick = (e) => {
                e.preventDefault();
                const modal = document.getElementById('login-modal');
                if(modal) {
                    modal.classList.remove('hidden');
                    modal.style.display = 'flex';
                }
            }
        }
        if(profile) {
            profile.classList.add('hidden');
            profile.style.display = 'none';
        }
    }

    const logout = document.getElementById('logout-btn');
    if(logout) {
        logout.onclick = (e) => {
            e.preventDefault();
            if(confirm("确定要退出登录吗？")) {
                localStorage.removeItem('forum_current_user');
                location.reload();
            }
        }
    }
}

// 检查未读通知
async function checkUnreadNotifications() {
    if (!currentUser) return;
    
    try {
        const res = await fetch(API_BASE + `/notifications/${currentUser.username}`);
        const notifications = await res.json();
        
        const unreadCount = notifications.filter(n => !n.isRead).length;
        const badge = document.getElementById('unread-badge');
        
        if (badge && unreadCount > 0) {
            badge.innerText = unreadCount > 99 ? '99+' : unreadCount;
            badge.classList.remove('hidden');
        }
    } catch (err) {
        console.error('获取通知失败:', err);
    }
}

// 点赞/取消点赞
window.toggleLike = async function(postId) {
    if (!currentUser) {
        alert('请先登录');
        return;
    }
    
    const btn = document.getElementById('like-btn');
    const countSpan = document.getElementById('like-count');
    
    // 从按钮样式判断当前状态
    const isCurrentlyLiked = btn.style.color === 'rgb(239, 68, 68)' || btn.style.color === '#ef4444';
    
    try {
        let res;
        if (isCurrentlyLiked) {
            // 取消点赞
            res = await fetch(API_BASE + `/posts/${postId}/unlike`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username: currentUser.username })
            });
        } else {
            // 点赞
            res = await fetch(API_BASE + `/posts/${postId}/like`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username: currentUser.username })
            });
        }
        
        if (res.ok) {
            // 直接更新UI，无需再次查询
            const currentCount = parseInt(countSpan.innerText);
            const newCount = isCurrentlyLiked ? currentCount - 1 : currentCount + 1;
            countSpan.innerText = newCount;
            
            btn.style.border = isCurrentlyLiked ? '1px solid #ddd' : '1px solid #ef4444';
            btn.style.background = isCurrentlyLiked ? 'white' : '#fef2f2';
            btn.style.color = isCurrentlyLiked ? '#666' : '#ef4444';
        } else {
            const data = await res.json();
            if (data.error && !data.error.includes('已经点赞') && !data.error.includes('未点赞')) {
                alert(data.error);
            }
        }
    } catch (err) {
        console.error('点赞操作失败:', err);
        alert('操作失败，请重试');
    }
};

window.checkLoginAndRedirect = function(targetUrl) {
    if (currentUser) {
        window.location.href = targetUrl;
    } else {
        alert("请先登录！");
        const modal = document.getElementById('login-modal');
        if(modal) {
            modal.classList.remove('hidden');
            modal.style.display = 'flex';
        }
    }
};

function bindGlobalEvents() {
    const closeBtns = document.querySelectorAll('.modal-close');
    closeBtns.forEach(btn => {
        btn.onclick = () => {
            document.querySelectorAll('.modal-overlay').forEach(m => {
                m.classList.add('hidden');
                m.style.display = 'none';
            });
        };
    });

    const modals = document.querySelectorAll('.modal-overlay');
    modals.forEach(modal => {
        modal.addEventListener('click', (e) => {
            if(e.target === modal) {
                modal.classList.add('hidden');
                modal.style.display = 'none';
            }
        });
    });
}

function setupTheme() {
    const btn = document.getElementById('theme-toggle');
    if(btn) {
        btn.onclick = () => {
            document.body.classList.toggle('dark-mode');
            const icon = btn.querySelector('i');
            if(icon) {
                const isDark = document.body.classList.contains('dark-mode');
                icon.className = isDark ? 'fas fa-sun' : 'fas fa-moon';
            }
        };
    }
}