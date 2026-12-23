"""src/index.html(화면) → web/index.html(웹 배포본). 로그인·저장소(host.js)를 연결"""
import pathlib, re
r = pathlib.Path(__file__).parent; s = (r/'src/index.html').read_text()
def one(a, b):
    global s
    assert s.count(a) == 1, (s.count(a), a[:60]); s = s.replace(a, b)
one('<link rel="stylesheet" href="https://cdn', '<link rel="manifest" href="manifest.webmanifest?v=2"><link rel="icon" href="icon-192.png?v=2"><link rel="apple-touch-icon" href="apple-touch-icon.png?v=2"><meta name="theme-color" content="#17252d"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="내 차"><meta name="description" content="내 차 소모품 교환 시기를 알려 주는 정비일지">\n<link rel="stylesheet" href="https://cdn')
one('width=device-width, initial-scale=1"', 'width=device-width, initial-scale=1, viewport-fit=cover"')
s = re.sub(r'<meta name="claude:search"[^>]*>\n', '', s); one('<claude-share></claude-share>', '')
one('</style>', '''header{padding-top:max(10px,env(safe-area-inset-top,0px))}
#login{position:fixed;inset:0;z-index:20;background:var(--bg);overflow:auto;display:grid;place-items:center;padding:24px 18px}#login form{display:grid;gap:14px;width:min(400px,100%)}#login img{border-radius:20px}#login h1{font-size:28px}
</style>''')
i = s.rindex('<script>', 0, s.index("const $=i=>document.getElementById(i)"))
s = s[:i] + '<script src="vendor/supabase.js"></script>\n<script src="config.js"></script>\n<script src="host.js"></script>\n' + s[i:]
(r/'web/index.html').write_text(s); print('web/index.html', len(s))
