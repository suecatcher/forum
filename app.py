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
        count = c.fetchone()[0]
        posts.append({
            'id': row[0], 'title': row[1], 'category': row[2], 'content': row[3],
            'author': row[4], 'authorAvatar': row[5], 'date': row[6], 'image': row[7],
            'commentCount': count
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

if __name__ == '__main__':
    app.run(debug=True, port=5000)