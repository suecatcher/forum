import os
import sqlite3
import datetime
from flask import Flask, request, jsonify, send_from_directory
from flask_cors import CORS

app = Flask(__name__, static_folder='static')
CORS(app)

# 限制上传文件最大为 2MB
app.config['MAX_CONTENT_LENGTH'] = 2 * 1024 * 1024 

# 如果超过限制，Flask 会自动返回 413 Request Entity Too Large 错误
@app.errorhandler(413)
def request_entity_too_large(error):
    return jsonify({'error': '文件过大，请上传小于 2MB 的图片'}), 413

# 图片上传配置
UPLOAD_FOLDER = os.path.join('static', 'uploads')
if not os.path.exists(UPLOAD_FOLDER):
    os.makedirs(UPLOAD_FOLDER)

# 数据库初始化
def init_db():
    conn = sqlite3.connect('forum.db')
    c = conn.cursor()
    c.execute('''CREATE TABLE IF NOT EXISTS users 
                 (username TEXT PRIMARY KEY, password TEXT, avatar TEXT, bio TEXT)''')
    c.execute('''CREATE TABLE IF NOT EXISTS posts 
                 (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT, 
                  category TEXT, content TEXT, author TEXT, 
                  authorAvatar TEXT, date TEXT, image TEXT)''')
    c.execute('''CREATE TABLE IF NOT EXISTS comments 
                 (id INTEGER PRIMARY KEY AUTOINCREMENT, post_id INTEGER, 
                  content TEXT, author TEXT, date TEXT)''')
    c.execute('''CREATE TABLE IF NOT EXISTS follows 
                 (id INTEGER PRIMARY KEY AUTOINCREMENT, 
                  follower TEXT, 
                  following TEXT, 
                  created_at TEXT, 
                  UNIQUE(follower, following))''')
    c.execute('''CREATE TABLE IF NOT EXISTS likes 
                 (id INTEGER PRIMARY KEY AUTOINCREMENT, 
                  post_id INTEGER, 
                  username TEXT, 
                  created_at TEXT, 
                  UNIQUE(post_id, username))''')
    c.execute('''CREATE TABLE IF NOT EXISTS notifications 
                 (id INTEGER PRIMARY KEY AUTOINCREMENT, 
                  recipient TEXT, 
                  sender TEXT, 
                  type TEXT, 
                  post_id INTEGER, 
                  content TEXT, 
                  is_read INTEGER DEFAULT 0, 
                  created_at TEXT)''')
    conn.commit()
    conn.close()

init_db()

# === 静态页面路由 ===
@app.route('/')
def index():
    return send_from_directory('static', 'index.html')

@app.route('/<path:path>')
def serve_static(path):
    return send_from_directory('static', path)

# === API 接口 ===

# 1. 上传图片
@app.route('/api/upload', methods=['POST'])
def upload_file():
    if 'file' not in request.files: return jsonify({'error': 'No file'}), 400
    file = request.files['file']
    if file.filename == '': return jsonify({'error': 'No file'}), 400
    
    filename = datetime.datetime.now().strftime("%Y%m%d%H%M%S") + "_" + file.filename
    file.save(os.path.join(UPLOAD_FOLDER, filename))
    return jsonify({'url': f'/static/uploads/{filename}'})

# 2. 注册
@app.route('/api/register', methods=['POST'])
def register():
    data = request.json
    username = data.get('username')
    default_avatar = f"https://ui-avatars.com/api/?name={username}&background=random"
    
    conn = sqlite3.connect('forum.db')
    c = conn.cursor()
    try:
        c.execute("INSERT INTO users (username, password, avatar, bio) VALUES (?, ?, ?, ?)", 
                  (username, data.get('password'), default_avatar, "这个人很懒..."))
        conn.commit()
        return jsonify({'message': 'success'})
    except sqlite3.IntegrityError:
        return jsonify({'error': '用户名已存在'}), 409
    finally:
        conn.close()

# 3. 登录
@app.route('/api/login', methods=['POST'])
def login():
    data = request.json
    conn = sqlite3.connect('forum.db')
    c = conn.cursor()
    c.execute("SELECT * FROM users WHERE username=? AND password=?", 
              (data.get('username'), data.get('password')))
    user = c.fetchone()
    conn.close()
    
    if user:
        return jsonify({'username': user[0], 'avatar': user[2], 'bio': user[3]})
    else:
        return jsonify({'error': '失败'}), 401

# 4. 发帖
@app.route('/api/posts', methods=['POST'])
def create_post():
    data = request.json
    conn = sqlite3.connect('forum.db')
    c = conn.cursor()
    date = datetime.datetime.now().strftime("%Y-%m-%d")
    c.execute("INSERT INTO posts (title, category, content, author, authorAvatar, date, image) VALUES (?, ?, ?, ?, ?, ?, ?)",
              (data['title'], data['category'], data['content'], data['author'], data.get('authorAvatar'), date, data.get('image', '')))
    conn.commit()
    conn.close()
    return jsonify({'message': 'success'})

# 5. 获取帖子列表
@app.route('/api/posts', methods=['GET'])
def get_posts():
    category = request.args.get('category')
    conn = sqlite3.connect('forum.db')
    c = conn.cursor()
    sql = "SELECT * FROM posts"
    params = []
    if category and category != 'all':
        sql += " WHERE category = ?"
        params.append(category)
    sql += " ORDER BY id DESC"
    c.execute(sql, params)
    
    posts = []
    for row in c.fetchall():
        c.execute("SELECT COUNT(*) FROM comments WHERE post_id=?", (row[0],))
        comment_count = c.fetchone()[0]
        c.execute("SELECT COUNT(*) FROM likes WHERE post_id=?", (row[0],))
        like_count = c.fetchone()[0]
        posts.append({
            'id': row[0], 'title': row[1], 'category': row[2], 'content': row[3],
            'author': row[4], 'authorAvatar': row[5], 'date': row[6], 'image': row[7],
            'commentCount': comment_count,
            'likeCount': like_count
        })
    conn.close()
    return jsonify(posts)

# 6. 获取详情
@app.route('/api/posts/<int:post_id>', methods=['GET'])
def get_detail(post_id):
    conn = sqlite3.connect('forum.db')
    c = conn.cursor()
    c.execute("SELECT * FROM posts WHERE id=?", (post_id,))
    post = c.fetchone()
    if not post: return jsonify({'error': '404'}), 404
    
    c.execute("SELECT * FROM comments WHERE post_id=?", (post_id,))
    comments = [{'content': r[2], 'author': r[3], 'date': r[4]} for r in c.fetchall()]
    conn.close()
    
    return jsonify({
        'id': post[0], 'title': post[1], 'category': post[2], 'content': post[3],
        'author': post[4], 'authorAvatar': post[5], 'date': post[6], 'image': post[7],
        'comments': comments
    })

# 7. 评论
@app.route('/api/comments', methods=['POST'])
def add_comment():
    data = request.json
    conn = sqlite3.connect('forum.db')
    c = conn.cursor()
    date = datetime.datetime.now().strftime("%Y-%m-%d %H:%M")
    c.execute("INSERT INTO comments (post_id, content, author, date) VALUES (?, ?, ?, ?)",
              (data['post_id'], data['content'], data['author'], date))
    
    # 获取帖子作者并创建通知
    c.execute("SELECT author FROM posts WHERE id=?", (data['post_id'],))
    post = c.fetchone()
    
    if post and post[0] != data['author']:  # 不给自己评论创建通知
        c.execute("""INSERT INTO notifications (recipient, sender, type, post_id, content, created_at) 
                     VALUES (?, ?, ?, ?, ?, ?)""",
                  (post[0], data['author'], 'comment', data['post_id'], 
                   f'{data["author"]} 评论了你的帖子', date))
    
    conn.commit()
    conn.close()
    return jsonify({'message': 'success'})

# 8. 更新资料 (关键修复)
@app.route('/api/user/update', methods=['POST'])
def update_user():
    data = request.json
    conn = sqlite3.connect('forum.db')
    c = conn.cursor()
    c.execute("UPDATE users SET avatar = ?, bio = ? WHERE username = ?",
              (data.get('avatar'), data.get('bio'), data.get('username')))
    # 同步更新帖子头像
    c.execute("UPDATE posts SET authorAvatar = ? WHERE author = ?",
              (data.get('avatar'), data.get('username')))
    conn.commit()
    conn.close()
    return jsonify({'message': 'success'})

# 9. 获取指定用户的所有帖子
@app.route('/api/user/<username>/posts', methods=['GET'])
def get_user_posts(username):
    conn = sqlite3.connect('forum.db')
    c = conn.cursor()
    c.execute("SELECT * FROM posts WHERE author=? ORDER BY id DESC", (username,))
    
    posts = []
    for row in c.fetchall():
        c.execute("SELECT COUNT(*) FROM comments WHERE post_id=?", (row[0],))
        count = c.fetchone()[0]
        posts.append({
            'id': row[0], 'title': row[1], 'category': row[2], 'content': row[3],
            'author': row[4], 'authorAvatar': row[5], 'date': row[6], 'image': row[7],
            'commentCount': count
        })
    conn.close()
    return jsonify(posts)

# 10. 获取用户详细信息
@app.route('/api/user/<username>', methods=['GET'])
def get_user_info(username):
    conn = sqlite3.connect('forum.db')
    c = conn.cursor()
    c.execute("SELECT username, avatar, bio FROM users WHERE username=?", (username,))
    user = c.fetchone()
    conn.close()
    
    if user:
        return jsonify({
            'username': user[0],
            'avatar': user[1],
            'bio': user[2]
        })
    else:
        return jsonify({'error': '用户不存在'}), 404

# 11. 关注用户
@app.route('/api/follow', methods=['POST'])
def follow_user():
    data = request.json
    follower = data.get('follower')
    following = data.get('following')
    
    if not follower or not following:
        return jsonify({'error': '参数错误'}), 400
    
    if follower == following:
        return jsonify({'error': '不能关注自己'}), 400
    
    conn = sqlite3.connect('forum.db')
    c = conn.cursor()
    date = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    
    try:
        c.execute("INSERT INTO follows (follower, following, created_at) VALUES (?, ?, ?)",
                  (follower, following, date))
        
        # 创建通知
        c.execute("""INSERT INTO notifications (recipient, sender, type, post_id, content, created_at) 
                     VALUES (?, ?, ?, ?, ?, ?)""",
                  (following, follower, 'follow', None, f'{follower} 关注了你', date))
        
        conn.commit()
        return jsonify({'message': 'success'})
    except sqlite3.IntegrityError:
        return jsonify({'error': '已经关注过了'}), 409
    finally:
        conn.close()

# 12. 取消关注
@app.route('/api/unfollow', methods=['POST'])
def unfollow_user():
    data = request.json
    follower = data.get('follower')
    following = data.get('following')
    
    if not follower or not following:
        return jsonify({'error': '参数错误'}), 400
    
    conn = sqlite3.connect('forum.db')
    c = conn.cursor()
    c.execute("DELETE FROM follows WHERE follower=? AND following=?", (follower, following))
    conn.commit()
    
    if c.rowcount == 0:
        conn.close()
        return jsonify({'error': '未关注该用户'}), 404
    
    conn.close()
    return jsonify({'message': 'success'})

# 13. 获取粉丝列表
@app.route('/api/user/<username>/followers', methods=['GET'])
def get_followers(username):
    conn = sqlite3.connect('forum.db')
    c = conn.cursor()
    c.execute("""
        SELECT u.username, u.avatar, u.bio, f.created_at 
        FROM follows f 
        JOIN users u ON f.follower = u.username 
        WHERE f.following=?
        ORDER BY f.created_at DESC
    """, (username,))
    
    followers = []
    for row in c.fetchall():
        followers.append({
            'username': row[0],
            'avatar': row[1],
            'bio': row[2],
            'followedAt': row[3]
        })
    conn.close()
    return jsonify(followers)

# 14. 获取关注列表
@app.route('/api/user/<username>/following', methods=['GET'])
def get_following(username):
    conn = sqlite3.connect('forum.db')
    c = conn.cursor()
    c.execute("""
        SELECT u.username, u.avatar, u.bio, f.created_at 
        FROM follows f 
        JOIN users u ON f.following = u.username 
        WHERE f.follower=?
        ORDER BY f.created_at DESC
    """, (username,))
    
    following = []
    for row in c.fetchall():
        following.append({
            'username': row[0],
            'avatar': row[1],
            'bio': row[2],
            'followedAt': row[3]
        })
    conn.close()
    return jsonify(following)

# 15. 获取关注/粉丝数量统计
@app.route('/api/user/<username>/follow-stats', methods=['GET'])
def get_follow_stats(username):
    conn = sqlite3.connect('forum.db')
    c = conn.cursor()
    
    # 粉丝数
    c.execute("SELECT COUNT(*) FROM follows WHERE following=?", (username,))
    followers_count = c.fetchone()[0]
    
    # 关注数
    c.execute("SELECT COUNT(*) FROM follows WHERE follower=?", (username,))
    following_count = c.fetchone()[0]
    
    conn.close()
    return jsonify({
        'followersCount': followers_count,
        'followingCount': following_count
    })

# 16. 点赞帖子
@app.route('/api/posts/<int:post_id>/like', methods=['POST'])
def like_post(post_id):
    data = request.json
    username = data.get('username')
    
    if not username:
        return jsonify({'error': '参数错误'}), 400
    
    conn = sqlite3.connect('forum.db')
    c = conn.cursor()
    date = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    
    try:
        c.execute("INSERT INTO likes (post_id, username, created_at) VALUES (?, ?, ?)",
                  (post_id, username, date))
        
        # 获取帖子作者
        c.execute("SELECT author FROM posts WHERE id=?", (post_id,))
        post = c.fetchone()
        
        if post and post[0] != username:  # 不给自己点赞创建通知
            # 创建通知
            c.execute("""INSERT INTO notifications (recipient, sender, type, post_id, content, created_at) 
                         VALUES (?, ?, ?, ?, ?, ?)""",
                      (post[0], username, 'like', post_id, f'{username} 点赞了你的帖子', date))
        
        conn.commit()
        return jsonify({'message': 'success'})
    except sqlite3.IntegrityError:
        return jsonify({'error': '已经点赞过了'}), 409
    finally:
        conn.close()

# 17. 取消点赞
@app.route('/api/posts/<int:post_id>/unlike', methods=['POST'])
def unlike_post(post_id):
    data = request.json
    username = data.get('username')
    
    if not username:
        return jsonify({'error': '参数错误'}), 400
    
    conn = sqlite3.connect('forum.db')
    c = conn.cursor()
    c.execute("DELETE FROM likes WHERE post_id=? AND username=?", (post_id, username))
    conn.commit()
    
    if c.rowcount == 0:
        conn.close()
        return jsonify({'error': '未点赞该帖子'}), 404
    
    conn.close()
    return jsonify({'message': 'success'})

# 18. 获取帖子点赞数和是否已点赞
@app.route('/api/posts/<int:post_id>/like-status', methods=['GET'])
def get_like_status(post_id):
    username = request.args.get('username')
    
    conn = sqlite3.connect('forum.db')
    c = conn.cursor()
    
    # 点赞总数
    c.execute("SELECT COUNT(*) FROM likes WHERE post_id=?", (post_id,))
    like_count = c.fetchone()[0]
    
    # 是否已点赞
    is_liked = False
    if username:
        c.execute("SELECT COUNT(*) FROM likes WHERE post_id=? AND username=?", (post_id, username))
        is_liked = c.fetchone()[0] > 0
    
    conn.close()
    return jsonify({
        'likeCount': like_count,
        'isLiked': is_liked
    })

# 19. 获取通知列表
@app.route('/api/notifications/<username>', methods=['GET'])
def get_notifications(username):
    conn = sqlite3.connect('forum.db')
    c = conn.cursor()
    c.execute("""
        SELECT id, sender, type, post_id, content, is_read, created_at 
        FROM notifications 
        WHERE recipient=? 
        ORDER BY created_at DESC 
        LIMIT 50
    """, (username,))
    
    notifications = []
    for row in c.fetchall():
        notifications.append({
            'id': row[0],
            'sender': row[1],
            'type': row[2],
            'postId': row[3],
            'content': row[4],
            'isRead': row[5] == 1,
            'createdAt': row[6]
        })
    conn.close()
    return jsonify(notifications)

# 20. 标记通知为已读
@app.route('/api/notifications/<int:notification_id>/read', methods=['POST'])
def mark_notification_read(notification_id):
    conn = sqlite3.connect('forum.db')
    c = conn.cursor()
    c.execute("UPDATE notifications SET is_read=1 WHERE id=?", (notification_id,))
    conn.commit()
    conn.close()
    return jsonify({'message': 'success'})

# 21. 搜索帖子和用户
@app.route('/api/search', methods=['GET'])
def search():
    query = request.args.get('q', '').strip()
    search_type = request.args.get('type', 'all')  # all, posts, users
    
    if not query:
        return jsonify({'posts': [], 'users': []})
    
    conn = sqlite3.connect('forum.db')
    c = conn.cursor()
    
    results = {'posts': [], 'users': []}
    
    # 搜索帖子
    if search_type in ['all', 'posts']:
        c.execute("""
            SELECT id, title, category, content, author, authorAvatar, date, image 
            FROM posts 
            WHERE title LIKE ? OR content LIKE ? 
            ORDER BY id DESC 
            LIMIT 20
        """, (f'%{query}%', f'%{query}%'))
        
        for row in c.fetchall():
            c.execute("SELECT COUNT(*) FROM comments WHERE post_id=?", (row[0],))
            comment_count = c.fetchone()[0]
            c.execute("SELECT COUNT(*) FROM likes WHERE post_id=?", (row[0],))
            like_count = c.fetchone()[0]
            
            results['posts'].append({
                'id': row[0],
                'title': row[1],
                'category': row[2],
                'content': row[3],
                'author': row[4],
                'authorAvatar': row[5],
                'date': row[6],
                'image': row[7],
                'commentCount': comment_count,
                'likeCount': like_count
            })
    
    # 搜索用户
    if search_type in ['all', 'users']:
        c.execute("""
            SELECT username, avatar, bio 
            FROM users 
            WHERE username LIKE ? 
            LIMIT 20
        """, (f'%{query}%',))
        
        for row in c.fetchall():
            results['users'].append({
                'username': row[0],
                'avatar': row[1],
                'bio': row[2]
            })
    
    conn.close()
    return jsonify(results)

if __name__ == '__main__':
    app.run(debug=True, port=5000)